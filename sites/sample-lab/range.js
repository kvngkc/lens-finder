// A made-up stock table. It shows what Lens Finder does with a seller that shares its stock.
const stock = (soldOut = []) => ({ status: "yes", label: "In stock", from: -6, to: 4, cylinder: 2, add: [1, 3], soldOut, why: "The made-up lab has this power on its shelf." });
const order = { status: "yes", label: "Made to order", from: -8, to: 8, cylinder: 4, add: [0.75, 3.5], time: "14 to 20 business days", why: "Not on the made-up lab's shelf, so it makes it." };

export const RANGE = {
  outside: "Outside what the made-up lab makes.",
  lenses: {
    clear: [stock(), order],
    anti_glare: [stock([-3.25]), order],
    photochromic: [stock([-4.5, 1.75]), order],
    blue_cut: [stock([-1.25]), order],
    photochromic_blue_cut: [stock([-2.75]), order],
    progressive: [stock(), order],
    progressive_photochromic: [stock([-3.5]), order],
    progressive_photochromic_blue_cut: [order],
  },
};
