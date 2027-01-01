// A seller's own rules: can it make this lens, at what sample price, and how fast.
// Each seller site runs its own copy on its own facts (shop.js). No AI.
import { eyeAvailability, rangeWords } from "./core/availability.js";
import { LENSES, LENS_IDS } from "./core/lenses.js";
import { showPower } from "./core/prescription.js";

export const samplePrice = (shop, id) => {
  const dollars = shop.prices[id];
  return dollars === null || dollars === undefined ? "Ask the seller" : `$${dollars} (made-up sample price)`;
};

/** args: {lens, strongest_power, reading_add?}. Returns plain data, or {ok: false, reason}. */
export function checkOrder(shop, args) {
  const lens = LENSES[args.lens];
  if (!lens) return { ok: false, reason: "That is not a lens type we know." };
  const found = eyeAvailability(shop.range, args.lens, { sphere: args.strongest_power, add: lens.near ? args.reading_add : null });
  const answer = {
    ok: true,
    seller: shop.name,
    demo: shop.demo,
    lens: lens.name,
    can_make: "yes",
    availability: found.label,
    why: `${lens.name}, strongest power ${showPower(args.strongest_power)}: ${found.why}`,
    sample_price: samplePrice(shop, args.lens),
    time: found.time || shop.time,
    own_frame: shop.ownFrame,
    page: shop.page,
  };
  if (!Object.hasOwn(shop.prices, args.lens)) {
    return { ...answer, can_make: "no", availability: "Not made", why: `We do not make ${lens.name.toLowerCase()} lenses.`, sample_price: "None", time: "None" };
  }
  if (lens.near && !args.reading_add) {
    return { ...answer, can_make: "no", why: `${lens.name} lenses need a reading addition (Add) on the prescription.`, sample_price: "None", time: "None" };
  }
  if (found.status !== "yes") return { ...answer, can_make: "ask first", sample_price: "Ask the seller", time: "Ask the seller" };
  return answer;
}

export function shopFacts(shop) {
  return {
    name: shop.name,
    demo: shop.demo,
    facts: shop.facts,
    page: shop.page,
    price_note: shop.priceNote,
    lenses: LENS_IDS.filter((id) => Object.hasOwn(shop.prices, id)).map((id) => ({
      id, name: LENSES[id].name, about: LENSES[id].about, powers: rangeWords(shop.range, id).join(". "), sample_price: samplePrice(shop, id),
    })),
  };
}
