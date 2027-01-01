import { finder } from "./js/app.js";
import { pageActions } from "./js/actions.js";

export function registerActions(actions) {
  for (const action of pageActions(finder)) actions.register(action);
}
