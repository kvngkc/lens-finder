import { sellerActions } from "./seller-actions.js";

export function registerActions(actions) {
  for (const action of sellerActions()) actions.register(action);
}
