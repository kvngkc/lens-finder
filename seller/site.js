// The seller page: the price table, the "can you make it" form, and the assistant.
import { mountAssistant } from "./core/assistant.js";
import { startPages } from "./core/pages.js";
import { LENSES, LENS_IDS } from "./core/lenses.js";
import { checkPrescription } from "./core/prescription.js";
import { checkOrder, shopFacts } from "./order-check.js";
import { SHOP } from "./shop.js";

startPages();
const $ = (selector) => document.querySelector(selector);

function row(cells) {
  const line = document.createElement("tr");
  cells.forEach((text, index) => {
    const cell = document.createElement(index ? "td" : "th");
    if (!index) cell.scope = "row";
    cell.textContent = text;
    line.append(cell);
  });
  return line;
}

for (const lens of shopFacts(SHOP).lenses) {
  const line = row([lens.name, lens.about, SHOP.prices[lens.id] === null ? "Ask us" : `$${SHOP.prices[lens.id]}`]);
  const powers = document.createElement("p");
  powers.className = "powers";
  powers.textContent = lens.powers;
  line.children[1].append(powers);
  $("#prices").append(line);
}
for (const id of LENS_IDS) {
  const option = document.createElement("option");
  option.value = id;
  option.textContent = LENSES[id].name;
  $("#order-lens").append(option);
}

$("#order-form").addEventListener("submit", (event) => {
  event.preventDefault();
  // The same checks as Lens Finder, so a missing sign or a mistyped number is caught here too.
  const typed = { sphere: $("#order-power").value, add: $("#order-add").value };
  const read = checkPrescription({ right: typed, left: typed });
  const out = $("#order-answer");
  if (!read.ready) {
    out.textContent = read.errors[0]?.text || "Type the strongest power on your prescription, such as -2.75.";
    return;
  }
  const answer = checkOrder(SHOP, { lens: $("#order-lens").value, strongest_power: read.strongest, reading_add: read.add ?? undefined });
  const verdict = { yes: "Yes, we can make it.", no: "No, we cannot make it.", "ask first": "Ask us first." }[answer.can_make];
  out.textContent = answer.can_make === "yes"
    ? `${verdict} ${answer.availability}. ${answer.sample_price}. ${answer.time}. ${answer.own_frame}`
    : `${verdict} ${answer.why}`;
});

await mountAssistant({ greeting: SHOP.greeting });
