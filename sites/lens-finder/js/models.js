// Which AI model a key can use. No model name is written here: the key's own provider says what
// it offers, and this file only sorts that list. What worked is remembered in this browser.

const STORE = "lens-finder-models";
/** A message has 90 seconds, so one key gets a few models, not its whole list. */
const TRIES = 4;
const NOT_CHAT = /^(embed|image|tts|audio|live|realtime|transcri|whisper|speech|voice|moderation|guard|safeguard|robotics|computer|veo|video|lyria|sora|dall|aqa|search|research|rerank|ocr|banana|translate|compound)/;
const SIZES = [["lite", "mini", "haiku", "instant"], ["flash", "small", "fast", "turbo"], ["nano"]];

export const bare = (model) => String(model || "").replace(/^models\//, "");
const words = (id) => bare(id).toLowerCase().split(/[^a-z0-9.]+/);
/** 0 is a light model, which answers fast and costs least. SIZES.length means no known size. */
const size = (id) => {
  const found = SIZES.findIndex((names) => names.some((name) => words(id).includes(name)));
  return found < 0 ? SIZES.length : found;
};
const version = (id) => {
  const [, major = 0, minor = 0] = bare(id).match(/(?<!\d)(\d{1,2})(?:[.-](\d{1,2}))?(?!\d)/) || [];
  return Number(major) * 100 + Number(minor);
};
const early = (id) => Number(words(id).some((word) => /^(preview|exp|experimental|beta)$/.test(word)));
const free = (item) => Number(item.pricing?.prompt) === 0 && Number(item.pricing?.completion) === 0;

/**
 * The models worth trying, best first. Free ones when the provider marks them, otherwise only
 * the light ones, so a key with a bill is never moved to an expensive model by itself.
 * usual is the model the organisers' runtime suggests. It counts only if the key has it.
 */
export function rankModels(list, usual = "") {
  const chat = list.filter((item) => item?.id && item.active !== false
    && !words(item.id).some((word) => NOT_CHAT.test(word))
    && (!item.supported_parameters || item.supported_parameters.includes("tools")));
  const isUsual = (item) => bare(item.id) === bare(usual);
  const noCost = chat.filter(free);
  const light = chat.filter((item) => size(item.id) < SIZES.length);
  const pool = noCost.length ? noCost : light.length ? light : chat;
  const sorted = [...pool].sort((a, b) => early(a.id) - early(b.id) || size(a.id) - size(b.id)
    || version(b.id) - version(a.id) || a.id.length - b.id.length);
  // The best of each size in turn: when one is silent, a different kind comes next.
  const groups = {};
  for (const item of sorted) (groups[`${early(item.id)} ${size(item.id)}`] ||= []).push(item);
  const mixed = sorted.map((_, turn) => Object.values(groups).flatMap((group) => group[turn] || [])).flat();
  const suggested = chat.find(isUsual);
  const rest = mixed.filter((item) => !isUsual(item));
  // "maker/model" means a service that resells many makers' models. Some of those fail on every
  // request, so there the suggested one, known to work, goes first.
  const first = noCost.length || !light.length || bare(usual).includes("/");
  if (suggested) rest.splice(first ? 0 : 1, 0, suggested);
  return rest.slice(0, TRIES).map((item) => item.id);
}

/** A short stand-in for a key, so the list of what worked does not hold the key again. */
function mark(text) {
  let sum = 5381;
  for (const letter of text) sum = (sum * 33 + letter.codePointAt(0)) >>> 0;
  return sum.toString(36);
}

export class Models {
  constructor({ storage, fetch, patience = 4000 }) {
    Object.assign(this, { storage, fetch, patience, lists: new Map() });
  }

  /** What this key's provider offers, or null when it does not say. Asked once per visit. */
  list({ key, router }) {
    const name = `${router} ${key}`;
    if (!this.lists.has(name)) {
      const headers = { Authorization: `Bearer ${key}` };
      if (router.includes("//api.anthropic.com/")) headers["anthropic-dangerous-direct-browser-access"] = "true";
      const asked = (async () => {
        const response = await this.fetch(`${router.replace(/\/$/, "")}/models`, { headers, cache: "no-store", signal: AbortSignal.timeout(this.patience) });
        const body = response.ok ? await response.json() : null;
        return Array.isArray(body?.data) && body.data.length ? body.data : null;
      })().catch(() => null);
      this.lists.set(name, asked);
      asked.then((found) => { if (!found) this.lists.delete(name); });
    }
    return this.lists.get(name);
  }

  saved() {
    try { return JSON.parse(this.storage.getItem(STORE)) || {}; } catch { return {}; }
  }

  worked({ key, model }) {
    const saved = this.saved();
    if (saved[mark(key)] === model) return;
    try { this.storage.setItem(STORE, JSON.stringify({ ...saved, [mark(key)]: model })); } catch {}
  }

  /** The models to try for one key: the visitor's own choice, what worked last time, then the rest. */
  async forKey({ key, router, model, usual = "" }) {
    const list = await this.list({ key, router });
    const last = this.saved()[mark(key)];
    const chosen = model && bare(model) !== bare(usual) ? model : "";
    const wanted = list ? [chosen, last, ...rankModels(list, usual)].filter((id) => list.some((item) => bare(item.id) === bare(id)))
      : [chosen, last, model, usual];
    const seen = new Set();
    const order = wanted.filter((id) => id && !seen.has(bare(id)) && seen.add(bare(id)));
    return order.length ? order : [model || usual].filter(Boolean);
  }
}
