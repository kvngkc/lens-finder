// The two reads a seller offers. The page uses them for its own assistant, and the action
// bridge shares the same two with any other agent site: they return only what the public
// page already shows, and they change nothing.
import { LENS_IDS } from "./core/lenses.js";
import { checkOrder, shopFacts } from "./order-check.js";
import { SHOP } from "./shop.js";

export function sellerActions(sharing = {}) {
  return [
    {
      name: "get_shop",
      description: "Read this seller's facts: what it does, where it is, hours, how long lenses take, own frames, contact, and every lens it makes with the powers it lists and its made-up sample price. Changes nothing. Call it for questions about the shop or the list of lenses.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => shopFacts(SHOP),
      ...sharing,
    },
    {
      name: "check_order",
      description: "Check one lens type against this seller's own rules. Returns can_make (yes, no or ask first), availability and why, the made-up sample price, the time, and whether the customer keeps their own frame. Changes nothing and orders nothing. Call it whenever someone asks if this seller can make a lens, its price or its time.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["lens", "strongest_power"],
        properties: {
          lens: { type: "string", enum: LENS_IDS, description: "The lens type asked about." },
          strongest_power: { type: "number", minimum: -30, maximum: 30, description: "The strongest power in the request, with its sign, such as -2.75." },
          reading_add: { type: "number", minimum: 0, maximum: 4, description: "The reading addition in the request, such as 2.00. Leave out if none is given." },
        },
      },
      execute: (args) => checkOrder(SHOP, args),
      ...sharing,
    },
  ];
}
