# Lens Finder

Entry for the Cognizant Open Agentic Web Challenge (closes 11 Jan 2027, 5 PM Lagos). It explains a glasses prescription in plain words, matches lens types to what someone needs, and asks sellers' agents on other sites what they can make.

Three linked sites, each with its own agents and its own address:

| Folder | Site | Agents |
| --- | --- | --- |
| `sites/lens-finder` | Lens Finder | `lens_guide` talks to the visitor. `seller_desk` is the only one that may contact other sites. |
| `sites/mcdaves` | McDaves Opticals, a real Lagos shop | `mcdaves_counter` |
| `sites/sample-lab` | Sample Lens Lab, made up | `sample_lab_desk` |

## Run it

Needs Node 22 and nothing to install.

```shell
node build.mjs all local
node serve.mjs        # http://127.0.0.1:8080, http://localhost:8081, http://localhost:8083
npm test              # builds, then runs the unit tests
node tests/browser-run.mjs   # needs Playwright; uses the page and the real agents with a scripted AI
```

`node build.mjs <site> live` builds for the public addresses in `sites.json`.

## Rules the code keeps

- **Code decides, AI talks.** `core/prescription.js` checks the numbers and `core/match-lenses.js` picks lenses, with no AI. The page works with no AI account.
- **Sellers get three facts only:** the lens type, the strongest power and the reading addition, after the visitor says yes. `seller_desk` has no tool that reads the full prescription, so it cannot pass it on.
- **Nothing is saved.** The prescription lives in the tab. It goes to the visitor's own AI provider when the assistant reads the form, and into a WhatsApp message only the visitor can send.
- It never diagnoses, and never says a lens cures or prevents anything. Every result says to check with an optician.
- Prices are made-up samples in dollars. McDaves' follow its real percentages over clear lenses. No real price, no lens brand.
- No key of ours goes in this repo or on the sites.

## Can these powers be had?

Each seller publishes a range table, `sites/<seller>/range.js`. Lens Finder checks both eyes against it in the page (`core/availability.js`), before any agent is asked, so the prescription goes nowhere. A lens no seller lists in those powers is never the best fit. The sellers' own `check_order` uses the same table.

- **McDaves:** real, from its trade price list of 24 December 2026. Usual range 0.00 to -6.00, single vision listed to -20.00 (anti-glare -16.00), price on request. It is a range, not live stock. The list has no plus powers and no cylinder or addition limits, so the page says those must be confirmed.
- **Sample Lens Lab:** an invented stock table, to show what a seller that shares its stock looks like.

After changing a range, deploy all three sites.

## How lenses are matched

One power or two: two only if the prescription has an Add **and** the person wants reading plus anything else.

| Needs | One power | Far and reading |
| --- | --- | --- |
| Nothing special | Clear, then anti-glare | Progressive, then bifocal |
| Screens or night driving | Anti-glare, then clear | Progressive, then bifocal |
| In and out of the sun | Photochromic, then clear (anti-glare if screens or night) | Progressive photochromic, then bifocal photochromic |
| Told to get blue cut | Blue cut, then clear (anti-glare if screens or night) | Progressive photochromic blue cut, then progressive, then bifocal |
| Sun and blue cut | Photochromic blue cut, then photochromic | Progressive photochromic blue cut, then progressive photochromic, then bifocal photochromic |

## Pages

Each site shows one page at a time (`#prescription`, `#lenses`, `#sellers`, `#assistant`, `#live`), drawn by `core/pages.js`. They share one document because the agents run in it: a real page load would end the conversation, and the organisers' check does not follow links to other pages. On a computer or tablet the menu is on the left; on a phone it is a bar at the bottom. The main buttons stay on screen without scrolling: `tests/browser-run.mjs` checks this at four screen sizes.

## The live view

`js/live-state.js` turns the runtime's own trace into the picture, so it shows what really happened. "Play an example" replays `example-run.json`: a real run of these agents, with the AI's sentences scripted by `tests/browser-run.mjs --save-example`. Replace it with a run on a real AI account: after the run, save `lensFinderRun()` from the browser console with a `caption`.

`vendor/agentify-website` is the organisers' runtime and build script, copied unchanged (Apache-2.0).

## Licence

Apache 2.0 (`LICENSE`), the same as the organisers' runtime in `vendor/`. The two fonts keep their own licence (`fonts/*-OFL.txt`).
