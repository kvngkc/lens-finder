// Starts the assistant and connects the live view to what the agents really do.
import { mountAssistant } from "./core/assistant.js";
import { finder } from "./js/app.js";
import { BackupKeys, drawBackupKeys } from "./js/backup-keys.js";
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
function passOn(event) {
  if (!KINDS.has(event.kind) || event.phase === "update") return;
  events.push(trimEvent(event));
  view.live(event);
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
  $(".under").append($("#ns-newchat"));
  const actions = [...document.querySelectorAll('#agent-app [data-ns-slot="chat"] details')].find((item) => /website actions? connected/.test(item.textContent));
  if (actions) $(".agents-panel").append(actions);
  const [{ LlmClient }, { providerForApiKey }] = await Promise.all([import("./runtime/llm.js"), import("./runtime/ui.js")]);
  let storage = { getItem: () => null, setItem: () => { throw new Error("No storage"); } };
  try { storage = window.localStorage; } catch {}
  const backups = new BackupKeys({ providerFor: providerForApiKey, storage });
  const say = (text) => {
    // Two sellers' agents can meet the same limit at once. Say it once.
    if ([...document.querySelectorAll("#ns-msgs .switched")].at(-1)?.textContent === text) return;
    const line = document.createElement("div");
    line.className = "ns-msg bot switched";
    line.textContent = text;
    $("#ns-msgs")?.append(line);
    line.scrollIntoView({ block: "nearest" });
  };
  backups.onSwitch = (from, to, silent) => say(`${from} ${silent ? "did not answer in time" : "refused the call"}, so ${to} takes over.`);
  backups.onNoBackup = () => {
    $("#backup-keys").open = true;
    say("You can add a backup key from another provider under this chat. It takes over when this happens.");
  };
  backups.listen(window);
  backups.attach(LlmClient);
  drawBackupKeys($("#backup-keys"), backups, () => booted.engine.byokKey);
}
booted?.trace.addEventListener("event", ({ detail }) => passOn(detail));
// For making example-run.json from a real run (see README.md). It never leaves this tab.
window.lensFinderRun = () => ({ ...HOSTS, events });
