// Opens the three local sites in Chrome, uses the page as a visitor would, and runs the real
// agents with a scripted stand-in for the AI provider. Nothing leaves this machine.
//   npm run build && node tests/browser-run.mjs [--save-example] [--shots <folder>]
// --save-example writes sites/lens-finder/example-run.json, the run "Play an example" shows.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const save = process.argv.includes("--save-example");
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
const HOME = "http://127.0.0.1:8080";
const QUESTION = "Which lenses fit me, and what do the sellers say?";

const call = (name, args = {}) => ({ name, args });
const results = (messages) => {
  const last = messages.findLastIndex((message) => message.role === "user");
  return messages.slice(last + 1).filter((message) => message.role === "tool").map((message) => message.content);
};
function reply({ messages }) {
  const system = messages[0].content;
  const done = results(messages);
  const question = messages.findLast((message) => message.role === "user").content;
  if (system.startsWith("You are the assistant on the Lens Finder")) {
    if (done.length === 0) return [call("website_get_prescription")];
    const { missing, next } = JSON.parse(done[0]).result;
    if (missing) return next;
    if (done.length === 1) return [call("seller_desk", { request: `${JSON.parse(done[0]).result.lenses[0].id}, both sellers` })];
    return `Progressive photochromic fits you best: far and reading in one pair with no line, and it turns dark in the sun.\n\n${done[1].includes("declined") ? "One seller was not asked, because you said no." : "Both sellers can make it. Prices are made-up samples."}\n\n| | McDaves Opticals | Sample Lens Lab (made up) |\n|---|---|---|\n| Sample price | $50 | $46 |\n| Time | 2 to 5 business days after your frame arrives | 7 to 10 business days |\n| Keep your frame | Yes | No |\n\nLens Finder can make mistakes. Check this with your optician before you order.`;
  }
  if (system.startsWith("You ask lens sellers")) {
    if (done.length === 0) return [call("website_get_seller_question", { lens: "progressive_photochromic" })];
    const ask = { request: JSON.parse(done[0]).result.question };
    if (done.length === 1) return [call("mcdaves_opticals", ask), call("sample_lens_lab", ask)];
    return done.slice(1).map((answer) => (answer.startsWith("{") ? JSON.parse(answer).text : answer)).join("\n");
  }
  // A seller's agent, on its own site's rules.
  if (done.length === 0) {
    const [, power, add] = /power ([-+][\d.]+), add \+([\d.]+)/.exec(question);
    return [call("website_check_order", { lens: "progressive_photochromic", strongest_power: Number(power), reading_add: Number(add) })];
  }
  const facts = JSON.parse(done[0]).result;
  return `${facts.seller}: yes, we can make ${facts.lens.toLowerCase()} lenses at that power. ${facts.sample_price}. ${facts.time}. ${facts.own_frame}`;
}
function stream(answer) {
  const delta = typeof answer === "string"
    ? { content: answer }
    : { tool_calls: answer.map(({ name, args }, index) => ({ index, id: `c${Math.random().toString(36).slice(2)}`, type: "function", function: { name, arguments: JSON.stringify(args) } })) };
  return `data: ${JSON.stringify({ model: "scripted", choices: [{ delta, finish_reason: typeof answer === "string" ? "stop" : "tool_calls" }] })}\n\ndata: [DONE]\n\n`;
}

const server = spawn(process.execPath, [new URL("../serve.mjs", import.meta.url).pathname], { stdio: "ignore" });
const browser = await chromium.launch();
try {
  for (const url of [HOME, "http://localhost:8081", "http://localhost:8083"]) {
    for (let tries = 0; ; tries++) {
      try { await fetch(url); break; } catch (error) { if (tries > 40) throw error; await new Promise((wait) => setTimeout(wait, 100)); }
    }
  }
  if (shots) await mkdir(shots, { recursive: true });
  const problems = [];
  const sent = [];
  const MODELS = { "generativelanguage.googleapis.com": ["models/gemini-9-pro", "models/gemini-9-flash", "models/gemini-8-flash-lite", "models/gemini-9-flash-image"] };
  const open = async (size, key = true) => {
    const context = await browser.newContext({ viewport: size });
    context.setDefaultTimeout(8000);
    if (key) await context.addInitScript(() => sessionStorage.setItem("nsweb-byok-key", "test-key"));
    await context.route((url) => !["127.0.0.1", "localhost"].includes(url.hostname), async (route) => {
      const request = route.request();
      if (request.method() === "POST" && request.url().endsWith("/chat/completions")) {
        const body = request.postDataJSON();
        sent.push(body);
        await new Promise((wait) => setTimeout(wait, save ? 900 : 60));
        return route.fulfill({ status: 200, contentType: "text/event-stream", headers: { "Access-Control-Allow-Origin": "*" }, body: stream(reply(body)) });
      }
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*" } });
      return route.fulfill({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify({ data: (MODELS[new URL(request.url()).host] || ["alibaba/qwen3.8-flash"]).map((id) => ({ id })) }) });
    });
    const page = await context.newPage();
    page.on("pageerror", (error) => problems.push(`${page.url()} ${error.message}`));
    page.on("console", (message) => message.type() === "error" && problems.push(`${page.url()} ${message.text()}`));
    return page;
  };
  const shot = (page, name, full = true) => shots && page.screenshot({ path: `${shots}/${name}.png`, fullPage: full });
  const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

  // The main button of a page is on screen, above the phone menu, before any scrolling.
  const inView = async (target, selector) => {
    const hidden = await target.evaluate((wanted) => {
      const button = [...document.querySelectorAll(wanted)].filter((item) => item.getClientRects().length).at(-1);
      if (!button) return "is not shown";
      const box = button.getBoundingClientRect();
      const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return box.top >= 0 && box.right <= innerWidth && button.contains(top) ? "" : `is off screen or covered (${Math.round(box.bottom)} of ${innerHeight})`;
    }, selector);
    assert.equal(hidden, "", `${selector} ${hidden} at ${JSON.stringify(target.viewportSize())}`);
  };

  const page = await open({ width: 1280, height: 660 });
  await page.goto(HOME);
  await page.locator("#assistant-status", { hasText: "ready" }).waitFor({ state: "attached" });
  await shot(page, "1-empty");
  // Nothing typed yet: the button leads to the form, and a typed question gets a quick answer.
  await page.click('nav a[href="#sellers"]');
  await page.click("#sellers [data-ask]");
  await page.locator('[data-first="prescription"]', { hasText: "Type your numbers here first" }).waitFor();
  await inView(page, "#sample");
  await shot(page, "1-ask-first");
  await page.click('nav a[href="#assistant"]');
  await page.fill("#ns-input", "Which lens fits me best, and can both sellers make it? Compare them.");
  await page.keyboard.press("Enter");
  await page.locator("#ns-msgs", { hasText: "The form is empty" }).waitFor();
  assert.equal(sent.length, 2);
  assert.doesNotMatch(JSON.stringify(sent), /render_cruse|CRUSE/);
  await page.evaluate(() => { window.lensFinderRun().events.length = 0; });
  await page.click('nav a[href="#prescription"]');
  // Typed by hand: a forgotten sign and a missing axis are caught, then fixed.
  await page.fill("#right-sphere", "2.25");
  assert.match(await page.textContent("#checks"), /plus or minus/);
  await page.selectOption("#right-sphere-sign", "-");
  await page.fill("#right-cylinder", "0.50");
  await page.selectOption("#right-cylinder-sign", "-");
  assert.match(await page.textContent("#checks"), /no axis/);
  assert.equal(await page.inputValue("#right-sphere"), "2.25");
  await shot(page, "2-fix");
  await page.click("#sample");
  assert.match(await page.textContent("#supply"), /listed in your powers: McDaves 10 of 10, Made-up lab 8 of 10/);
  await shot(page, "3-sharp");
  await page.click('nav a[href="#lenses"]');
  assert.match(await page.textContent("#lens-list"), /Progressive photochromic/);
  assert.match(await page.textContent(".lens.best .supply"), /McDaves: in its usual range[^]*Made-up lab: in stock/);
  await shot(page, "3-lenses");
  await page.locator("#lens-list button").first().click();
  await page.locator("#sellers h1").waitFor();
  assert.match(await page.textContent("#request-text"), /Left eye: Sphere -2\.00, Cylinder -0\.75, Axis 85, Add \+2\.00/);
  assert.match(await page.getAttribute("#request-send", "href"), /^https:\/\/wa\.me\/2348152346649\?text=Hello%20McDaves/);
  await shot(page, "3-sellers");
  await page.goBack();
  await page.locator("#lenses h1").waitFor();

  await page.click('nav a[href="#sellers"]');
  await page.click("#sellers [data-ask]");
  assert.match(await page.inputValue("#ns-input"), /both sellers/);
  await page.fill("#ns-input", QUESTION);
  await page.keyboard.press("Enter");
  for (const who of ["McDaves", "Sample"]) {
    const card = page.locator("#ns-msgs .ns-consent", { hasText: who }).filter({ has: page.locator("button") });
    await card.waitFor();
    assert.match(await card.textContent(), /strongest power -2\.75, add \+2\.00: can you make them, sample price, days, and can I keep my frame\?/);
    await page.click('nav a[href="#live"]');
    if (who === "McDaves") await shot(page, "4-waiting");
    await page.click("#live-waiting a");
    await card.locator("button", { hasText: /^Allow/ }).first().waitFor();
    await inView(page, "#ns-msgs .ns-consent button");
    await card.locator("button", { hasText: /^Allow/ }).first().click();
  }
  await page.locator("#ns-msgs", { hasText: "Keep your frame" }).waitFor();
  await page.waitForFunction(() => window.lensFinderRun().events.some((event) => event.kind === "run" && event.phase === "end"));
  const contact = page.locator("#ns-msgs .contact a");
  await contact.first().waitFor();
  assert.equal(await contact.count(), 2);
  const message = new URL(await contact.first().getAttribute("href"));
  assert.equal(message.pathname, "/2348152346649");
  assert.match(message.searchParams.get("text"), /Left eye: Sphere -2\.00[^]*told me[^]*\$50/);
  assert.match(new URL(await contact.last().getAttribute("href")).searchParams.get("text"), /made-up shop[^]*\$46/);
  await inView(page, "#ns-msgs .contact .plain");
  await shot(page, "5-chat", false);
  await page.click('nav a[href="#live"]');
  await page.click(".live-mcdaves");
  assert.match(await page.textContent("#live-details"), /\$50 \(made-up sample price\)/);
  await shot(page, "6-live");
  // Privacy: the sellers' side and the desk never see more than the strongest power.
  for (const body of sent.filter(({ messages }) => !messages[0].content.startsWith("You are the assistant on the Lens Finder"))) {
    assert.doesNotMatch(JSON.stringify(body.messages), /-2\.25|-0\.50|"63"|axis 90/i);
  }
  if (save) {
    const run = await page.evaluate(() => window.lensFinderRun());
    const first = run.events[0].t;
    const recording = {
      caption: "Recorded example, not live. Made-up visitor and prescription. The agents, permissions and sellers' facts are the real ones on these sites. The AI's sentences were written for the example.",
      ...run,
      events: run.events.map((event) => ({ ...event, t: Math.round(event.t - first) })),
    };
    await writeFile(new URL("../sites/lens-finder/example-run.json", import.meta.url), `${JSON.stringify(recording, null, 1)}\n`);
  } else {
    await page.click("#live-play");
    await page.locator("#live-caption", { hasText: "Recorded example" }).waitFor();
    await page.locator('.live-mcdaves[data-status="waiting"]').waitFor({ timeout: 20000 });
  }

  const phone = await open({ width: 390, height: 844 });
  for (const [url, name] of [[HOME, "phone-finder"], ["http://localhost:8081", "phone-mcdaves"], ["http://localhost:8083", "phone-lab"]]) {
    await phone.goto(url);
    await phone.locator("#assistant-status", { hasText: "ready" }).waitFor({ state: "attached" });
    if (url === HOME) {
      await phone.click("#sample");
      for (const name of ["prescription", "lenses", "sellers", "assistant"]) {
        await phone.click(`nav a[href="#${name}"]`);
        assert.ok(await wide(phone) <= 0, `${name} scrolls sideways`);
        await shot(phone, `phone-${name}`);
      }
      await phone.click('nav a[href="#live"]');
    } else {
      await shot(phone, `${name}-prices`);
      await phone.click('nav a[href="#check"]');
      await phone.fill("#order-power", "-2.75");
      await phone.click("#order-form button");
      assert.match(await phone.textContent("#order-answer"), /Yes, we can make it/);
    }
    assert.ok(await wide(phone) <= 0, `${name} scrolls sideways`);
    await shot(phone, name);
  }
  for (const size of [{ width: 360, height: 640 }, { width: 820, height: 1100 }, { width: 1024, height: 700 }, { width: 1366, height: 650 }]) {
    const screen = await open(size);
    const look = async (name, ...buttons) => {
      await screen.evaluate((id) => { location.hash = id; }, name);
      await screen.locator(`#${name}`).waitFor();
      for (const button of buttons) await inView(screen, button);
      assert.ok(await wide(screen) <= 0, `${name} scrolls sideways at ${size.width}`);
    };
    await screen.goto(HOME);
    await screen.locator("#assistant-status", { hasText: "ready" }).waitFor({ state: "attached" });
    await look("lenses", "#lens-action");
    await look("prescription", '.bar a[href="#lenses"]', "#sample", "#clear");
    await screen.click("#sample");
    await look("prescription", '.bar a[href="#lenses"]');
    await look("sellers", "#request-choose", "#sellers [data-ask]");
    await look("lenses", "#lens-action");
    await screen.click("#lens-action");
    await look("sellers", "#request-send", "#sellers [data-ask]");
    await look("assistant", "#ns-input", "#ns-send");
    await look("live", "#live-play");
    for (const [url, next] of [["http://localhost:8081", "#prices-page .button"], ["http://localhost:8083", "#prices-page .button"]]) {
      await screen.goto(url);
      await screen.locator("#assistant-status", { hasText: "ready" }).waitFor({ state: "attached" });
      await look("prices-page", next);
      await look("check", "#order-form button");
      await look("assistant", "#ns-input", "#ns-send");
    }
    await screen.context().close();
  }
  // A first visit, with no AI account: the page says so and the example still plays.
  const visitor = await open({ width: 1280, height: 660 }, false);
  await visitor.goto(`${HOME}/#assistant`);
  await visitor.locator("#ns-msgs", { hasText: "I need an AI account" }).waitFor();
  await inView(visitor, ".choices button");
  await shot(visitor, "7-welcome");
  await visitor.click(".choices button");
  await inView(visitor, "#ns-key");
  await inView(visitor, "#ns-apply");
  await shot(visitor, "7-no-account");
  assert.deepEqual(problems, []);

  // One key, pasted once. The model the runtime suggests is not on offer, so the page picks one
  // that is. A new tab later still has the key, and no other key is ever asked for.
  await visitor.fill("#ns-key", "AIza-good");
  await visitor.waitForFunction(() => document.querySelector("#ns-model").value === "models/gemini-8-flash-lite");
  sent.length = 0;
  await visitor.click("#ns-apply");
  await visitor.locator("#assistant-status", { hasText: "ready" }).waitFor({ state: "attached" });
  await visitor.close();
  const again = await visitor.context().newPage();
  again.on("pageerror", (error) => problems.push(error.message));
  await again.goto(`${HOME}/#assistant`);
  await again.locator("#assistant-status", { hasText: "ready" }).waitFor({ state: "attached" });
  await again.fill("#ns-input", "Which lens fits me?");
  await again.keyboard.press("Enter");
  await again.locator("#ns-msgs", { hasText: "The form is empty" }).waitFor();
  assert.ok(sent.length && sent.every((body) => body.model === "models/gemini-8-flash-lite"), "the key's own model is used");
  await again.click("#setup-open");
  await again.click("#backup-keys summary");
  await again.fill("#backup-key", "unknown-key");
  await again.click("#backup-keys form button");
  await again.locator("#backup-address").waitFor();
  await shot(again, "14-unknown-key", false);

  // The first key is at its limit: the page offers a backup, and once added it answers.
  const limited = await open({ width: 360, height: 640 });
  const used = [];
  await limited.context().route("**/chat/completions", (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fallback();
    used.push(`${new URL(request.url()).host} ${request.headers().authorization}`);
    return request.headers().authorization === "Bearer gsk_backup" ? route.fallback()
      : route.fulfill({ status: 429, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: '{"error":{"message":"You exceeded your current quota"}}' });
  });
  await limited.goto(`${HOME}/#assistant`);
  await limited.locator("#assistant-status", { hasText: "ready" }).waitFor({ state: "attached" });
  const ask = async () => { await limited.fill("#ns-input", "Which lens fits me?"); await limited.keyboard.press("Enter"); };
  await ask();
  await limited.click(".choices button");
  await limited.locator("#setup[open] #backup-keys[open]").waitFor();
  await shot(limited, "8-limit", false);
  await limited.fill("#backup-key", "gsk_backup");
  await limited.click("#backup-keys form button");
  await limited.locator("#backup-keys summary", { hasText: "1 ready" }).waitFor();
  await shot(limited, "8-backup-added", false);
  await limited.reload();
  await limited.locator("#backup-keys summary", { hasText: "1 ready" }).waitFor({ state: "attached" });
  await ask();
  await limited.locator("#ns-msgs", { hasText: "The form is empty" }).waitFor();
  assert.doesNotMatch(await limited.textContent("#ns-msgs"), /takes over|refused|Groq/);
  await inView(limited, "#ns-input");
  assert.ok(await wide(limited) <= 0, "backup keys scroll sideways");
  assert.deepEqual(used.slice(-2), ["api.groq.com Bearer gsk_backup", "api.groq.com Bearer gsk_backup"]);
  await shot(limited, "9-backup-used", false);
  // The first Gemini model never answers, as on a real phone on 1 January. The other one takes
  // over in time for both sellers to be asked, and the visitor sees only the typing dots.
  const silent = await open({ width: 508, height: 960 });
  await silent.context().addInitScript(() => localStorage.setItem("lens-finder-backup-keys", '["AIza-silent"]'));
  const asked = [];
  await silent.context().route("**/chat/completions", (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fallback();
    if (!request.url().includes("googleapis")) return route.fulfill({ status: 429, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: "{}" });
    const { model, reasoning_effort } = request.postDataJSON();
    asked.push(`${model} ${reasoning_effort}`);
    return model.endsWith("flash-lite") ? undefined : route.fallback();
  });
  await silent.goto(HOME);
  await silent.locator("#assistant-status", { hasText: "ready" }).waitFor({ state: "attached" });
  await silent.click("#sample");
  await silent.click('nav a[href="#assistant"]');
  await silent.click(".ns-chat .asks button:nth-child(3)");
  await silent.click("#ns-send");
  await silent.locator(".ns-turn-status-spinner").waitFor();
  await shot(silent, "10-typing", false);
  for (let card = 0; card < 2; card++) await silent.locator("#ns-msgs .ns-consent-actions button").first().click({ timeout: 20000 });
  await silent.locator("#ns-msgs", { hasText: "Both sellers can make it" }).waitFor();
  await inView(silent, "#ns-msgs .contact .plain");
  await shot(silent, "10-silent-model", false);
  assert.doesNotMatch(await silent.textContent("#ns-msgs"), /takes over|did not answer/);
  assert.equal(asked.filter((line) => line.includes("flash-lite")).length, 1, "the silent model is asked once");
  assert.ok(asked.every((line) => line.endsWith(" low")));
  // The keyboard takes the lower part of the screen: the chat and Send stay above it.
  await silent.click("#ns-input");
  await silent.setViewportSize({ width: 508, height: 560 });
  await silent.locator("body.typing").waitFor();
  await inView(silent, "#ns-input");
  await inView(silent, "#ns-send");
  await shot(silent, "13-keyboard", false);
  await silent.setViewportSize({ width: 508, height: 960 });
  await silent.locator("body:not(.typing)").waitFor();
  await silent.click('nav a[href="#prescription"]');
  await silent.fill("#pd", "60");
  assert.equal(await silent.locator(".contact").count(), 0, "new numbers take the old message away");
  await silent.click('nav a[href="#assistant"]');
  await silent.click("#setup-open");
  await silent.click("#guide-use summary");
  await shot(silent, "12-setup", false);
  await silent.click('#guide-use a[href="#lenses"]');
  await silent.locator("#lenses").waitFor();
  assert.equal(await silent.locator("#setup[open]").count(), 0, "a link in the dialog closes it");
  await silent.click('nav a[href="#live"]');
  await shot(silent, "11-silent-live", true);
  console.log(`Browser run passed: ${sent.length} model calls.`);
} finally {
  await browser.close();
  server.kill();
}
