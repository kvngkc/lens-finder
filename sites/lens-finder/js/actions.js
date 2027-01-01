// The actions Lens Finder's agents can use. page is the Finder the visitor sees.
import { LENS_IDS } from "../core/lenses.js";
import { NEED_IDS } from "../core/match-lenses.js";
import { checkNumbers, FIELDS } from "./finder.js";

const text = (description, maxLength = 12) => ({ type: "string", maxLength, description });
const none = { type: "object", properties: {}, additionalProperties: false };

function numberFields() {
  const words = { sphere: "Sphere with its sign, such as -2.25", cylinder: "Cylinder with its sign", axis: "Axis, 1 to 180", add: "Reading addition, such as +2.00" };
  const fields = {};
  for (const side of ["right", "left"]) for (const field of FIELDS) fields[`${side}_${field}`] = text(`${side === "right" ? "Right" : "Left"} eye. ${words[field]}.`);
  fields.pd = text("Eye distance (PD) in mm.");
  return fields;
}

const needsList = { type: "array", maxItems: NEED_IDS.length, items: { type: "string", enum: NEED_IDS }, description: "far, reading, screens (long hours on a screen), night (driving at night), sun (in and out of the sun), blue (was told to get blue cut)." };
const lens = { type: "string", enum: LENS_IDS, description: "A lens id, normally one from lenses in website_get_prescription." };

export function checkNumbersAction(sharing = {}) {
  return {
    name: "check_numbers",
    description: "Check and explain prescription numbers that are not on the page, and match lenses to needs, with fixed rules. Changes nothing and saves nothing. Call it for \"what does this number mean\" or \"what if\" questions. For the visitor's own form, use website_get_prescription.",
    effect: "read",
    inputSchema: { type: "object", additionalProperties: false, properties: { ...numberFields(), needs: needsList } },
    execute: (args) => checkNumbers(args),
    ...sharing,
  };
}

export function pageActions(finder) {
  return [
    {
      name: "get_prescription",
      description: "Read the form on the page: the numbers as typed, what to fix, what to ask about, what each number means, the needs, the lenses that fit with reasons, and the sellers with links. Call it before answering about the visitor's prescription or lenses, and again in each turn that needs it: the visitor can change the form.",
      effect: "read",
      inputSchema: none,
      execute: () => finder.getState(),
    },
    {
      name: "fill_prescription",
      description: "Type numbers into the form on the page. Call it only when the visitor asks or gives you their numbers. Use exactly what they gave: never add a sign, an axis or a number they did not give. Leave out what they did not mention. Returns the checked form.",
      effect: "write",
      inputSchema: { type: "object", additionalProperties: false, properties: { ...numberFields(), written: text("Month the prescription was written, as YYYY-MM.", 7) } },
      execute: (args) => {
        const change = { right: {}, left: {} };
        for (const [key, value] of Object.entries(args)) {
          const [side, field] = key.split("_");
          if (field) change[side][field] = value;
          else change[key] = value;
        }
        finder.setPrescription(change, "assistant");
        return finder.getState();
      },
    },
    {
      name: "set_needs",
      description: "Set what the glasses are for, replacing the choices on the page. Call it only when the visitor asks or tells you what they need. Returns the lenses that fit.",
      effect: "write",
      inputSchema: { type: "object", additionalProperties: false, required: ["needs"], properties: { needs: needsList } },
      execute: ({ needs }) => {
        finder.setNeeds(needs, "assistant");
        return finder.getState();
      },
    },
    {
      name: "draft_request",
      description: "Write the WhatsApp message to McDaves Opticals for one lens and show it on the page. It sends nothing: the visitor reads it and sends it. Call it only when the visitor asks for it or picks a lens to order. Needs a complete prescription.",
      effect: "write",
      inputSchema: { type: "object", additionalProperties: false, required: ["lens"], properties: { lens } },
      execute: (args) => finder.draftRequest(args.lens, "assistant"),
    },
    {
      name: "get_seller_question",
      description: "Get the exact question to send to the sellers for one lens, and the sellers' page links. It holds only the lens type, the strongest power and the reading addition, never the full prescription. Changes nothing.",
      effect: "read",
      inputSchema: { type: "object", additionalProperties: false, required: ["lens"], properties: { lens } },
      execute: (args) => finder.sellerQuestion(args.lens),
    },
    checkNumbersAction(),
  ];
}
