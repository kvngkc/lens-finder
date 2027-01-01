# State, 1 Jan 2027

- Built and tested on a local machine: unit tests, a full browser run, and the organisers' check on all three sites (scripted model only).
- First run on a real model (Gemini 3.8 Flash, 1 Jan): connected and read the page, then failed. The form was empty, the runtime's form tool told the model to build a form, the form was refused, and the 90-second limit ran out. Fixed: the form tool is off on all three sites, an empty form returns what to do next, the question buttons lead to the form first, and both sellers are asked at once (8 model replies in a row instead of 11).
- Not yet done: a full run with a real AI model after that fix, Victor's phone test and check of the matching table, description, screenshots, video, Devpost entry.
- Facts for McDaves come from kc-command `brain/core/mcdaves.json`. The live McDaves website is never touched from here.

- Backup AI keys (`js/backup-keys.js`): when a provider refuses a call (limit, bad key, outage), the same call goes to the next key the visitor added. It wraps the runtime's one model call, so `vendor/` stays unchanged. Tested with scripted refusals only. Gemini's limit is per Google project and OpenRouter's per account, so a second key from the same place does not help.
