// Backup AI keys. When the visitor's AI account refuses a call because of a limit, a bad key
// or an outage, the same call goes to the next key they added. The organisers' runtime stays
// unchanged: this wraps its one model call. Keys stay in this browser, as the runtime's do.

const STORE = "lens-finder-backup-keys";
const MINUTE = 60000;
const GOOGLE = "generativelanguage.googleapis.com";

/** How long to leave a key alone after this refusal, or 0 when another key would not help. */
export function restTime(status) {
  if (status === 401 || status === 402 || status === 403) return 60 * MINUTE;
  if (status === 429) return 10 * MINUTE;
  if (status === 413 || status >= 500) return MINUTE;
  return 0;
}

/**
 * Gemini signs its tool calls and refuses a history without a signature. Other providers do
 * not know the field. So a call that changes provider half way needs its history adjusted.
 * The stand-in value is the one Google documents for calls made by another model.
 */
export function fitMessages(messages, router) {
  const google = router.includes(GOOGLE);
  return messages.map((message) => {
    if (!message.tool_calls?.length) return message;
    if (!google) return { ...message, tool_calls: message.tool_calls.map(({ extra_content, ...call }) => call) };
    if (message.tool_calls.some((call) => call.extra_content?.google?.thought_signature)) return message;
    const [first, ...rest] = message.tool_calls;
    return { ...message, tool_calls: [{ ...first, extra_content: { google: { thought_signature: "skip_thought_signature_validator" } } }, ...rest] };
  });
}

export class BackupKeys {
  /** providerFor(key) returns {name, router, model} or null, as the runtime's own does. */
  constructor({ providerFor, storage, now = () => Date.now() }) {
    Object.assign(this, { providerFor, storage, now, resting: new Map(), onSwitch: null, onNoBackup: null });
  }

  list() {
    let keys = [];
    try { keys = JSON.parse(this.storage.getItem(STORE) || "[]"); } catch {}
    return (Array.isArray(keys) ? keys : []).flatMap((key) => {
      const provider = this.providerFor(key);
      return provider ? [{ key, name: provider.name, router: provider.router, model: provider.model }] : [];
    });
  }

  save(keys) {
    try { this.storage.setItem(STORE, JSON.stringify(keys)); return true; } catch { return false; }
  }

  /** Returns what went wrong, or "" when the key was added. */
  add(text, keyInUse = "") {
    const key = text.trim();
    const keys = this.list().map((item) => item.key);
    if (!key) return "Paste a key first.";
    if (!this.providerFor(key)) return "This page does not know that kind of key. Use one from OpenRouter, Groq, Google AI Studio, OpenAI, Anthropic or Otari.";
    if (key === keyInUse || keys.includes(key)) return "That key is already in use here.";
    return this.save([...keys, key]) ? "" : "This browser did not let the page keep the key.";
  }

  remove(index) {
    this.save(this.list().map((item) => item.key).filter((_, at) => at !== index));
  }

  rests(key) {
    return (this.resting.get(key) || 0) > this.now();
  }

  /** Make every model call of LlmClient, for this site's agents and the sellers', use the backups. */
  attach(LlmClient) {
    const backups = this;
    const chat = LlmClient.prototype.chat;
    LlmClient.prototype.chat = async function chatWithBackups(call) {
      if (this.mock || this.publisherFunded) return chat.call(this, call);
      const own = { client: this, key: this.apiKey, router: this.baseUrl, model: call.model, name: backups.providerFor(this.apiKey)?.name || "Your AI account" };
      const all = [own, ...backups.list().filter((item) => item.key !== this.apiKey)];
      const awake = all.filter((item) => !backups.rests(item.key));
      let refused = null;
      let from = null;
      const tried = [];
      for (const item of awake.length ? awake : all) {
        if (from) backups.onSwitch?.(from, item.name);
        const client = item.client || new LlmClient({ baseUrl: item.router, apiKey: item.key, trace: this.trace });
        try {
          return await chat.call(client, { ...call, model: item.model, messages: fitMessages(call.messages, item.router) });
        } catch (error) {
          // A refused backup never hides why the first key failed.
          const rest = restTime(error?.status || 0);
          if (call.signal?.aborted || (!rest && !refused)) throw error;
          if (rest) backups.resting.set(item.key, backups.now() + rest);
          tried.push(`${item.name}${error?.status ? ` (HTTP ${error.status})` : ""}`);
          refused ||= error;
          from = item.name;
        }
      }
      if (tried.length > 1) refused.message += ` Backup keys tried: ${tried.slice(1).join(", ")}.`;
      else if (all.length === 1) backups.onNoBackup?.();
      throw refused;
    };
  }
}

/** The small form under the chat. keyInUse() returns the key the assistant runs on now. */
export function drawBackupKeys(root, backups, keyInUse) {
  const find = (selector) => root.querySelector(selector);
  const draw = () => {
    const items = backups.list();
    find("summary").textContent = items.length ? `Backup keys: ${items.length} ready` : "Add a backup key";
    find("ol").replaceChildren(...items.map((item, index) => {
      const row = document.createElement("li");
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "bare";
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", `Remove the ${item.name} key ending ${item.key.slice(-4)}`);
      remove.addEventListener("click", () => { backups.remove(index); draw(); find("input").focus(); });
      row.append(`${item.name}, ending ${item.key.slice(-4)} `, remove);
      return row;
    }));
  };
  find("form").addEventListener("submit", (event) => {
    event.preventDefault();
    const problem = backups.add(find("input").value, keyInUse());
    find("[role=status]").textContent = problem || "Added. It takes over when a key before it is refused.";
    if (!problem) find("input").value = "";
    draw();
  });
  draw();
}
