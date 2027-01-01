// The page's pictures: the letter chart seen through two trial lenses, and one drawing per
// lens type. They only illustrate: no number is measured from them.
const SVG = "http://www.w3.org/2000/svg";

export function svg(tag, attributes = {}, ...children) {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  element.append(...children);
  return element;
}

// Each half of an optician's red and green test panel carries the same letters, one half per eye.
const LENS = { right: 166, left: 474 };
const ROWS = [["E", 84, 104], ["FP", 210, 66], ["TOZ", 274, 58], ["LPED", 330, 46], ["PECFD", 412, 38], ["EDFCZP", 468, 30]];
function panel() {
  return [svg("rect", { width: 320, height: 500, class: "panel-red" }), svg("rect", { x: 320, width: 320, height: 500, class: "panel-green" })];
}
function letters() {
  const group = svg("g");
  for (const middle of Object.values(LENS)) {
    for (const [row, y, size] of ROWS) {
      [...row].forEach((letter, index) => {
        const text = svg("text", { x: middle + (index - (row.length - 1) / 2) * size * 1.15, y, "font-size": size, "text-anchor": "middle" });
        text.textContent = letter;
        group.append(text);
      });
    }
  }
  return group;
}

const Y = 250;
const R = 122;

export class LetterChart {
  constructor(root) {
    this.blur = svg("feGaussianBlur", { stdDeviation: 5 });
    this.softBlur = svg("feGaussianBlur", { stdDeviation: 5 });
    const defs = svg("defs", {}, svg("filter", { id: "blur-out", x: "-5%", y: "-5%", width: "110%", height: "110%" }, this.blur), svg("filter", { id: "blur-in" }, this.softBlur));
    const outside = letters();
    outside.setAttribute("filter", "url(#blur-out)");
    root.append(defs, ...panel(), outside);
    this.lenses = {};
    for (const [side, x] of Object.entries(LENS)) {
      defs.append(svg("clipPath", { id: `clip-${side}` }, svg("circle", { cx: x, cy: Y, r: R })));
      const inside = letters();
      const marks = svg("g");
      for (let degrees = 0; degrees <= 180; degrees += 15) {
        const angle = (degrees * Math.PI) / 180;
        const [dx, dy] = [Math.cos(angle), -Math.sin(angle)];
        const end = degrees % 45 === 0 ? 20 : 15;
        marks.append(svg("line", { x1: x + (R + 9) * dx, y1: Y + (R + 9) * dy, x2: x + (R + end) * dx, y2: Y + (R + end) * dy, class: "scale" }));
      }
      const axis = svg("g");
      const power = svg("text", { x, y: Y + R + 46, "text-anchor": "middle", class: "power" });
      root.append(
        svg("g", { "clip-path": `url(#clip-${side})` }, ...panel(), inside),
        svg("circle", { cx: x, cy: Y, r: R + 12, class: "rim-wide" }), marks,
        svg("circle", { cx: x, cy: Y, r: R + 1, class: "rim" }), axis,
        svg("rect", { x: x - 52, y: Y + R + 24, width: 104, height: 32, rx: 4, class: "power-plate" }), power,
      );
      this.lenses[side] = { x, letters: inside, axis, power };
    }
    root.append(svg("path", { d: `M${LENS.right + R + 10} ${Y - 20} Q320 ${Y - 40} ${LENS.left - R - 10} ${Y - 20}`, class: "bridge" }));
  }

  /** In focus only when the numbers pass every check. Stronger power, more blur outside. */
  draw(rx) {
    const strongest = Math.abs(rx.strongest ?? 0);
    this.blur.setAttribute("stdDeviation", rx.ready ? Math.min(13, strongest * 2.6) : 7);
    for (const [side, lens] of Object.entries(this.lenses)) {
      const eye = rx.eyes[side];
      const sphere = eye.sphere ?? 0;
      if (rx.ready) lens.letters.removeAttribute("filter");
      else lens.letters.setAttribute("filter", "url(#blur-in)");
      // Minus lenses make things look smaller, plus lenses larger.
      const size = 1 + Math.max(-0.2, Math.min(0.25, sphere * 0.025));
      lens.letters.setAttribute("transform", `translate(${lens.x} ${Y}) scale(${size}) translate(${-lens.x} ${-Y})`);
      lens.axis.replaceChildren();
      if (eye.cylinder && eye.axis) {
        const angle = (eye.axis * Math.PI) / 180;
        for (const way of [1, -1]) {
          const [dx, dy] = [way * Math.cos(angle), -way * Math.sin(angle)];
          lens.axis.append(svg("line", { x1: lens.x + (R - 16) * dx, y1: Y + (R - 16) * dy, x2: lens.x + (R + 20) * dx, y2: Y + (R + 20) * dy, class: "axis" }));
        }
      }
      lens.power.textContent = eye.sphere === null || eye.sphere === undefined ? "?" : `${sphere > 0 ? "+" : sphere < 0 ? "\u2212" : ""}${Math.abs(sphere).toFixed(2)}`;
    }
  }
}

let drawn = 0;
/** One lens type: where far and reading sit, the sun side, the coating. */
export function lensPicture(id) {
  const n = drawn++;
  const has = (word) => id.includes(word);
  const shape = "M30 24 Q110 4 190 24 Q214 62 190 112 Q160 148 110 148 Q60 148 30 112 Q6 62 30 24 Z";
  const clip = svg("clipPath", { id: `lens-${n}` }, svg("path", { d: shape }));
  const inside = svg("g", { "clip-path": `url(#lens-${n})` }, svg("rect", { width: 220, height: 156, class: "glass" }));
  const words = [];
  const word = (x, y, text, dark) => {
    const label = svg("text", { x, y, "text-anchor": "middle", class: dark ? "on-dark" : "" });
    label.textContent = text;
    words.push(label);
  };
  if (has("blue_cut")) inside.append(svg("rect", { width: 220, height: 156, class: "warm" }));
  if (has("photochromic")) {
    inside.append(svg("path", { d: "M110 0 H220 V156 H110 Z", class: "sun" }));
    word(62, 62, "Indoors");
    word(158, 62, "In sun", true);
  }
  if (has("progressive")) {
    const fade = svg("linearGradient", { id: `fade-${n}`, x1: 0, y1: 0, x2: 0, y2: 1 }, svg("stop", { offset: 0.1, class: "fade-far" }), svg("stop", { offset: 0.6, class: "fade-near" }));
    inside.append(fade, svg("path", { d: "M78 156 Q100 100 72 70 H148 Q120 100 142 156 Z", fill: `url(#fade-${n})` }));
  }
  if (has("bifocal")) inside.append(svg("path", { d: "M70 98 H150 A40 40 0 0 1 70 98 Z", class: "window" }));
  if (has("anti_glare")) inside.append(svg("path", { d: "M50 156 L110 0 H128 L68 156 Z M86 156 L146 0 H152 L92 156 Z", class: "glare" }));
  if (has("bifocal") || has("progressive")) {
    if (!has("photochromic")) word(110, 52, "Far");
    word(110, has("bifocal") ? 120 : 132, "Reading");
  }
  return svg("svg", { viewBox: "0 0 220 156", class: "lens-picture", "aria-hidden": "true" }, clip, inside, svg("path", { d: shape, class: "edge" }), ...words);
}
