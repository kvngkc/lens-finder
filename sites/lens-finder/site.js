// Starts the assistant and connects the live view to what the agents really do.
import { mountAssistant } from "./core/assistant.js";
import { LiveView } from "./js/live-view.js";
import { trimEvent, KINDS } from "./js/live-state.js";

const $ = (selector) => document.querySelector(selector);
const PARTNERS = { [new URL("{{MCDAVES}}").host]: "mcdaves", [new URL("{{LAB}}").host]: "lab" };
const HOSTS = { home: location.host, partners: PARTNERS };

const tabs = [...document.querySelectorAll('[role="tab"]')];
function showTab(tab, focus = false) {
  for (const other of tabs) {
    const on = other === tab;
    other.setAttribute("aria-selected", String(on));
    other.tabIndex = on ? 0 : -1;
    $(`#${other.getAttribute("aria-controls")}`).hidden = !on;
  }
  if (focus) tab.focus();
}
for (const tab of tabs) {
  tab.addEventListener("click", () => showTab(tab));
  tab.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    showTab(tabs[(tabs.indexOf(tab) + 1) % tabs.length], true);
  });
}
for (const link of document.querySelectorAll("[data-tab]")) link.addEventListener("click", () => showTab($(`#${link.dataset.tab}`)));

const view = new LiveView($("#live-panel"), HOSTS);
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
const events = [];
function passOn(event) {
  if (!KINDS.has(event.kind) || event.phase === "update") return;
  events.push(trimEvent(event));
  view.live(event);
}

const booted = await mountAssistant({
  greeting: "I can explain your prescription, match lenses to what you need, ask two sellers and compare their answers. Lens Finder can make mistakes, so check with your optician before you order.",
  onConsent: {
    asked: (info) => {
      waiting.hidden = false;
      passOn({ kind: "consent_asked", peerOrigin: info.peerOrigin, requestText: info.requestText, t: performance.now() });
    },
    answered: (info, decision) => {
      waiting.hidden = true;
      passOn({ kind: "consent_answered", peerOrigin: info.peerOrigin, decision, t: performance.now() });
    },
  },
});
booted?.trace.addEventListener("event", ({ detail }) => passOn(detail));
// For making example-run.json from a real run (see README.md). It never leaves this tab.
window.lensFinderRun = () => ({ ...HOSTS, events });
