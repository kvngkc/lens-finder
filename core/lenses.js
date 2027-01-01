// The lens types the three sites talk about, by one shared name each. No brands.
export const LENSES = {
  clear: { name: "Clear", near: false, about: "A plain lens with your power and nothing added." },
  anti_glare: { name: "Anti-glare", near: false, about: "A coating that cuts reflections on the lens from lamps, screens and headlights." },
  photochromic: { name: "Photochromic", near: false, about: "Clear indoors, turns dark in sunlight." },
  blue_cut: { name: "Blue cut", near: false, about: "Filters part of the blue light." },
  photochromic_blue_cut: { name: "Photochromic blue cut", near: false, about: "Turns dark in sunlight and filters part of the blue light." },
  bifocal: { name: "Bifocal", near: true, about: "Far on top, reading in a small window below, with a line you can see." },
  progressive: { name: "Progressive", near: true, about: "Far on top, changing smoothly to reading below, with no line." },
  bifocal_photochromic: { name: "Bifocal photochromic", near: true, about: "Far and reading with a line you can see. Turns dark in sunlight." },
  progressive_photochromic: { name: "Progressive photochromic", near: true, about: "Far and reading with no line. Turns dark in sunlight." },
  progressive_photochromic_blue_cut: { name: "Progressive photochromic blue cut", near: true, about: "Far and reading with no line. Turns dark in sunlight and filters part of the blue light." },
};
export const LENS_IDS = Object.keys(LENSES);
