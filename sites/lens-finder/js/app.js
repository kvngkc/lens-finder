// The Lens Finder page. finder holds the visit; this file only draws it and passes on input.
import { EYES, EYE_NAMES } from "../core/prescription.js";
import { NEEDS } from "../core/match-lenses.js";
import { startPages } from "../core/pages.js";
import { LetterChart, lensPicture } from "./drawings.js";
import { FIELDS, Finder } from "./finder.js";

export const finder = new Finder();

const $ = (selector) => document.querySelector(selector);

function make(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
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

const LABELS = { sphere: "Sphere", cylinder: "Cylinder", axis: "Axis", add: "Add" };

// One column per number. Both eyes share the explanation when it is the same.
function drawMeaning(rx) {
  $("#meaning").replaceChildren(...(rx.started ? FIELDS : []).flatMap((field) => {
    const lines = EYES.flatMap((side) => rx.explanation[side].filter((line) => line.field === field).map((line) => ({ ...line, side })));
    if (!lines.length) return [];
    const block = make("div");
    block.append(make("h2", "", LABELS[field]));
    const same = lines.every((line) => line.text === lines[0].text);
    if (same) block.append(make("p", "values", lines.map((line) => `${EYE_NAMES[line.side]} ${line.value}`).join("\n")), make("p", "", lines[0].text));
    else for (const line of lines) block.append(make("p", "values", `${EYE_NAMES[line.side]} ${line.value}`), make("p", "", line.text));
    return [block];
  }));
}

function drawCaption(rx) {
  $("#chart-caption").textContent = !rx.started
    ? "Blurred until your numbers are in. A drawing, not an eye test."
    : rx.ready ? "In focus through your lenses. A drawing, not an eye test." : "Still blurred: a number needs fixing. A drawing, not an eye test.";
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

function askFor(lensId) {
  finder.draftRequest(lensId, "page");
  location.hash = "#sellers";
}

// The bar that stays in view: a request for the best lens, or the way to what is missing.
function drawLensBar(rx, match) {
  const best = match.ok ? match.lenses[0] : null;
  $("#lens-bar").hidden = rx.ready && !best;
  $("#lens-best").textContent = best ? `Best fit: ${best.name}` : "";
  $("#lens-action").textContent = best ? "Write a request" : rx.started ? "Fix your numbers" : "Type your numbers first";
  $("#lens-action").onclick = () => (best ? askFor(best.id) : (location.hash = "#prescription"));
}

// One line per seller: a mark, what it lists for these powers, and each eye if they differ.
function sellerLines(sellers) {
  const list = make("ul", "supply");
  for (const item of sellers) {
    const line = make("li", item.status);
    line.append(make("strong", "", `${item.short}: ${item.label.toLowerCase()}`));
    const eyes = item.same ? "" : `${EYES.map((side) => `${EYE_NAMES[side]}: ${item.eyes[side].label.toLowerCase()}`).join(". ")}. `;
    line.append(make("span", "", `${eyes}${item.why}${item.confirm ? ` ${item.confirm}` : ""}`));
    list.append(line);
  }
  return list;
}

// On the Prescription page, by the button: can these powers be had at all?
function drawSupply() {
  const supply = finder.supply();
  const words = supply.map(({ short, yes, listed, of }) => `${short} ${yes ? `${yes} of ${of}` : listed ? `${listed} of ${of}, price on request` : "ask first"}`);
  $("#supply").hidden = !supply.length;
  $("#supply").className = supply.every(({ yes }) => yes) ? "ready" : "notice";
  $("#supply").textContent = `Lens types listed in your powers: ${words.join(", ")}.`;
}

function drawLenses(rx) {
  const match = finder.matches();
  drawLensBar(rx, match);
  if (!match.ok) {
    $("#lens-list").replaceChildren(make("p", "quiet", match.reason));
    return;
  }
  const cards = match.lenses.map((lens, index) => {
    const card = make("article", index ? "lens" : "lens best");
    const words = make("div", "lens-words");
    words.append(make("h3", "", lens.name), make("p", "lens-about", lens.about), sellerLines(lens.sellers));
    const why = make("ul", "why");
    lens.why.forEach((reason) => why.append(make("li", "", reason)));
    words.append(why);
    if (lens.watch.length) {
      const watch = make("ul", "watch");
      lens.watch.forEach((reason) => watch.append(make("li", "", reason)));
      words.append(make("p", "watch-title", "Know before you choose"), watch);
    }
    if (index) {
      const button = make("button", "plain", "Write a request for this");
      button.type = "button";
      button.addEventListener("click", () => askFor(lens.id));
      words.append(button);
    }
    card.append(lensPicture(lens.id), words);
    return card;
  });
  const notes = match.notes.map((note) => make("p", "note", note));
  $("#lens-list").replaceChildren(...cards, ...notes, make("p", "notice", match.notice));
}

function drawRequest() {
  const { draft } = finder;
  $("#request").hidden = !draft;
  $("#request-send").hidden = !draft;
  $("#request-choose").hidden = Boolean(draft);
  $("#request-empty").hidden = Boolean(draft);
  $("#draft-ready").hidden = !draft;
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
  chart.draw(rx);
  drawCaption(rx);
  drawMeaning(rx);
  drawChecks(rx);
  drawSupply();
  drawLenses(rx);
  drawRequest();
  drawShared(rx);
}

const SAMPLE = {
  right: { sphere: "-2.25", cylinder: "-0.50", axis: "90", add: "+2.00" },
  left: { sphere: "-2.00", cylinder: "-0.75", axis: "85", add: "+2.00" },
  pd: "63",
  written: "2026-08",
};

const chart = typeof window === "undefined" ? null : new LetterChart($("#chart"));

if (typeof window !== "undefined") {
  startPages();
  finder.onChange(draw);
  $("#rx-form").addEventListener("input", () => finder.setPrescription(readForm(), "form"));
  $("#rx-form").addEventListener("submit", (event) => event.preventDefault());
  $("#needs").addEventListener("change", () => finder.setNeeds([...document.querySelectorAll("#needs input:checked")].map((box) => box.value), "form"));
  $("#sample").addEventListener("click", () => {
    finder.setPrescription(SAMPLE, "page");
    finder.setNeeds(["far", "reading", "sun"], "page");
  });
  $("#clear").addEventListener("click", () => finder.clear("page"));
  // A browser may put old values back after a reload, so start from what the form shows.
  finder.setPrescription(readForm(), "form");
}
