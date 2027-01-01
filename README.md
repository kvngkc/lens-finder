# Lens Finder

**Understand your glasses prescription, then let agents ask the shops.**

[Try Lens Finder](https://lens-finder-demo.vercel.app). No account is needed to check a prescription and match lenses. The assistant needs an AI key of your own.

![The Prescription page, with the numbers checked and explained](docs/images/prescription.png)

An entry for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/).

## What it does

1. **Explains the prescription** in plain words, and catches slips such as a missing minus sign or axis.
2. **Matches lens types** to what you need: reading, screens, night driving, sun.
3. **Shows which sellers can make your powers** before any agent is asked.
4. **Asks the sellers' own agents**, on their own websites, once you say yes. Then it compares their answers.
5. **Shows the agents working** in a live view: who asked whom, and what was shared.

It does not test eyes or diagnose. It can make mistakes, so check with your optician before you order.

![The Live view, replaying a recorded example](docs/images/live-view.png)

## Three sites, four agents

Each site has its own address and its own public agent network file. The agents run in the visitor's browser, with no server of ours.

```mermaid
flowchart LR
  you([You]) --> guide[lens_guide]
  subgraph finder [Lens Finder]
    guide --> desk[seller_desk]
    rules[Lens rules: plain code, no AI]
    guide --> rules
    desk --> rules
  end
  desk -- after you say yes --> mc
  desk -- after you say yes --> lab
  subgraph mcdaves [McDaves Opticals]
    mc[mcdaves_counter]
  end
  subgraph sample [Sample Lens Lab]
    lab[sample_lab_desk]
  end
```

| Site | Folder | Agent network |
| --- | --- | --- |
| [Lens Finder](https://lens-finder-demo.vercel.app) | `sites/lens-finder` | [lens_finder](https://lens-finder-demo.vercel.app/lens_finder.network.json) |
| [McDaves Opticals](https://mcdaves-seller-demo.vercel.app), a real Lagos shop run by this project's owner | `sites/mcdaves` | [mcdaves_opticals](https://mcdaves-seller-demo.vercel.app/mcdaves_opticals.network.json) |
| [Sample Lens Lab](https://sample-lens-lab-demo.vercel.app), made up | `sites/sample-lab` | [sample_lens_lab](https://sample-lens-lab-demo.vercel.app/sample_lens_lab.network.json) |

**All prices are made-up samples in US dollars.**

## Rules the code keeps

- **Code decides, AI talks.** `core/prescription.js` checks the numbers and `core/match-lenses.js` picks lenses, with no AI.
- **Sellers' agents get three facts only:** the lens type, the strongest power and the reading addition, after the visitor says yes. `seller_desk` has no tool that reads the full prescription, so it cannot pass it on.
- **The prescription is not saved.** It stays in the browser tab. It goes to the visitor's own AI provider when the assistant reads the form, and into a WhatsApp message only the visitor can send.
- **No key of ours** is in this repo or on the sites. A visitor's key stays in their browser and goes only to their AI provider.
- It never says a lens cures or prevents anything.

## Run it

Needs Node 22 and nothing to install.

```shell
node build.mjs all local
node serve.mjs               # http://127.0.0.1:8080, http://localhost:8081, http://localhost:8083
npm test                     # builds, then runs the unit tests
node tests/browser-run.mjs   # needs Playwright; the real pages and agents with a scripted AI
```

`node build.mjs <site> live` builds for the public addresses in `sites.json`. The "Live site check" workflow runs the challenge's own conformance check on the three public sites. It uses a scripted AI model.

## Which powers each seller can make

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

`js/live-state.js` turns the runtime's own trace into the picture, so it shows what really happened. "Play an example" replays `example-run.json`: a real run of these agents, with the AI's sentences scripted by `tests/browser-run.mjs --save-example`.

`vendor/agentify-website` is the organisers' runtime and build script, copied unchanged (Apache-2.0).

## Licence

Apache 2.0 (`LICENSE`), the same as the organisers' runtime in `vendor/`. The two fonts keep their own licence (`fonts/*-OFL.txt`).
