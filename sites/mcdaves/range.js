// The powers McDaves lists, from its trade lens price list of 24 December 2026. It is a range,
// not a live stock count: the shop confirms stock before payment. The list gives minus powers
// only, and no cylinder or reading addition limits, so nothing here pretends to know them.
const usual = { status: "yes", label: "In its usual range", heading: "Usual range", from: -6, to: 0, why: "McDaves lists this power. It confirms stock before you pay." };
const strong = (from) => ({ status: "listed", label: "Listed, price on request", heading: "Price on request", from, to: 0, why: `McDaves lists this lens up to ${from.toFixed(2)}. Past -6.00 it checks stock and price first.` });

export const RANGE = {
  outside: "This power is not on McDaves' list. Ask before you count on it.",
  noPlus: "McDaves' list gives minus powers only. Ask about plus powers.",
  unlisted: true,
  lenses: {
    clear: [usual, strong(-20)],
    anti_glare: [usual, strong(-16)],
    photochromic: [usual, strong(-20)],
    blue_cut: [usual, strong(-20)],
    photochromic_blue_cut: [usual],
    bifocal: [usual],
    progressive: [usual],
    bifocal_photochromic: [usual],
    progressive_photochromic: [usual],
    progressive_photochromic_blue_cut: [usual],
  },
};
