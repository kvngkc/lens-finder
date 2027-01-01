// Everything Lens Finder knows during a visit: the typed prescription, the needs and the
// drafted request. The page and the assistant both work through this one object, so they
// follow the same rules. It lives in this tab's memory only and is never saved or sent.
import { pairAvailability } from "../core/availability.js";
import { LENSES, LENS_IDS } from "../core/lenses.js";
import { matchLenses, NEEDS, NEED_IDS, NOTICE } from "../core/match-lenses.js";
import { checkPrescription, EYES, EYE_NAMES, showPower, writeEye } from "../core/prescription.js";
import { RANGE as MCDAVES } from "../ranges/mcdaves.js";
import { RANGE as LAB } from "../ranges/sample-lab.js";

export const FIELDS = ["sphere", "cylinder", "axis", "add"];
export const SELLERS = [
  { id: "mcdaves", name: "McDaves Opticals", short: "McDaves", range: MCDAVES, page: "{{MCDAVES}}/", about: "Real shop in Lagos. Its prices here are made-up samples.", whatsapp: "2348152346649" },
  { id: "lab", name: "Sample Lens Lab", short: "Made-up lab", range: LAB, page: "{{LAB}}/", about: "Made-up seller for this demo. It cannot take an order.", whatsapp: null },
];
const NEXT = {
  numbers: "The form is empty. Ask the visitor to type their numbers on the Prescription page, tap Use a sample there, or write the numbers in this chat.",
  needs: "No need is chosen. Explain the numbers if asked. To match lenses, ask what the glasses are for: far, reading, screens, night driving, sun, or blue cut. They can tick it on the Lenses page or say it in this chat.",
};
/** An answer as plain words for WhatsApp: no Markdown marks, and not endless. */
function plainWords(text, most = 700) {
  const words = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)").replace(/^#+\s*/gm, "").replace(/\*\*|__|`/g, "").trim();
  return words.length > most ? `${words.slice(0, words.lastIndexOf(" ", most))}…` : words;
}
const emptyEye = () => ({ sphere: "", cylinder: "", axis: "", add: "" });

export class Finder {
  constructor(clock = () => new Date()) {
    this.clock = clock;
    this.listeners = [];
    this.clear();
  }

  onChange(listener) {
    this.listeners.push(listener);
  }

  changed(source) {
    for (const listener of this.listeners) listener(source);
  }

  clear(source) {
    this.input = { right: emptyEye(), left: emptyEye(), pd: "", written: "" };
    this.needs = [];
    this.answers = new Map();
    this.draft = null;
    this.changed(source);
  }

  /** Change only the values given: {right: {sphere}, left: {...}, pd, written}. */
  setPrescription(change, source) {
    for (const side of EYES) {
      for (const field of FIELDS) {
        if (change[side]?.[field] !== undefined) this.input[side][field] = String(change[side][field]).trim();
      }
    }
    for (const field of ["pd", "written"]) if (change[field] !== undefined) this.input[field] = String(change[field]).trim();
    // A request written from older numbers, or an answer about them, must never be sent.
    this.answers.clear();
    this.draft = null;
    this.changed(source);
  }

  setNeeds(needs, source) {
    this.needs = NEED_IDS.filter((id) => needs.includes(id));
    this.draft = null;
    this.changed(source);
  }

  check() {
    return checkPrescription(this.input, this.clock());
  }

  /**
   * The lenses that fit, each with what every seller lists for both eyes. A lens no seller
   * lists in these powers goes after the ones that can be had.
   */
  matches() {
    const match = matchLenses(this.check(), this.needs);
    if (!match.ok) return match;
    const lenses = match.lenses.map((lens) => ({ ...lens, sellers: this.availability(lens.id) }));
    const canGet = (lens) => lens.sellers.some(({ status }) => status === "yes" || status === "listed");
    const first = lenses[0];
    lenses.sort((one, two) => canGet(two) - canGet(one));
    const notes = [...match.notes];
    if (lenses[0] !== first) notes.unshift(`${first.name} would fit your needs best, but no seller here lists it in your powers.`);
    return { ...match, lenses, notes };
  }

  /** What each seller lists for one lens in the visitor's exact powers. Nobody is asked. */
  availability(lensId) {
    const rx = this.check();
    if (!rx.ready || !LENSES[lensId]) return [];
    return SELLERS.map(({ id, name, short, range }) => ({ id, name, short, ...pairAvailability(range, lensId, rx, LENSES[lensId].near) }));
  }

  /** How many lens types each seller lists in these powers, for the Prescription page. */
  supply() {
    const rx = this.check();
    if (!rx.ready) return [];
    const usable = LENS_IDS.filter((id) => !LENSES[id].near || rx.add !== null);
    const all = usable.map((id) => this.availability(id));
    return SELLERS.map(({ id, short }, index) => {
      const count = (status) => all.filter((sellers) => sellers[index].status === status).length;
      return { id, short, yes: count("yes"), listed: count("listed"), of: usable.length };
    });
  }

  /**
   * The only words a seller's assistant ever gets: the lens type, the strongest power and
   * the reading addition. Under 140 characters, so the permission card shows all of it.
   */
  sellerQuestion(lensId) {
    const rx = this.check();
    if (!rx.started) return { ok: false, reason: "There is no prescription on the page yet." };
    if (!rx.ready) return { ok: false, reason: rx.errors[0].text };
    const lens = LENSES[lensId];
    if (!lens) return { ok: false, reason: "That is not a lens type this page knows." };
    const add = lens.near && rx.add !== null ? `, add ${showPower(rx.add)}` : "";
    return {
      ok: true,
      question: `${lens.name} lenses, strongest power ${showPower(rx.strongest)}${add}: can you make them, sample price, days, and can I keep my frame?`,
      sellers: SELLERS.map(({ name, page, about }) => ({ name, page, about })),
      page_check: Object.fromEntries(this.availability(lensId).map(({ name, label, why }) => [name, `${label}. ${why}`])),
    };
  }

  /** Keep what a seller's assistant said about a lens, for the message to that seller. */
  hear({ seller, lens, words }) {
    this.answers.set(`${seller} ${lens}`, plainWords(words));
  }

  /**
   * The WhatsApp message for one seller and lens: the whole prescription and the seller's own
   * answer. The made-up lab has no number, so its message opens WhatsApp for the visitor to
   * choose who gets it, such as their optician.
   */
  message(lensId, sellerId = "mcdaves") {
    const rx = this.check();
    if (!rx.started) return { ok: false, reason: "Type the numbers from your prescription first." };
    if (!rx.ready) return { ok: false, reason: rx.errors[0].text };
    const lens = LENSES[lensId];
    if (!lens) return { ok: false, reason: "That is not a lens type this page knows." };
    if (lens.near && rx.add === null) return { ok: false, reason: `${lens.name} lenses need a reading addition (Add) on the prescription.` };
    const seller = SELLERS.find(({ id }) => id === sellerId);
    const answer = this.answers.get(`${sellerId} ${lensId}`);
    const text = [
      seller.whatsapp
        ? `Hello ${seller.name}, I used the Lens Finder demo. Please can you put these lenses in my own frame?`
        : `My lens choice from the Lens Finder demo, with an answer from ${seller.name}, a made-up shop.`,
      "",
      `Lens: ${lens.name}`,
      ...EYES.map((side) => `${EYE_NAMES[side]}: ${writeEye(rx.eyes[side])}`),
      `Eye distance (PD): ${rx.pd === null ? "not measured yet" : `${rx.pd} mm`}`,
      ...(this.input.written ? [`Prescription written: ${this.input.written}`] : []),
      ...(this.needs.length ? [`Needed for: ${this.needs.map((id) => NEEDS[id].toLowerCase()).join(", ")}`] : []),
      ...(answer ? ["", `What the ${seller.name} AI assistant told me (demo, sample price):`, answer] : []),
      "",
      seller.whatsapp ? "Please check my prescription, confirm you have these exact powers, then tell me the real price and when it will be ready." : "Please check this with me before I order anywhere.",
    ].join("\n");
    return { ok: true, lens: lens.name, seller: seller.name, text, link: `https://wa.me/${seller.whatsapp || ""}?text=${encodeURIComponent(text)}` };
  }

  /** Write the WhatsApp message to McDaves. It is only shown: the visitor sends it. */
  draftRequest(lensId, source) {
    const { ok, reason, ...draft } = this.message(lensId);
    if (!ok) return { ok, reason };
    this.draft = draft;
    this.changed(source);
    return { ok: true, lens: draft.lens, seller: draft.seller, message: draft.text, next: "The message is on this site's Sellers page, and a WhatsApp button appears under your reply. Nothing was sent. The visitor reads it and sends it." };
  }

  /** What is still needed before lenses can be matched: "numbers", "needs" or nothing. */
  missing() {
    if (!this.check().started) return "numbers";
    return this.needs.length ? null : "needs";
  }

  /** What the assistant reads. The page shows the visitor the same list before they chat. */
  getState() {
    const rx = this.check();
    const match = this.matches();
    const missing = this.missing();
    return {
      ...(missing && { missing, next: NEXT[missing] }),
      today: this.clock().toDateString(),
      typed: structuredClone(this.input),
      status: !rx.started ? "empty" : rx.ready ? "complete" : "needs fixing",
      fix_first: rx.errors.map((item) => item.text),
      ask_about: rx.warnings.map((item) => item.text),
      what_numbers_mean: Object.fromEntries(EYES.map((side) => [side, rx.explanation[side].map((line) => `${line.field} ${line.value}: ${line.text}`)])),
      needs: this.needs.map((id) => ({ id, name: NEEDS[id] })),
      all_needs: NEEDS,
      lenses: match.ok ? match.lenses.map(({ id, name, about, why, watch, sellers }) => ({
        id, name, about, why, watch,
        availability: Object.fromEntries(sellers.map((item) => [item.name, [item.label, item.why, item.confirm].filter(Boolean).join(" ").replace(item.label, `${item.label}.`)])),
      })) : [],
      lens_notes: match.ok ? match.notes : [match.reason],
      request_drafted: this.draft ? `${this.draft.lens} from ${this.draft.seller}` : "no",
      sellers: SELLERS.map(({ name, page, about }) => ({ name, page, about })),
      notice: NOTICE,
    };
  }
}

/** Check numbers that are not on the page, for "what does this mean" and for other sites. */
export function checkNumbers(args, today = new Date()) {
  const eye = (side) => Object.fromEntries(FIELDS.map((field) => [field, args[`${side}_${field}`] || ""]));
  const rx = checkPrescription({ right: eye("right"), left: eye("left"), pd: args.pd || "" }, today);
  const match = matchLenses(rx, args.needs || []);
  return {
    status: !rx.started ? "empty" : rx.ready ? "complete" : "needs fixing",
    fix_first: rx.errors.map((item) => item.text),
    ask_about: rx.warnings.map((item) => item.text),
    what_numbers_mean: Object.fromEntries(EYES.map((side) => [side, rx.explanation[side].map((line) => `${line.field} ${line.value}: ${line.text}`)])),
    lenses: match.ok ? match.lenses.map(({ id, name, why, watch }) => ({ id, name, why, watch })) : [],
    notice: NOTICE,
  };
}
