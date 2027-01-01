// Can a seller supply these exact powers? Ordinary code, no AI, on the range each seller
// publishes (sites/<seller>/range.js). Lens Finder runs it in the page, for each eye, so the
// answer is there before anyone is asked and the prescription goes nowhere.
import { LENS_IDS } from "./lenses.js";
import { EYES, showPower } from "./prescription.js";

// From best to worst. "listed" is on the seller's list, but it checks stock and price first.
const ORDER = ["yes", "listed", "ask", "no"];
const worse = (one, two) => (ORDER.indexOf(two.status) > ORDER.indexOf(one.status) ? two : one);

/** One eye: {sphere, cylinder, add}. Returns {status, label, why, time?}. */
export function eyeAvailability(range, lensId, eye) {
  const bands = range.lenses[lensId];
  if (!bands) return { status: "no", label: "Not made", why: "It does not make this lens type." };
  const sphere = eye.sphere ?? 0;
  const cylinder = eye.cylinder ?? 0;
  // A lens with a cylinder has two powers. Both must be inside the range.
  const low = Math.min(sphere, sphere + cylinder);
  const high = Math.max(sphere, sphere + cylinder);
  const quarters = [sphere, cylinder].every((value) => Number.isInteger(value * 4));
  const band = quarters && bands.find((item) => low >= item.from && high <= item.to
    && Math.abs(cylinder) <= (item.cylinder ?? Infinity)
    && (!eye.add || !item.add || (eye.add >= item.add[0] && eye.add <= item.add[1]))
    && !item.soldOut?.includes(sphere));
  if (band) return { status: band.status, label: band.label, why: band.why, ...(band.time && { time: band.time }) };
  return { status: "ask", label: "Ask first", why: high > 0 && range.noPlus ? range.noPlus : range.outside };
}

/** Both eyes of a checked prescription. The pair is only as available as its harder eye. */
export function pairAvailability(range, lensId, rx, near) {
  const eyes = Object.fromEntries(EYES.map((side) => [side, eyeAvailability(range, lensId, { ...rx.eyes[side], add: near ? rx.add : null })]));
  const { right, left } = eyes;
  // The same status can still mean a longer wait for one eye.
  const pair = right.status === left.status && left.time ? left : worse(right, left);
  const unlisted = pair.status !== "no" && pair.status !== "ask" && range.unlisted
    && [EYES.some((side) => rx.eyes[side].cylinder) && "cylinder", near && "reading addition"].filter(Boolean);
  return { ...pair, same: right.label === left.label, eyes, confirm: unlisted?.length ? `Its list gives no ${unlisted.join(" or ")} limits, so it confirms yours.` : "" };
}

/** The powers a seller publishes for a lens, in words. */
export function rangeWords(range, lensId) {
  return (range.lenses[lensId] || []).map(({ label, heading, from, to, cylinder }, index, bands) => {
    // A longer band that ends where the first does starts one step past it.
    const first = bands[0];
    const end = index && to === first.to ? first.from - 0.25 : to;
    return `${heading || label}: ${showPower(end)} to ${showPower(from)}${cylinder ? `, cylinder up to ${cylinder.toFixed(2)}` : ""}`;
  });
}

export const madeLenses = (range) => LENS_IDS.filter((id) => range.lenses[id]);
