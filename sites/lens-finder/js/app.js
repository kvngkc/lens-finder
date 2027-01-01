// The Lens Finder page. finder holds the visit; this file only draws it and passes on input.
import { EYES, EYE_NAMES } from "../core/prescription.js";
import { NEEDS } from "../core/match-lenses.js";
import { FIELDS, Finder } from "./finder.js";

export const finder = new Finder();

const $ = (selector) => document.querySelector(selector);
const SVG = "http://www.w3.org/2000/svg";

function make(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function svg(tag, attributes) {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  return element;
}

// Phone number pads have no minus key, so powers have their own sign menu.
const SIGNED = new Set(["sphere", "cylinder"]);
const control = (side, field) => $(`#${side}-${field}`);
const sign = (side, field) => $(`#${side}-${field}-sign`);

function typedValue(side, field) {
  const value = control(side, field).value.trim();
  if (!SIGNED.has(field) || !value || /^[+\-\u2212]/.test(value)) return value;
  return sign(side, field).value + value;
}

function readForm() {
  const change = { pd: $("#pd").value, written: $("#written").value };
  for (const side of EYES) {
    change[side] = {};
    for (const field of FIELDS) change[side][field] = typedValue(side, field);
  }
  return change;
}

function writeForm() {
  for (const side of EYES) {
    for (const field of FIELDS) {
      let value = finder.input[side][field];
      if (SIGNED.has(field)) {
        const match = /^([+\-\u2212])(.*)$/.exec(value);
        sign(side, field).value = match ? (match[1] === "+" ? "+" : "-") : "";
        if (match) value = match[2];
      }
      control(side, field).value = value;
    }
  }
  $("#pd").value = finder.input.pd;
  $("#written").value = finder.input.written;
  for (const box of document.querySelectorAll("#needs input")) box.checked = finder.needs.includes(box.value);
}

// A trial lens, as an optician holds it up: red rim for minus, green for plus, the axis as a
// line on the 0 to 180 scale, and the lens seen from the side, thin or thick in the middle.
function drawLens(side, eye) {
  const sphere = eye.sphere ?? 0;
  const drawing = $(`#${side}-lens`);
  const kind = sphere < 0 ? "minus" : sphere > 0 ? "plus" : "plain";
  const parts = [svg("circle", { cx: 80, cy: 80, r: 62, class: `lens-rim ${kind}` })];
  for (let degrees = 0; degrees <= 180; degrees += 15) {
    const angle = (degrees * Math.PI) / 180;
    const long = degrees % 45 === 0;
    const [x, y] = [Math.cos(angle), -Math.sin(angle)];
    parts.push(svg("line", { x1: 80 + 54 * x, y1: 80 + 54 * y, x2: 80 + (long ? 44 : 49) * x, y2: 80 + (long ? 44 : 49) * y, class: "lens-tick" }));
  }
  if (eye.cylinder && eye.axis) {
    const angle = (eye.axis * Math.PI) / 180;
    const [x, y] = [52 * Math.cos(angle), -52 * Math.sin(angle)];
    parts.push(svg("line", { x1: 80 - x, y1: 80 - y, x2: 80 + x, y2: 80 + y, class: "lens-axis" }));
  }
  if (eye.add !== null && eye.add !== undefined) parts.push(svg("path", { d: "M58 100 A22 22 0 0 0 102 100 Z", class: "lens-add" }));
  const curve = Math.max(-11, Math.min(11, sphere * 1.8));
  const edge = curve < 0 ? 5 - curve : 4;
  const middle = curve < 0 ? 4 : 4 + curve;
  parts.push(svg("path", {
    d: `M${180 - edge} 22 Q${180 - 2 * middle + edge} 80 ${180 - edge} 138 L${180 + edge} 138 Q${180 + 2 * middle - edge} 80 ${180 + edge} 22 Z`,
    class: `lens-side ${kind}`,
  }));
  drawing.replaceChildren(...parts);
}

function drawMeaning(rx) {
  const area = $("#meaning");
  if (!rx.started) {
    area.replaceChildren(make("p", "quiet", "Type your numbers, and each one is explained here."));
    return;
  }
  area.replaceChildren(...EYES.map((side) => {
    const block = make("div");
    const list = make("dl", "meaning-list");
    for (const line of rx.explanation[side]) {
      const label = { sphere: "Sphere", cylinder: "Cylinder", axis: "Axis", add: "Add" }[line.field];
      list.append(make("dt", "", `${label} ${line.value}`), make("dd", "", line.text));
    }
    block.append(make("h3", "", EYE_NAMES[side]), list);
    return block;
  }));
}

function drawChecks(rx) {
  const items = [...rx.errors.map((item) => make("li", "fix", item.text)), ...rx.warnings.map((item) => make("li", "ask", item.text))];
  $("#checks").replaceChildren(...items);
  const title = rx.errors.length ? "Fix before you go on" : rx.warnings.length ? "Ask about these" : "";
  $("#checks-title").textContent = title;
  $("#checks-area").hidden = !title;
  for (const side of EYES) {
    for (const field of FIELDS) {
      control(side, field).setAttribute("aria-invalid", String(rx.errors.some((item) => item.eye === side && item.field === field)));
    }
  }
  for (const field of ["pd", "written"]) $(`#${field}`).setAttribute("aria-invalid", String(rx.errors.some((item) => item.field === field)));
}

function drawLenses() {
  const match = finder.matches();
  if (!match.ok) {
    $("#lenses").replaceChildren(make("p", "quiet", match.reason));
    return;
  }
  const cards = match.lenses.map((lens, index) => {
    const card = make("article", index ? "lens" : "lens best");
    card.append(make("h3", "", lens.name), make("p", "lens-about", lens.about));
    const why = make("ul", "why");
    lens.why.forEach((reason) => why.append(make("li", "", reason)));
    card.append(why);
    if (lens.watch.length) {
      const watch = make("ul", "watch");
      lens.watch.forEach((reason) => watch.append(make("li", "", reason)));
      card.append(make("p", "watch-title", "Know before you choose"), watch);
    }
    const button = make("button", index ? "plain" : "", "Write a request for this lens");
    button.type = "button";
    button.addEventListener("click", () => {
      finder.draftRequest(lens.id, "page");
      $("#request-title").focus();
    });
    card.append(button);
    return card;
  });
  const notes = match.notes.map((note) => make("p", "note", note));
  $("#lenses").replaceChildren(make("p", "best-label", "Best fit first"), ...cards, ...notes, make("p", "notice", match.notice));
}

function drawRequest() {
  const { draft } = finder;
  $("#request").hidden = !draft;
  if (!draft) return;
  $("#request-text").textContent = draft.text;
  $("#request-send").href = draft.link;
}

// The same facts the assistant's read action returns, shown before the visitor chats.
function drawShared(rx) {
  const numbers = EYES.flatMap((side) => FIELDS.filter((field) => finder.input[side][field]).map((field) => `${EYE_NAMES[side].toLowerCase()} ${field} ${finder.input[side][field]}`));
  if (finder.input.pd) numbers.push(`PD ${finder.input.pd}`);
  if (finder.input.written) numbers.push(`written ${finder.input.written}`);
  const needs = finder.needs.map((id) => NEEDS[id].toLowerCase());
  $("#shared").textContent = rx.started || needs.length
    ? `Right now that is: ${[...numbers, ...needs].join(", ")}.`
    : "Right now the form is empty.";
}

function draw(source) {
  const rx = finder.check();
  if (source !== "form") writeForm();
  for (const side of EYES) drawLens(side, rx.eyes[side]);
  drawMeaning(rx);
  drawChecks(rx);
  drawLenses();
  drawRequest();
  drawShared(rx);
}

const SAMPLE = {
  right: { sphere: "-2.25", cylinder: "-0.50", axis: "90", add: "+2.00" },
  left: { sphere: "-2.00", cylinder: "-0.75", axis: "85", add: "+2.00" },
  pd: "63",
  written: "2026-08",
};

if (typeof window !== "undefined") {
  finder.onChange(draw);
  $("#prescription").addEventListener("input", () => finder.setPrescription(readForm(), "form"));
  $("#prescription").addEventListener("submit", (event) => event.preventDefault());
  $("#needs").addEventListener("change", () => finder.setNeeds([...document.querySelectorAll("#needs input:checked")].map((box) => box.value), "form"));
  $("#sample").addEventListener("click", () => {
    finder.setPrescription(SAMPLE, "page");
    finder.setNeeds(["far", "reading", "sun"], "page");
  });
  $("#clear").addEventListener("click", () => finder.clear("page"));
  // A browser may put old values back after a reload, so start from what the form shows.
  finder.setPrescription(readForm(), "form");
}
