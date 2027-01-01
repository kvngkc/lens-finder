// A made-up seller, so Lens Finder has two sellers to compare. Nothing here is real.
import { RANGE } from "./range.js";

export const SHOP = {
  name: "Sample Lens Lab",
  demo: "Made-up seller for this demo. It does not exist and cannot take an order.",
  page: "{{LAB}}/",
  range: RANGE,
  time: "7 to 10 business days",
  ownFrame: "You cannot keep your own frame. This made-up lab only sells lenses already fitted in its own frames.",
  priceNote: "Made-up sample prices in dollars.",
  prices: {
    clear: 18,
    anti_glare: 21,
    photochromic: 27,
    blue_cut: 34,
    photochromic_blue_cut: 36,
    progressive: 42,
    progressive_photochromic: 46,
    progressive_photochromic_blue_cut: 52,
  },
  facts: {
    what_we_do: "A made-up lens lab that answers questions for the Lens Finder demo.",
    eye_tests: "None.",
    time: "7 to 10 business days",
    strong_powers: "In stock from -6.00 to +4.00. Made to order up to 8.00, in 14 to 20 business days. Stronger: ask first.",
    not_made: "Bifocal lenses.",
    contact: "None. This seller is not real.",
  },
  greeting: "I answer for a made-up lens lab. Ask me what it makes, its sample prices, or how long it takes.",
};
