// A seller's own rules: can it make this lens, at what sample price, and how fast.
// Each seller site runs its own copy on its own facts (shop.js). No AI.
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
  const answer = {
    ok: true,
    seller: shop.name,
    demo: shop.demo,
    lens: lens.name,
    can_make: "yes",
    why: `${lens.name} lenses with a strongest power of ${showPower(args.strongest_power)} are within what we make.`,
    sample_price: samplePrice(shop, args.lens),
    time: shop.time,
    own_frame: shop.ownFrame,
    page: shop.page,
  };
  if (!Object.hasOwn(shop.prices, args.lens)) {
    return { ...answer, can_make: "no", why: `We do not make ${lens.name.toLowerCase()} lenses.`, sample_price: "None", time: "None" };
  }
  if (lens.near && !args.reading_add) {
    return { ...answer, can_make: "no", why: `${lens.name} lenses need a reading addition (Add) on the prescription.`, sample_price: "None", time: "None" };
  }
  if (Math.abs(args.strongest_power) > shop.maxPower) {
    return {
      ...answer,
      can_make: "ask first",
      why: `Powers stronger than ${shop.maxPower.toFixed(2)} are checked with us first, and so is the price.`,
      sample_price: "Ask the seller",
      time: "Ask the seller",
    };
  }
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
      id, name: LENSES[id].name, about: LENSES[id].about, sample_price: samplePrice(shop, id),
    })),
  };
}
