// Keeps one good key working, and lets other keys stand in. When a model refuses a call (a limit,
// an outage) or stays silent, the same call goes to the next model the same key can use
// (models.js), then to any other key the visitor added. The organisers' runtime stays
// unchanged: this wraps its one model call. Keys stay in this browser.
import { Models, bare } from "./models.js";

const STORE = "lens-finder-backup-keys";
const MINUTE = 60000;
const GOOGLE = "generativelanguage.googleapis.com";
/** A message has 90 seconds for about eight calls in a row, so one silent call may not take them all. */
export const SILENCE = 12000;

/** Refusals that can mean "not with this model", such as one that is gone or has no tools. */
const WRONG_MODEL = [400, 404, 422];

/** Refusals of the key itself. 402 is not one: with no credit left, a free model may still answer. */
const BAD_KEY = [401, 403];

/** How long to leave a key alone after this refusal, or 0 when another key would not help. */
export function restTime(status) {
  if (status === 401 || status === 402 || status === 403) return 60 * MINUTE;
  if (status === 404) return 60 * MINUTE;
  if (status === 429) return 10 * MINUTE;
  if (status === 413 || status >= 500) return MINUTE;
  return 0;
}

/**
 * Gemini signs its tool calls and refuses a history without a signature. Other providers do
 * not know the field. So a call that changes provider half way needs its history adjusted.
 * The stand-in value is the one Google documents for calls made by another model.
 * isOwn(signature) says whether the model about to be called made that signature.
 */
export function fitMessages(messages, router, isOwn = () => true) {
  const google = router.includes(GOOGLE);
  return messages.map((message) => {
    if (!message.tool_calls?.length) return message;
    if (!google) return { ...message, tool_calls: message.tool_calls.map(({ extra_content, ...call }) => call) };
    const signature = message.tool_calls.map((call) => call.extra_content?.google?.thought_signature).find(Boolean);
    if (signature && isOwn(signature)) return message;
    const [first, ...rest] = message.tool_calls.map(({ extra_content, ...call }) => call);
    return { ...message, tool_calls: [{ ...first, extra_content: { google: { thought_signature: "skip_thought_signature_validator" } } }, ...rest] };
  });
}

export const NEEDS_ADDRESS = "The page cannot tell whose key this is. Add the provider's API address below.";

export class BackupKeys {
  /** providerFor(key) returns {name, router, model} or null, as the runtime's own does. */
  constructor({ providerFor, storage, fetch, now = () => Date.now(), silence = SILENCE }) {
    this.models = new Models({ storage, fetch });
    this.proven = new Set();
    Object.assign(this, { providerFor, storage, now, silence, resting: new Map(), signedBy: new Map(), watches: new WeakMap(), onNoBackup: null });
  }

  list() {
    let keys = [];
    try { keys = JSON.parse(this.storage.getItem(STORE) || "[]"); } catch {}
    // A key is saved alone, or with its web address when the page cannot tell whose it is.
    return (Array.isArray(keys) ? keys : []).flatMap((saved) => {
      const { key, router } = typeof saved === "string" ? { key: saved } : saved || {};
      if (key && router) return [{ key, router, name: new URL(router).host, usual: "", saved }];
      const provider = this.providerFor(key);
      return provider ? [{ key, router: provider.router, name: provider.name, usual: provider.model, saved }] : [];
    });
  }

  save(keys) {
    try { this.storage.setItem(STORE, JSON.stringify(keys)); return true; } catch { return false; }
  }

  /** Returns what went wrong, or "" when the key was added. address is for a key the page does not know. */
  async add(text, { keyInUse = "", address = "" } = {}) {
    const key = text.trim();
    const items = this.list();
    if (!key) return "Paste a key first.";
    if (key === keyInUse || items.some((item) => item.key === key)) return "That key is already in use here.";
    let saved = key;
    if (!this.providerFor(key)) {
      if (!address.trim()) return NEEDS_ADDRESS;
      let url = null;
      try { url = new URL(address.trim()); } catch {}
      if (url?.protocol !== "https:") return "The address must start with https://";
      const router = (url.origin + url.pathname).replace(/\/$/, "");
      if (!await this.models.list({ key, router })) return "That address did not accept the key. Check both. It often ends in /v1.";
      saved = { key, router };
    }
    return this.save([...items.map((item) => item.saved), saved]) ? "" : "This browser did not let the page keep the key.";
  }

  remove(index) {
    this.save(this.list().map((item) => item.saved).filter((_, at) => at !== index));
  }

  /** A bad key rests with all its models. A limit or an outage rests only that model. */
  rests({ key, model }) {
    return [key, `${key} ${bare(model)}`].some((name) => (this.resting.get(name) || 0) > this.now());
  }

  rest({ key, model }, status) {
    const name = BAD_KEY.includes(status) ? key : `${key} ${bare(model)}`;
    this.resting.set(name, this.now() + (status ? restTime(status) : 5 * MINUTE));
  }

  /**
   * The runtime's client does not say when an answer starts, so listen where it fetches.
   * Only calls this class started are touched. Gemini is also asked to think briefly.
   */
  listen(scope) {
    const { watches } = this;
    const fetch = scope.fetch.bind(scope);
    scope.fetch = async (input, init) => {
      const heard = init?.signal && watches.get(init.signal);
      if (!heard) return fetch(input, init);
      const body = String(input).includes(GOOGLE) ? JSON.stringify({ ...JSON.parse(init.body), reasoning_effort: "low" }) : init.body;
      const response = await fetch(input, { ...init, body });
      if (!response.ok || !response.body) { heard(); return response; }
      const stream = response.body.pipeThrough(new TransformStream({ transform(chunk, out) { heard(); out.enqueue(chunk); } }));
      return new Response(stream, { status: response.status, headers: response.headers });
    };
  }

  /** Run one call. With patient false, it stops when nothing has come back in time. */
  async inTime(signal, patient, run) {
    const control = new AbortController();
    const stop = () => control.abort(signal.reason);
    if (signal?.aborted) stop();
    signal?.addEventListener("abort", stop, { once: true });
    let silent = false;
    const timer = patient ? null : setTimeout(() => {
      silent = true;
      control.abort(new DOMException("The AI model did not answer in time.", "TimeoutError"));
    }, this.silence);
    this.watches.set(control.signal, () => clearTimeout(timer));
    try {
      return await run(control.signal);
    } catch (error) {
      if (silent && !signal?.aborted) throw Object.assign(new Error("The AI model did not answer in time."), { silent });
      throw error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
    }
  }

  /** Make every model call of LlmClient, for this site's agents and the sellers', use the backups. */
  attach(LlmClient) {
    const backups = this;
    const chat = LlmClient.prototype.chat;
    LlmClient.prototype.chat = async function chatWithBackups(call) {
      if (this.mock || this.publisherFunded) return chat.call(this, call);
      const provider = backups.providerFor(this.apiKey);
      const own = { client: this, key: this.apiKey, router: this.baseUrl, model: call.model, usual: provider?.router === this.baseUrl ? provider.model : "", name: provider?.name || "Your AI account" };
      const added = backups.list().filter((item) => item.key !== this.apiKey);
      const all = (await Promise.all([own, ...added].map(async (item) => (await backups.models.forKey(item)).map((model) => ({ ...item, model }))))).flat();
      const awake = all.filter((item) => !backups.rests(item));
      const queue = awake.length ? awake : all;
      let refused = null;
      const tried = [];
      const badKeys = new Set();
      for (const item of queue) {
        if (badKeys.has(item.key)) continue;
        const client = item.client || new LlmClient({ baseUrl: item.router, apiKey: item.key, trace: this.trace });
        try {
          const messages = fitMessages(call.messages, item.router, (signature) => (backups.signedBy.get(signature) ?? bare(item.model)) === bare(item.model));
          const answer = await backups.inTime(call.signal, item === queue.at(-1), (signal) => chat.call(client, { ...call, model: item.model, messages, signal }));
          for (const made of answer?.toolCalls || []) {
            const signature = made.extra_content?.google?.thought_signature;
            if (signature) backups.signedBy.set(signature, bare(item.model));
          }
          backups.proven.add(`${item.key} ${item.model}`);
          backups.models.worked(item);
          return answer;
        } catch (error) {
          // A refused backup never hides why the first key failed.
          const status = error?.status || 0;
          const rests = restTime(status) || error?.silent;
          const passOn = rests || (WRONG_MODEL.includes(status) && !backups.proven.has(`${item.key} ${item.model}`));
          if (call.signal?.aborted || (!passOn && !refused)) throw error;
          if (rests) backups.rest(item, status);
          if (BAD_KEY.includes(status)) badKeys.add(item.key);
          tried.push(`${item.name} ${bare(item.model)}${status ? ` (HTTP ${status})` : error?.silent ? " (no answer)" : ""}`);
          refused ||= error;
        }
      }
      if (tried.length > 1) refused.message += ` Also tried: ${tried.slice(1).join(", ")}.`;
      if (!added.length) backups.onNoBackup?.();
      throw refused;
    };
  }
}

/** The small form in the settings. keyInUse() returns the key the assistant runs on now. */
export function drawBackupKeys(root, backups, keyInUse) {
  const find = (selector) => root.querySelector(selector);
  const draw = () => {
    const items = backups.list();
    find("summary").textContent = items.length ? `Extra keys: ${items.length} ready` : "Add another key (optional)";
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
  find("form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const [key, address] = [find("#backup-key"), find("#backup-address")];
    find("[role=status]").textContent = "Checking the key…";
    const problem = await backups.add(key.value, { keyInUse: keyInUse(), address: address.value });
    find("[role=status]").textContent = problem || "Added. It takes over when your first key cannot answer.";
    find(".address").hidden = !problem || (find(".address").hidden && problem !== NEEDS_ADDRESS);
    if (!problem) key.value = address.value = "";
    draw();
  });
  draw();
}
