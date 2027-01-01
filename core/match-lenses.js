// Matches lens types to what the visitor needs. Fixed rules, no AI, so the same answers
// always give the same lenses. See README.md, "How lenses are matched".
import { LENSES } from "./lenses.js";

export const NEEDS = {
  far: "See far away",
  reading: "Read and do close work",
  screens: "Long hours on a screen",
  night: "Drive at night",
  sun: "Move in and out of the sun",
  blue: "I was told to get blue cut",
};
export const NEED_IDS = Object.keys(NEEDS);

export const NOTICE = "Lens Finder can make mistakes. Check this with your optician before you order.";

/**
 * prescription: the result of checkPrescription(). needs: a list of NEED_IDS.
 * Returns {ok, lenses: [{id, name, about, why, watch}], notes, notice}, best fit first,
 * or {ok: false, reason}.
 */
export function matchLenses(prescription, needs) {
  if (!prescription?.ready) {
    return { ok: false, reason: prescription?.errors?.[0]?.text || "Type the numbers from your prescription first." };
  }
  const wants = new Set(needs);
  if (!wants.size) return { ok: false, reason: "Choose at least one thing you need the glasses for." };
  const notes = [];
  const hasAdd = prescription.add !== null;
  const two = hasAdd && wants.has("reading") && NEED_IDS.some((need) => need !== "reading" && need !== "blue" && wants.has(need));
  if (wants.has("reading") && !hasAdd) {
    notes.push("Your prescription has no reading addition (Add), so one power does everything. If reading is hard with your glasses on, ask your optician.");
  }
  if (wants.has("reading") && hasAdd && !two) {
    notes.push("For reading only, a single reading power is enough. Your optician works it out from your sphere and addition. You would take these glasses off to see far away.");
  }
  if (hasAdd && !wants.has("reading")) {
    notes.push("Your prescription has a reading addition, but you did not ask for reading. These lenses would not help you read.");
  }
  if (wants.has("blue")) {
    notes.push("Blue cut filters some blue light. Research has not shown that it prevents tired eyes or eye damage, so choose it only if you want it.");
  }

  const choices = two ? bothDistances(wants) : onePower(wants);
  const lenses = choices.map(([id, ...reasons]) => ({
    id,
    name: LENSES[id].name,
    about: LENSES[id].about,
    why: reasons,
    watch: watchOut(id, wants),
  }));
  return { ok: true, lenses, notes, notice: NOTICE };
}

const SUN = "You move in and out of the sun, and this turns dark by itself.";
const NO_LINE = "You need far and reading in one pair, with no line across the lens.";
const LINE = "Also far and reading in one pair, with a wider reading area. It has a line you can see.";

function bothDistances(wants) {
  const sun = wants.has("sun");
  const blue = wants.has("blue");
  if (sun && blue) {
    return [
      ["progressive_photochromic_blue_cut", NO_LINE, SUN, "You were told to get blue cut, and it is included."],
      ["progressive_photochromic", "The same without blue cut."],
      ["bifocal_photochromic", LINE],
    ];
  }
  if (sun) return [["progressive_photochromic", NO_LINE, SUN], ["bifocal_photochromic", LINE, SUN]];
  if (blue) {
    return [
      ["progressive_photochromic_blue_cut", NO_LINE, "You were told to get blue cut, and it is included. It also turns dark in the sun."],
      ["progressive", "The same without blue cut and without turning dark."],
      ["bifocal", LINE],
    ];
  }
  return [["progressive", NO_LINE], ["bifocal", LINE]];
}

function onePower(wants) {
  const glare = wants.has("night") || wants.has("screens");
  const cutsReflections = wants.has("night") && wants.has("screens")
    ? "It cuts reflections from headlights and screens."
    : wants.has("night") ? "It cuts reflections from headlights and street lamps." : "It cuts reflections from screens and lamps.";
  const clear = ["clear", "The simplest choice. It has your power and nothing added."];
  if (wants.has("sun") && wants.has("blue")) {
    return [["photochromic_blue_cut", SUN, "You were told to get blue cut, and it is included."], ["photochromic", "The same without blue cut."]];
  }
  if (wants.has("sun")) {
    return [["photochromic", SUN], glare ? ["anti_glare", `${cutsReflections} You would need separate sunglasses.`] : clear];
  }
  if (wants.has("blue")) {
    return [["blue_cut", "You were told to get blue cut."], glare ? ["anti_glare", cutsReflections] : clear];
  }
  if (glare) return [["anti_glare", cutsReflections], clear];
  return [clear, ["anti_glare", "Worth it if reflections on your lenses bother you."]];
}

function watchOut(id, wants) {
  const watch = [];
  if (id.includes("photochromic") && wants.has("night")) watch.push("It does not cut headlight glare. Ask the seller if anti-glare can be added.");
  if (id.includes("photochromic")) watch.push("It darkens less inside a car, because the windscreen blocks much of the light that turns it dark.");
  if (id.startsWith("progressive")) watch.push("It can take some days to get used to, and the sides look slightly soft.");
  if (id.startsWith("bifocal")) watch.push("There is no middle area, so a computer screen may fall between the two powers.");
  if (LENSES[id].near && wants.has("screens") && id.startsWith("progressive")) watch.push("Tell the seller you use a screen for long hours, so it is fitted for that.");
  return watch;
}
