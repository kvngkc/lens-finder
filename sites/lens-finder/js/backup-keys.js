// Backup AI models and keys. When the visitor's AI account refuses a call (a limit, a bad key,
// an outage) or stays silent, the same call goes to the next one: first the other Gemini model
// on the same Google key, which has its own limit, then the keys they added. The organisers'
// runtime stays unchanged: this wraps its one model call. Keys stay in this browser.

const STORE = "lens-finder-backup-keys";
const MINUTE = 60000;
const GOOGLE = "generativelanguage.googleapis.com";
const LIGHT_MODEL = "models/gemini-3.5-flash-lite";
const LIGHT_NAME = "Gemini 3.5 Flash-Lite";
/** A message has 90 seconds for about eight calls in a row, so one silent call may not take them all. */
export const SILENCE = 12000;
const bare = (model) => String(model || "").replace(/^models\//, "");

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

export class BackupKeys {
  /** providerFor(key) returns {name, router, model} or null, as the runtime's own does. */
  constructor({ providerFor, storage, now = () => Date.now(), silence = SILENCE }) {
    Object.assign(this, { providerFor, storage, now, silence, resting: new Map(), signedBy: new Map(), watches: new WeakMap(), onNoBackup: null });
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

  /** A bad key rests with all its models. A limit or an outage rests only that model. */
  rests({ key, model }) {
    return [key, `${key} ${bare(model)}`].some((name) => (this.resting.get(name) || 0) > this.now());
  }

  rest({ key, model }, status) {
    const name = [401, 402, 403].includes(status) ? key : `${key} ${bare(model)}`;
    this.resting.set(name, this.now() + (status ? restTime(status) : 5 * MINUTE));
  }

  /**
   * A Google key is good for two models, each with its own limit. The lighter one answered in
   * about a second in a real run where the usual one stayed silent, so it goes first, unless
   * the visitor chose a model themselves.
   */
  withLightModel(item) {
    if (!item.router.includes(GOOGLE) || bare(item.model) === bare(LIGHT_MODEL)) return [item];
    const light = { ...item, model: LIGHT_MODEL, name: LIGHT_NAME };
    const usual = bare(this.providerFor(item.key)?.model) === bare(item.model);
    return usual ? [light, item] : [item, light];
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
      const own = { client: this, key: this.apiKey, router: this.baseUrl, model: call.model, name: backups.providerFor(this.apiKey)?.name || "Your AI account" };
      const added = backups.list().filter((item) => item.key !== this.apiKey);
      const all = [own, ...added].flatMap((item) => backups.withLightModel(item));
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
          return answer;
        } catch (error) {
          // A refused backup never hides why the first key failed.
          const status = error?.status || 0;
          const passOn = restTime(status) || error?.silent;
          if (call.signal?.aborted || (!passOn && !refused)) throw error;
          if (passOn) backups.rest(item, status);
          if ([401, 402, 403].includes(status)) badKeys.add(item.key);
          tried.push(`${item.name}${status ? ` (HTTP ${status})` : error?.silent ? " (no answer)" : ""}`);
          refused ||= error;
        }
      }
      if (tried.length > 1) refused.message += ` Also tried: ${tried.slice(1).join(", ")}.`;
      if (!added.length) backups.onNoBackup?.();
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
    find("[role=status]").textContent = problem || "Added. It takes over when the one before it is refused or does not answer.";
    if (!problem) find("input").value = "";
    draw();
  });
  draw();
}
