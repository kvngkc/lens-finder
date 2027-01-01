// What other agent sites may use here: the two public reads, open to every site.
import { sellerActions } from "../seller-actions.js";

export function registerActions(actions) {
  for (const action of sellerActions({ availability: "bridge", callerOrigins: ["*"] })) actions.register(action);
}
