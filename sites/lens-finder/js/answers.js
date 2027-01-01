// Picks each seller's own answer out of the runtime's trace, with the lens it was about, so
// the WhatsApp message quotes the seller and not the assistant's summary. Pure, like live-state.js.
import { LENSES } from "../core/lenses.js";

const lensIn = (question) => Object.keys(LENSES).find((id) => question.startsWith(`${LENSES[id].name} lenses,`));

export class SellerAnswers {
  constructor(partners) {
    Object.assign(this, { partners, asked: new Map(), lens: null, found: [] });
  }

  /** Takes one event. After a run: lens is what the visitor may want to order, found is [{seller, lens, words}]. */
  add(event) {
    if (event.kind === "run" && event.phase === "start") Object.assign(this, { lens: null, found: [] });
    if (event.kind === "tool" && event.phase === "start" && /^website_(get_seller_question|draft_request)$/.test(event.tool)) this.lens = event.args?.lens || this.lens;
    if (event.kind === "remote_call" && event.phase === "start") {
      // A model may reword the question. Then it is about the lens it just looked up.
      const lens = lensIn(event.requestPayload?.user_message?.text || "") || this.lens;
      if (lens) this.asked.set(event.id, lens);
    }
    const seller = this.partners[event.origin];
    if (event.kind === "agent_result" && seller && event.text && this.asked.has(event.parent)) {
      this.found.push({ seller, lens: this.asked.get(event.parent), words: event.text });
    }
  }
}
