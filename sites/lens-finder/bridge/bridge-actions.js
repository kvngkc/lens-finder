// What other agent sites may use here: the number checker, open to every site. It works on
// the numbers in the call and never sees what a visitor typed on the page.
import { checkNumbersAction } from "../js/actions.js";

export function registerActions(actions) {
  actions.register(checkNumbersAction({ availability: "bridge", callerOrigins: ["*"] }));
}
