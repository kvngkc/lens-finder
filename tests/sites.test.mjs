// Checks the three built sites together, with the organisers' real runtime and a scripted
// model in place of an AI provider. Run "node build.mjs all local" first (npm test does).
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ActionRegistry } from "../dist/lens-finder/runtime/actions.js";
import { AgentNetwork, validateNetwork } from "../dist/lens-finder/runtime/kernel.js";
import { buildToolTable } from "../dist/lens-finder/runtime/runner.js";
import { TraceBus } from "../dist/lens-finder/runtime/trace.js";
import { Finder, checkNumbers } from "../dist/lens-finder/js/finder.js";
import { pageActions } from "../dist/lens-finder/js/actions.js";
import { applyEvent, newPicture } from "../dist/lens-finder/js/live-state.js";
import { BackupKeys, fitMessages } from "../dist/lens-finder/js/backup-keys.js";
import { SellerAnswers } from "../dist/lens-finder/js/answers.js";
import { Models, rankModels } from "../dist/lens-finder/js/models.js";
import { LENS_IDS } from "../core/lenses.js";

const SITES = { "lens-finder": "lens_finder", mcdaves: "mcdaves_opticals", "sample-lab": "sample_lens_lab" };
const json = async (path) => JSON.parse(await readFile(new URL(`../dist/${path}`, import.meta.url), "utf8"));
const seller = async (site) => {
  const { checkOrder } = await import(`../dist/${site}/order-check.js`);
  const { SHOP } = await import(`../dist/${site}/shop.js`);
  return { shop: SHOP, check: (args) => checkOrder(SHOP, args) };
};
const clock = () => new Date(2027, 0, 1);
function filled() {
  const finder = new Finder(clock);
  finder.setPrescription({ right: { sphere: "-2.25", cylinder: "-0.50", axis: "90", add: "+2.00" }, left: { sphere: "-2.00", add: "+2.00" }, pd: "63", written: "2026-08" });
  finder.setNeeds(["far", "reading", "sun"]);
  return finder;
}
const run = (finder, name, args = {}) => pageActions(finder).find((action) => action.name === name).execute(args);

test("the published networks are valid and keep their safety rules", async () => {
  for (const [site, name] of Object.entries(SITES)) {
    const config = await json(`${site}/${name}.network.json`);
    const manifest = await json(`${site}/agent-manifest.json`);
    const network = new AgentNetwork(config, name);
    assert.deepEqual(validateNetwork(network).errors, []);
    assert.equal(network.findFrontMan(), manifest.networks[0].front_man);
    assert.deepEqual(manifest.networks[0].sample_queries, config.metadata.sample_queries);
    assert.equal(manifest.peer_policy.mode, "closed");
    assert.doesNotMatch(JSON.stringify([config, manifest]), /\{\{|TODO|<[a-z_]+>/);
  }
  const finder = new AgentNetwork(await json("lens-finder/lens_finder.network.json"), "lens_finder");
  const guide = finder.getAgentSpec("lens_guide").instructions;
  assert.match(guide, /Never say what is wrong with someone's eyes/);
  assert.match(guide, /see an eye doctor today/);
  assert.match(guide, /Lens Finder can make mistakes\. Check this with your optician before you order\./);
});

test("only the seller desk reaches other sites, and it cannot read the prescription", async () => {
  const network = new AgentNetwork(await json("lens-finder/lens_finder.network.json"), "lens_finder");
  const remote = (agent) => network.getAgentSpec(agent).tools.filter((tool) => network.classifyTool(tool).kind === "remote");
  assert.equal(remote("lens_guide").length, 0);
  assert.equal(remote("seller_desk").length, 2);
  assert.deepEqual(network.getAgentSpec("seller_desk").tools.filter((tool) => tool.startsWith("website_")), ["website_get_seller_question"]);
});

test("actions register, match the manifest, and keep each model call small", async () => {
  const manifest = await json("lens-finder/agent-manifest.json");
  const network = new AgentNetwork(await json("lens-finder/lens_finder.network.json"), "lens_finder");
  const registry = new ActionRegistry();
  const scope = { base: "http://127.0.0.1:8080", network: "lens_finder" };
  for (const action of pageActions(filled())) registry.register(scope, action);
  const entries = registry.catalog(scope);
  assert.deepEqual(entries.map((entry) => entry.name).sort(), [...manifest.actions.agentTools].sort());
  for (const entry of entries) if (entry.effect === "write") assert.match(entry.description, /only when the visitor asks/);
  const ctx = { network, manifest, actions: registry, baseOrigin: scope.base, displayOrigin: "127.0.0.1:8080", trace: new TraceBus(), isTop: true, frontMan: "lens_guide", history: [] };
  const table = await buildToolTable(ctx, network.getAgentSpec("lens_guide"), [], null);
  const size = JSON.stringify(table.toolSchemas).length + network.getAgentSpec("lens_guide").instructions.length;
  assert.ok(size < 14000, `${size} characters before the runtime's own notes`);
});

// The first run on a real model (Gemini, 1 Jan 2027) failed on an empty form: the runtime's
// form tool told it to build a form, the form was refused, and the 90 seconds ran out.
test("no agent is offered the runtime's form tool, and an empty form says what to do next", async () => {
  for (const [site, name] of Object.entries(SITES)) {
    const config = await json(`${site}/${name}.network.json`);
    assert.equal(config.cruse, undefined);
    assert.doesNotMatch(JSON.stringify(config), /render_cruse|cruse-ui/);
  }
  const finder = new Finder(clock);
  const empty = run(finder, "get_prescription");
  assert.equal(empty.missing, "numbers");
  assert.match(empty.next, /Use a sample/);
  finder.setPrescription({ right: { sphere: "-2.25" }, left: { sphere: "-2.00" } });
  assert.equal(run(finder, "get_prescription").missing, "needs");
  assert.equal("missing" in run(filled(), "get_prescription"), false);
});

// An answer is a status to refuse with, "silent", or what the model says. "key model" beats "key".
// offers is what each key's provider lists, by the start of its address. None means it does not say.
async function backupSetup(answers, saved = ["gsk_b", "sk-or-c"], offers = {}, store = new Map()) {
  const listed = [];
  const names = { AIza: ["Google", "https://generativelanguage.googleapis.com/v1beta/openai", "gemini"], gsk_: ["Groq", "https://groq.test/v1", "oss"], "sk-o": ["OpenRouter", "https://or.test/v1", "free"] };
  const time = { now: 0 };
  const backups = new BackupKeys({
    providerFor: (key) => { const found = names[key.slice(0, 4)]; return found ? { name: found[0], router: found[1], model: found[2] } : null; },
    storage: { getItem: (name) => store.get(name) ?? null, setItem: (name, value) => store.set(name, value) },
    fetch: async (url, { headers }) => {
      listed.push(`${url} ${headers.Authorization}`);
      const ids = Object.entries(offers).find(([start]) => url.startsWith(start))?.[1];
      return ids ? Response.json({ data: ids.map((id) => ({ id })) }) : new Response("", { status: 404 });
    },
    now: () => time.now,
    silence: 20,
  });
  for (const key of saved) assert.equal(await backups.add(key), "");
  const calls = [];
  class Client {
    constructor({ baseUrl, apiKey }) { Object.assign(this, { baseUrl, apiKey }); }
    async chat(call) {
      calls.push({ key: this.apiKey, router: this.baseUrl, model: call.model, messages: call.messages });
      const answer = answers[`${this.apiKey} ${call.model}`] ?? answers[this.apiKey];
      if (answer === "silent") return new Promise((_, reject) => call.signal.addEventListener("abort", () => reject(call.signal.reason)));
      if (typeof answer === "number") throw Object.assign(new Error(`refused ${answer}`), { status: answer });
      return answer;
    }
  }
  backups.attach(Client);
  const client = new Client({ baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", apiKey: "AIza_a" });
  return { backups, calls, client, time, store, listed, ask: (extra) => client.chat({ model: "gemini", messages: [], ...extra }) };
}

const GEMINI = { "https://generativelanguage": ["models/gemini-9-embedding", "models/gemini-9-pro", "models/gemini-8-flash-lite", "models/gemini-9-flash", "models/gemini-9-flash-image"] };

test("a refused AI key hands the same call to the next key, and rests", async () => {
  const { calls, time, ask } = await backupSetup({ AIza_a: 429, gsk_b: 429, "sk-or-c": "ok" });
  assert.equal(await ask(), "ok");
  assert.deepEqual(calls.map((call) => call.model), ["gemini", "oss", "free"]);
  assert.deepEqual(calls.at(-1), { key: "sk-or-c", router: "https://or.test/v1", model: "free", messages: [] });
  assert.equal(await ask(), "ok");
  assert.equal(calls.length, 4, "the resting keys are not tried again");
  time.now += 11 * 60000;
  await ask();
  assert.equal(calls.length, 7, "after the rest they are");
});

test("extra keys: when every key is refused, a wrong request, a stop, and what may be added", async () => {
  const all = await backupSetup({ AIza_a: 429, gsk_b: 401, "sk-or-c": 503 });
  await assert.rejects(all.ask(), /refused 429 Also tried: Groq oss \(HTTP 401\), OpenRouter free \(HTTP 503\)/);
  const answers = { AIza_a: "ok" };
  const wrong = await backupSetup(answers);
  await wrong.ask();
  answers.AIza_a = 400;
  await assert.rejects(wrong.ask(), /refused 400$/);
  assert.equal(wrong.calls.length, 2, "a model that has worked is believed when it says the request is wrong");
  const stopped = await backupSetup({ AIza_a: 429 });
  await assert.rejects(stopped.ask({ signal: AbortSignal.abort() }));
  assert.equal(stopped.calls.length, 1);
  const none = await backupSetup({ AIza_a: 429 }, []);
  let told = 0;
  none.backups.onNoBackup = () => told++;
  await assert.rejects(none.ask());
  assert.equal(told, 1);
  assert.match(await none.backups.add("gsk_b", { keyInUse: "gsk_b" }), /already in use/);
  await none.backups.add("gsk_b");
  none.backups.remove(0);
  assert.deepEqual(none.backups.list(), []);
});

test("a key the page does not know goes nowhere until its address is given, then works", async () => {
  const { backups, listed, calls, ask } = await backupSetup({ AIza_a: 401, other: "ok" }, [], { "https://new.test/v1": ["big-3", "small-3"] });
  assert.match(await backups.add("other"), /cannot tell whose key/);
  assert.match(await backups.add("other", { address: "http://new.test/v1" }), /https/);
  assert.deepEqual(listed, []);
  assert.match(await backups.add("other", { address: "https://wrong.test" }), /did not accept/);
  assert.equal(await backups.add("other", { address: "https://new.test/v1/" }), "");
  assert.equal(await ask(), "ok");
  assert.deepEqual([calls.at(-1).router, calls.at(-1).model], ["https://new.test/v1", "small-3"]);
  backups.remove(0);
  assert.deepEqual(backups.list(), []);
});

test("one good key is enough: the page finds a model that works and remembers it", async () => {
  const LIGHT = "models/gemini-8-flash-lite";
  for (const problem of [429, 404, 400, "silent"]) {
    const first = await backupSetup({ AIza_a: "ok", [`AIza_a ${LIGHT}`]: problem }, [], GEMINI);
    assert.equal(await first.ask(), "ok");
    assert.deepEqual(first.calls.map((call) => call.model), [LIGHT, "models/gemini-9-flash"], `after ${problem}`);
    // A later visit starts on the model that worked.
    const later = await backupSetup({ AIza_a: "ok" }, [], GEMINI, first.store);
    await later.ask();
    assert.deepEqual(later.calls.map((call) => call.model), ["models/gemini-9-flash"]);
    assert.ok(![...first.store.values()].some((value) => value.includes("AIza_a")), "the key is not copied");
  }
  // A model the visitor chose goes first.
  const chosen = await backupSetup({ AIza_a: "ok", "AIza_a models/gemini-9-pro": 429 }, [], GEMINI);
  assert.equal(await chosen.ask({ model: "models/gemini-9-pro" }), "ok");
  assert.deepEqual(chosen.calls.map((call) => call.model), ["models/gemini-9-pro", LIGHT]);
  const badKey = await backupSetup({ AIza_a: 401, gsk_b: "ok" }, ["gsk_b"], GEMINI);
  assert.equal(await badKey.ask(), "ok");
  assert.deepEqual(badKey.calls.map((call) => call.key), ["AIza_a", "gsk_b"], "a bad key is not tried with another model");
  // No credit: a paid model is refused, but the same key may still have a free one.
  const noCredit = await backupSetup({ [`AIza_a ${LIGHT}`]: 402, AIza_a: "ok" }, [], GEMINI);
  assert.equal(await noCredit.ask(), "ok");
  assert.equal(await noCredit.ask(), "ok");
  assert.equal(noCredit.calls.filter((call) => call.model === LIGHT).length, 1, "the refused model then rests");
  // Nobody is left to take over, so the last one keeps its time until the message's own limit.
  const last = await backupSetup({ AIza_a: "silent" }, [], GEMINI);
  const stop = new AbortController();
  setTimeout(() => stop.abort(new Error("90 seconds")), 120);
  await assert.rejects(last.ask({ signal: stop.signal }), /90 seconds/);
  assert.equal(last.calls.length, 2);
});

test("models are ranked from the provider's own list", () => {
  const ids = (...names) => names.map((id) => ({ id }));
  assert.deepEqual(rankModels(ids("gpt-9", "gpt-8-mini", "gpt-9-mini", "gpt-9-nano", "gpt-9-mini-tts", "text-embedding-9-small"), "gpt-9"),
    ["gpt-9-mini", "gpt-9", "gpt-9-nano", "gpt-8-mini"]);
  assert.deepEqual(rankModels(ids("claude-opus-9", "claude-haiku-4-5-20251001", "claude-haiku-4-6-20260101")), ["claude-haiku-4-6-20260101", "claude-haiku-4-5-20251001"], "never a costly model by itself");
  assert.deepEqual(rankModels(ids("only-model")), ["only-model"]);
  // A service that resells many makers' models, such as Otari: the suggested one goes first. This is the
  // list the organisers' check gives the page, and another maker's name there would be refused.
  assert.equal(rankModels(ids("alibaba/qwen9-flash", "gpt-9", "models/gemini-9-flash", "claude-haiku-9", "openai/oss-9"), "alibaba/qwen9-flash")[0], "alibaba/qwen9-flash");
  const priced = (id, prompt, tools = true) => ({ id, pricing: { prompt, completion: prompt }, supported_parameters: tools ? ["tools"] : [] });
  assert.deepEqual(rankModels([priced("a/x-mini", "0.1"), priced("b/y:free", "0"), priced("c/z:free", "0", false)], "gone/model:free"), ["b/y:free"]);
});

test("a provider that does not list its models still gets the suggested one", async () => {
  const models = new Models({ storage: { getItem: () => null, setItem() {} }, fetch: async () => { throw new Error("blocked"); } });
  assert.deepEqual(await models.forKey({ key: "k", router: "https://x.test", model: "site", usual: "site" }), ["site"]);
});

test("listening: an answer that has started is never cut off, and only Gemini gets the extra setting", async () => {
  const { backups } = await backupSetup({}, []);
  const bodies = [];
  const scope = { fetch: async (_url, init) => {
    bodies.push(JSON.parse(init.body));
    return new Response(new ReadableStream({ async start(out) {
      out.enqueue(new TextEncoder().encode("one "));
      await new Promise((wait) => setTimeout(wait, 60));
      out.enqueue(new TextEncoder().encode("two"));
      out.close();
    } }), { headers: { "X-Route": "kept" } });
  } };
  backups.listen(scope);
  const go = (url) => backups.inTime(undefined, false, async (signal) => {
    const response = await scope.fetch(url, { body: '{"model":"m"}', signal });
    assert.equal(response.headers.get("X-Route"), "kept");
    return response.text();
  });
  assert.equal(await go("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"), "one two");
  assert.equal(await go("https://groq.test/v1/chat/completions"), "one two");
  await scope.fetch("https://generativelanguage.googleapis.com/x", { body: '{"model":"m"}' }).then((response) => response.text());
  assert.deepEqual(bodies, [{ model: "m", reasoning_effort: "low" }, { model: "m" }, { model: "m" }]);
});

test("a history moves between Gemini and other providers", () => {
  const signed = [{ role: "assistant", tool_calls: [{ id: "1", extra_content: { google: { thought_signature: "s" } } }, { id: "2" }] }];
  assert.deepEqual(fitMessages(signed, "https://groq.test")[0].tool_calls, [{ id: "1" }, { id: "2" }]);
  assert.deepEqual(fitMessages(signed, "https://generativelanguage.googleapis.com/x"), signed);
  const other = fitMessages([{ role: "assistant", tool_calls: [{ id: "1" }] }], "https://generativelanguage.googleapis.com/x");
  assert.equal(other[0].tool_calls[0].extra_content.google.thought_signature, "skip_thought_signature_validator");
});

test("the seller question fits the permission card and never holds the full prescription", () => {
  const finder = new Finder(clock);
  finder.setPrescription({ right: { sphere: "-12.25", cylinder: "-0.50", axis: "90", add: "+2.00" }, left: { sphere: "-11.00", add: "+2.00" }, pd: "63" });
  for (const lens of LENS_IDS) {
    const { question } = finder.sellerQuestion(lens);
    assert.ok(question.length <= 140, `${lens}: ${question.length}`);
    assert.match(question, /strongest power -12\.75/);
    assert.doesNotMatch(question, /-12\.25|-11|63|axis|90/i);
  }
  finder.setPrescription({ right: { axis: "" } });
  assert.equal(finder.sellerQuestion("clear").ok, false);
});

test("the assistant fills the form by the page's rules and leaves the rest alone", () => {
  const finder = filled();
  const state = run(finder, "fill_prescription", { left_sphere: "2.00", pd: "64" });
  assert.equal(state.status, "needs fixing");
  assert.match(state.fix_first[0], /plus or minus/);
  assert.equal(finder.input.right.sphere, "-2.25");
  assert.equal(finder.input.pd, "64");
  assert.deepEqual(run(filled(), "set_needs", { needs: ["night"] }).lenses.map((lens) => lens.id), ["anti_glare", "clear"]);
});

test("the WhatsApp request holds the whole prescription, and disappears when a number changes", () => {
  const finder = filled();
  const result = run(finder, "draft_request", { lens: "progressive_photochromic" });
  assert.equal(result.ok, true);
  assert.match(result.message, /Right eye: Sphere -2\.25, Cylinder -0\.50, Axis 90, Add \+2\.00\nLeft eye: Sphere -2\.00, Add \+2\.00\nEye distance \(PD\): 63 mm/);
  const link = new URL(finder.draft.link);
  assert.equal(link.origin + link.pathname, "https://wa.me/2348152346649");
  assert.equal(link.searchParams.get("text"), result.message);
  finder.setPrescription({ pd: "60" });
  assert.equal(finder.draft, null);
  finder.setPrescription({ right: { add: "" }, left: { add: "" } });
  assert.match(finder.draftRequest("progressive").reason, /reading addition/);
});

test("the WhatsApp message quotes each seller's own answer, and never an old one", async () => {
  const { partners, events } = JSON.parse(await readFile(new URL("../sites/lens-finder/example-run.json", import.meta.url)));
  const answers = new SellerAnswers(partners);
  events.forEach((event) => answers.add(event));
  assert.equal(answers.lens, "progressive_photochromic");
  assert.deepEqual(answers.found.map(({ seller, lens }) => [seller, lens]), [["mcdaves", "progressive_photochromic"], ["lab", "progressive_photochromic"]]);
  const reworded = new SellerAnswers(partners);
  JSON.parse(JSON.stringify(events).replaceAll("Progressive photochromic lenses, ", "Hi! ")).forEach((event) => reworded.add(event));
  assert.deepEqual(reworded.found, answers.found);
  const finder = filled();
  answers.found.forEach((item) => finder.hear(item));
  const shop = finder.message("progressive_photochromic");
  assert.match(shop.text, /Right eye: Sphere -2\.25[^]*AI assistant told me \(demo, sample price\):\nMcDaves Opticals: yes[^]*\$50 \(made-up sample price\)[^]*real price/);
  assert.doesNotMatch(shop.text, /\$46/);
  const lab = finder.message("progressive_photochromic", "lab");
  assert.match(lab.text, /made-up shop[^]*\$46/);
  assert.ok(lab.link.startsWith("https://wa.me/?text="), "the made-up lab gets nobody's number");
  assert.doesNotMatch(finder.message("anti_glare").text, /told me/, "an answer about another lens is left out");
  finder.hear({ seller: "mcdaves", lens: "clear", words: `**Yes**, see [our page](https://x.test). ${"word ".repeat(300)}` });
  assert.match(finder.message("clear").text, /\nYes, see our page \(https:\/\/x\.test\)\./);
  assert.ok(finder.message("clear").link.length < 2000);
  finder.setPrescription({ pd: "60" });
  assert.doesNotMatch(finder.message("progressive_photochromic").text, /told me/);
});

test("other sites can only check numbers, and nothing is kept", async () => {
  const shared = [];
  const bridge = await import("../dist/lens-finder/bridge/bridge-actions.js");
  bridge.registerActions({ register: (action) => shared.push(action) });
  assert.deepEqual(shared.map((action) => [action.name, action.effect, action.availability]), [["check_numbers", "read", "bridge"]]);
  const result = checkNumbers({ right_sphere: "-1.00", left_sphere: "-1.00", needs: ["far"] }, clock());
  assert.deepEqual(result.lenses.map((lens) => lens.id), ["clear", "anti_glare"]);
});

test("McDaves' sample prices follow the agreed percentages over clear", async () => {
  const { shop } = await seller("mcdaves");
  const rise = { clear: 0, anti_glare: 20, photochromic: 50, blue_cut: 100, photochromic_blue_cut: 100, bifocal_photochromic: 100, progressive_photochromic: 150, progressive_photochromic_blue_cut: 200 };
  for (const [lens, percent] of Object.entries(rise)) assert.equal(shop.prices[lens], 20 * (1 + percent / 100), lens);
  assert.equal(shop.prices.bifocal, null);
  assert.equal(shop.prices.progressive, null);
});

test("each seller answers from its own limits", async () => {
  const mcdaves = await seller("mcdaves");
  const lab = await seller("sample-lab");
  const order = { lens: "progressive_photochromic", strongest_power: -2.75, reading_add: 2 };
  assert.deepEqual([mcdaves.check(order).can_make, mcdaves.check(order).sample_price], ["yes", "$50 (made-up sample price)"]);
  assert.deepEqual([lab.check(order).can_make, lab.check(order).sample_price], ["yes", "$46 (made-up sample price)"]);
  assert.equal(mcdaves.check({ lens: "clear", strongest_power: -6 }).can_make, "yes");
  assert.equal(mcdaves.check({ lens: "clear", strongest_power: -6.25 }).can_make, "ask first");
  assert.equal(mcdaves.check({ lens: "clear", strongest_power: -6.25 }).sample_price, "Ask the seller");
  assert.match(mcdaves.check({ lens: "clear", strongest_power: -6.25 }).why, /up to -20\.00/);
  assert.equal(mcdaves.check({ lens: "clear", strongest_power: 1 }).can_make, "ask first");
  assert.deepEqual([lab.check({ lens: "clear", strongest_power: 8 }).availability, lab.check({ lens: "clear", strongest_power: 8 }).time], ["Made to order", "14 to 20 business days"]);
  assert.equal(lab.check({ lens: "clear", strongest_power: 8.25 }).can_make, "ask first");
  assert.equal(lab.check({ lens: "bifocal", strongest_power: -2, reading_add: 2 }).can_make, "no");
  assert.equal(mcdaves.check({ lens: "progressive", strongest_power: -2 }).can_make, "no");
  assert.equal(mcdaves.check({ lens: "progressive", strongest_power: -2, reading_add: 2 }).sample_price, "Ask the seller");
});

test("availability is checked for each eye, before anyone is asked", () => {
  const finder = filled();
  const at = (lens) => Object.fromEntries(finder.availability(lens).map((item) => [item.id, item]));
  assert.deepEqual([at("clear").mcdaves.label, at("clear").lab.label], ["In its usual range", "In stock"]);
  assert.match(at("clear").mcdaves.confirm, /no cylinder limits/);
  assert.equal(at("bifocal").lab.status, "no");
  assert.match(finder.getState().lenses[0].availability["McDaves Opticals"], /^In its usual range\. .*confirms stock/);
  // One eye decides: a strong left lens, or a plus one the list does not cover.
  finder.setPrescription({ left: { sphere: "-7.00" } });
  assert.deepEqual([at("clear").mcdaves.status, at("clear").mcdaves.same, at("clear").mcdaves.eyes.right.status], ["listed", false, "yes"]);
  assert.equal(at("clear").lab.label, "Made to order");
  finder.setPrescription({ left: { sphere: "+1.00" } });
  assert.match(at("clear").mcdaves.why, /minus powers only/);
  assert.match(JSON.stringify(finder.sellerQuestion("clear").page_check), /Ask first/);
  // A sold out power, and a cylinder past the shelf, are made to order.
  finder.setPrescription({ left: { sphere: "-3.25" } });
  assert.deepEqual([at("anti_glare").lab.label, at("clear").lab.label], ["Made to order", "In stock"]);
  finder.setPrescription({ left: { sphere: "-3.00", cylinder: "-2.25", axis: "90" } });
  assert.equal(at("clear").lab.label, "Made to order");
});

test("a lens nobody lists in these powers is never the best fit", () => {
  const finder = filled();
  finder.setPrescription({ right: { sphere: "-9.00", cylinder: "", axis: "" }, left: { sphere: "-9.00" } });
  finder.setNeeds(["sun", "blue"]);
  const { lenses, notes } = finder.matches();
  assert.deepEqual(lenses.map((lens) => lens.id), ["photochromic", "photochromic_blue_cut"]);
  assert.match(notes[0], /Photochromic blue cut would fit/);
  assert.deepEqual(finder.supply().map(({ yes, listed }) => [yes, listed]), [[0, 4], [0, 0]]);
});

test("no published page says anything McDaves does not allow", async () => {
  for (const site of Object.keys(SITES)) {
    for (const file of ["index.html", ...(site === "lens-finder" ? [] : ["shop.js"])]) {
      const page = await readFile(new URL(`../dist/${site}/${file}`, import.meta.url), "utf8");
      assert.doesNotMatch(page, /free delivery|\u20a6|naira|since (19|20)\d\d|cures?\b/i, `${site}/${file}`);
    }
  }
});

test("the recorded example replays to a finished picture", async () => {
  const recording = await json("lens-finder/example-run.json");
  const picture = newPicture();
  const seen = new Set();
  for (const event of recording.events) {
    applyEvent(picture, event, recording);
    for (const [id, box] of Object.entries(picture.boxes)) seen.add(`${id} ${box.status}`);
  }
  for (const step of ["mcdaves waiting", "lab waiting", "mcdaves working", "desk working", "rules done"]) assert.ok(seen.has(step), step);
  for (const id of ["guide", "desk", "mcdaves", "lab"]) {
    assert.equal(picture.boxes[id].status, "done", id);
    assert.ok(picture.boxes[id].asked && picture.boxes[id].answered && picture.boxes[id].ms > 0, id);
  }
  assert.match(recording.caption, /example/i);
});

test("a no to a seller shows as a no", () => {
  const where = { home: "a", partners: { b: "lab" } };
  const picture = newPicture();
  for (const event of [
    { kind: "run", phase: "start", id: "r", input: "q", t: 0 },
    { kind: "consent_asked", peerOrigin: "b", requestText: "x", t: 1 },
    { kind: "consent_answered", peerOrigin: "b", decision: "decline", t: 2 },
    { kind: "run", phase: "end", id: "r", status: "ok", answerPreview: "ok", t: 3 },
  ]) applyEvent(picture, event, where);
  assert.equal(picture.boxes.lab.status, "declined");
  assert.equal(picture.lines["desk>lab"], "stopped");
});
