// Starts the agent runtime inside the page's assistant section. Follows the organisers'
// templates/site.js. These sites have no action that cannot be undone, so the runtime's own
// dialog covers anything a partner might ever ask to confirm.

const $ = (selector) => document.querySelector(selector);

function needsKey(engine) {
  return !engine.mockLLM && !engine.publisherFundedLLM && (!engine.byokKey || engine.byokKey === "demo");
}

// The consent card has no role and the status line is hidden while it waits, so name the
// card and focus its title. Enter cannot press a title, so a stray Enter answers nothing.
function focusConsentCard() {
  const card = [...document.querySelectorAll("#ns-msgs .ns-consent")].at(-1);
  const title = card?.querySelector(".ns-consent-title");
  if (!title) return;
  card.setAttribute("role", "group");
  card.setAttribute("aria-label", title.textContent);
  const active = document.activeElement;
  if (active && active !== document.body && !active.closest("#agent-app")) return;
  title.tabIndex = -1;
  title.focus();
}

/**
 * options.greeting: the first chat message once the visitor has an AI account connected.
 * options.onConsent: optional {asked(info), answered(info, decision)}.
 * Returns {engine, trace}, or null when the assistant could not start: the page still works.
 */
export async function mountAssistant({ greeting, onConsent }) {
  const status = $("#assistant-status");
  const siteBase = new URL("../", import.meta.url).href;
  try {
    const { boot } = await import("../runtime/index.js");
    const booted = await boot("#agent-app", {
      originUrl: siteBase,
      sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
    });
    const { engine } = booted;
    const ask = engine.onConsent;
    engine.onConsent = async (info) => {
      const answer = ask(info);
      onConsent?.asked(info);
      focusConsentCard();
      const decision = await answer;
      onConsent?.answered(info, decision);
      if (document.activeElement === document.body || !document.activeElement) $("#ns-input")?.focus();
      return decision;
    };
    if (needsKey(engine)) {
      status.textContent = "The assistant needs your AI account. Connect it below. Everything else on this site works without it.";
    } else {
      // Still announced, but the room on screen goes to the chat.
      status.textContent = "The assistant is ready.";
      status.classList.add("hidden");
      const first = $("#ns-msgs .ns-msg.bot");
      if (first) first.textContent = greeting;
    }
    return booted;
  } catch (error) {
    status.textContent = "The assistant could not load. You can still use the rest of this page.";
    console.error("Assistant startup failed", error);
    return null;
  }
}
