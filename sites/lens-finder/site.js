// Starts the assistant and connects the live view to what the agents really do.
import { mountAssistant } from "./core/assistant.js";
import { finder } from "./js/app.js";
import { BackupKeys, drawBackupKeys } from "./js/backup-keys.js";
import { bare } from "./js/models.js";
import { SellerAnswers } from "./js/answers.js";
import { LiveView } from "./js/live-view.js";
import { trimEvent, KINDS } from "./js/live-state.js";

const $ = (selector) => document.querySelector(selector);
const PARTNERS = { [new URL("{{MCDAVES}}").host]: "mcdaves", [new URL("{{LAB}}").host]: "lab" };
const HOSTS = { home: location.host, partners: PARTNERS };

// A question about the visitor's own lenses is no use before the page has what it needs, so
// go to the page that asks for it and say so. Returns false when nothing is missing.
function askFirst(needs) {
  const rx = finder.check();
  const stop = !rx.started ? ["prescription", "Type your numbers here first, or use a sample. Then ask the assistant."]
    : needs === "numbers" ? null
      : !rx.ready ? ["prescription", "Fix the numbers marked below first. Then ask the assistant."]
        : finder.missing() ? ["lenses", "Choose what the glasses are for first. Then ask the assistant."] : null;
  if (!stop) return false;
  const note = $(`[data-first="${stop[0]}"]`);
  note.textContent = stop[1];
  note.hidden = false;
  location.hash = `#${stop[0]}`;
  return true;
}
finder.onChange(() => document.querySelectorAll("[data-first]").forEach((note) => { note.hidden = true; }));

// A suggested question is only typed into the chat. The visitor reads it and sends it.
for (const button of document.querySelectorAll("[data-ask]")) {
  button.addEventListener("click", () => {
    if (askFirst(button.dataset.needs)) return;
    location.hash = "#assistant";
    const box = $("#ns-input");
    if (!box) return;
    box.value = button.dataset.ask;
    box.dispatchEvent(new Event("input", { bubbles: true }));
    setTimeout(() => box.focus());
  });
}

const view = new LiveView($("#live"), HOSTS);
$("#live-play").addEventListener("click", async () => {
  try {
    const response = await fetch(new URL("./example-run.json", import.meta.url));
    if (!response.ok) throw new Error(String(response.status));
    view.replay(await response.json());
  } catch {
    $("#live-caption").textContent = "The example could not load. Check your connection and try again.";
  }
});

const waiting = $("#live-waiting");
const assistantLink = $('nav a[href="#assistant"]');
const events = [];
const sellers = new SellerAnswers(PARTNERS);
function passOn(event) {
  sellers.add(event);
  if (!KINDS.has(event.kind) || event.phase === "update") return;
  events.push(trimEvent(event));
  view.live(event);
}

// While a phone's keyboard is up, the menu and the small line make room for the chat.
let tallest = innerHeight;
let widest = innerWidth;
addEventListener("resize", () => {
  if (innerWidth !== widest) [tallest, widest] = [0, innerWidth];
  tallest = Math.max(tallest, innerHeight);
  const typing = innerWidth <= 760 && innerHeight < tallest * 0.75 && document.activeElement?.id === "ns-input";
  document.body.classList.toggle("typing", typing);
  if (typing) $("#ns-msgs").scrollTop = $("#ns-msgs").scrollHeight;
});

// Everything that is not the chat sits behind the gear.
const setup = $("#setup");
const account = () => $("#setup .ns-settings");
function showSetup(part) {
  if (!setup.open) setup.showModal();
  if (!part) return;
  part.open = true;
  part.scrollIntoView({ block: "start" });
}
$("#setup-open").addEventListener("click", () => showSetup());
$("#setup-close").addEventListener("click", () => setup.close());
setup.addEventListener("click", (event) => { if (event.target === setup || event.target.closest('a[href^="#"]')) setup.close(); });
setup.addEventListener("close", () => { if (account()) account().open = false; });

function chatButton(text, press, plain) {
  const button = document.createElement("button");
  button.type = "button";
  if (plain) button.className = "plain";
  button.textContent = text;
  button.addEventListener("click", press);
  return button;
}

// Under an answer about sellers: one tap opens WhatsApp with the prescription and that
// seller's own answer already written. The visitor still presses send there.
function offerContact() {
  const answer = [...document.querySelectorAll("#ns-msgs .ns-msg.bot")].at(-1);
  if (!sellers.lens || !answer) return;
  sellers.found.forEach((item) => finder.hear(item));
  const heard = (id) => sellers.found.findLast((item) => item.seller === id)?.lens;
  const links = [["mcdaves", heard("mcdaves") || sellers.lens, "WhatsApp McDaves"], ["lab", heard("lab"), "Share the sample lab's answer"]]
    .map(([id, lens, label]) => ({ id, label, ...(lens ? finder.message(lens, id) : {}) })).filter((item) => item.ok);
  sellers.lens = null;
  if (!links.length) return;
  const box = document.createElement("div");
  box.className = "contact";
  const choices = document.createElement("div");
  choices.className = "choices";
  choices.append(...links.map(({ id, label, link }) => {
    const button = document.createElement("a");
    button.className = id === "mcdaves" ? "button" : "button plain";
    Object.assign(button, { href: link, target: "_blank", rel: "noopener noreferrer", textContent: label });
    return button;
  }));
  const note = document.createElement("p");
  note.textContent = "Your prescription is in the message. Nothing is sent until you press send in WhatsApp.";
  box.append(choices, note);
  answer.append(box);
  $("#ns-msgs").scrollTop = $("#ns-msgs").scrollHeight;
}
// A message written from older numbers must not stay one tap away.
let numbers = "";
finder.onChange(() => {
  const now = JSON.stringify([finder.input, finder.needs]);
  if (now !== numbers) document.querySelectorAll("#ns-msgs .contact").forEach((box) => box.remove());
  numbers = now;
});

// The first message for a visitor with no AI account yet.
function welcome() {
  $("#assistant-status").classList.add("hidden");
  const first = $("#ns-msgs .ns-msg.bot");
  const choices = document.createElement("div");
  choices.className = "choices";
  choices.append(
    chatButton("Connect an AI account", () => showSetup(account())),
    chatButton("Show me how", () => showSetup($("#guide-key")), true),
    chatButton("Watch an example", () => { location.hash = "#live"; }, true),
  );
  first.textContent = "I can explain your prescription, match lenses to what you need, and ask two sellers. To answer, I need an AI account. A free one works.";
  first.append(choices);
}

const booted = await mountAssistant({
  greeting: "I can explain your prescription, match lenses to what you need, ask two sellers and compare their answers.",
  onConsent: {
    asked: (info) => {
      waiting.hidden = false;
      assistantLink.dataset.waiting = "true";
      passOn({ kind: "consent_asked", peerOrigin: info.peerOrigin, requestText: info.requestText, t: performance.now() });
    },
    answered: (info, decision) => {
      waiting.hidden = true;
      delete assistantLink.dataset.waiting;
      passOn({ kind: "consent_answered", peerOrigin: info.peerOrigin, decision, t: performance.now() });
    },
  },
});
if (booted) {
  // The suggested questions sit in the chat box, just above where the visitor types.
  $("#ns-msgs").after($(".asks"));
  $("#setup-open").before($("#ns-newchat"));
  const actions = [...document.querySelectorAll('#agent-app [data-ns-slot="chat"] details')].find((item) => /website actions? connected/.test(item.textContent));
  if (actions) $(".agents-panel").append(actions);
  if (!$("#assistant-status").classList.contains("hidden")) welcome();
  // The runtime marks its input row while it answers. When that ends, the answer is on screen.
  const row = $("#ns-input").closest("[data-turn-active]") || $("#ns-input").parentElement;
  new MutationObserver(() => row.dataset.turnActive === "false" && offerContact()).observe(row, { attributeFilter: ["data-turn-active"] });
  // The runtime opens its settings when it needs something, so show them then.
  account().open = false;
  new MutationObserver(() => account().open && showSetup()).observe(account(), { attributeFilter: ["open"] });
  const [{ LlmClient }, { providerForApiKey }] = await Promise.all([import("./runtime/llm.js"), import("./runtime/ui.js")]);
  let storage = { getItem: () => null, setItem: () => { throw new Error("No storage"); } };
  try { storage = window.localStorage; } catch {}
  const backups = new BackupKeys({ providerFor: providerForApiKey, storage, fetch: window.fetch.bind(window) });
  // Changing to another model or key is silent. Only a visitor with nothing left is told.
  backups.onNoBackup = () => {
    const line = document.createElement("div");
    line.className = "ns-msg bot";
    line.textContent = "Your key could not answer with any model I tried. Wait a little and ask again, or add another key.";
    const choices = document.createElement("div");
    choices.className = "choices";
    choices.append(chatButton("Add another key", () => showSetup($("#backup-keys"))));
    line.append(choices);
    $("#ns-msgs").append(line);
  };
  backups.listen(window);
  backups.attach(LlmClient);
  drawBackupKeys($("#backup-keys"), backups, () => booted.engine.byokKey);
  // The settings form suggests a model by name. Keep it only if the key really has it. A key
  // the page does not know is sent nowhere until the visitor types its provider's address.
  const [keyBox, addressBox, modelBox] = ["#ns-key", "#ns-router", "#ns-model"].map($);
  const fitModel = async (router, usual) => {
    const key = keyBox.value.trim();
    if (!key || !/^https:/.test(router)) return;
    const list = await backups.models.list({ key, router });
    const has = (id) => list.some((item) => bare(item.id) === bare(id));
    if (!list || keyBox.value.trim() !== key || (modelBox.value && has(modelBox.value))) return;
    [modelBox.value] = await backups.models.forKey({ key, router, usual });
  };
  let soon;
  keyBox.addEventListener("input", () => {
    const provider = providerForApiKey(keyBox.value);
    clearTimeout(soon);
    if (provider) soon = setTimeout(() => fitModel(provider.router, provider.model), 300);
  });
  addressBox.addEventListener("change", () => fitModel(addressBox.value.trim(), ""));
}
booted?.trace.addEventListener("event", ({ detail }) => passOn(detail));
// For making example-run.json from a real run (see README.md). It never leaves this tab.
window.lensFinderRun = () => ({ ...HOSTS, events });
