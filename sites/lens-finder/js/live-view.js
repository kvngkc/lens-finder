// Draws the live view: a box per agent, a line per link, and the details of one box.
import { applyEvent, BOXES, KINDS, LINES, newPicture, STATUS } from "./live-state.js";

const SVG = "http://www.w3.org/2000/svg";
const seconds = (ms) => (ms === null ? "" : ms < 50 ? "less than 0.1 s" : `${(ms / 1000).toFixed(1)} s`);

function make(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

export class LiveView {
  constructor(root, hosts) {
    this.hosts = hosts;
    this.picture = newPicture();
    this.selected = "guide";
    this.replaying = false;
    this.caption = root.querySelector("#live-caption");
    this.map = root.querySelector("#live-map");
    this.details = root.querySelector("#live-details");
    this.log = root.querySelector("#live-log");
    this.svg = document.createElementNS(SVG, "svg");
    this.svg.setAttribute("aria-hidden", "true");
    this.map.append(this.svg);
    this.boxes = {};
    for (const [id, { name, role }] of Object.entries(BOXES)) {
      const box = make("button", `live-box live-${id}`);
      box.type = "button";
      box.append(make("strong", "", name), make("span", "live-role", role), make("span", "live-status"));
      box.addEventListener("click", () => { this.selected = id; this.render(); });
      this.boxes[id] = box;
      this.map.append(box);
    }
    this.paths = {};
    for (const [from, to] of LINES) {
      const path = document.createElementNS(SVG, "path");
      this.paths[`${from}>${to}`] = path;
      this.svg.append(path);
    }
    new ResizeObserver(() => this.place()).observe(this.map);
    this.render();
  }

  /** One event from the real runtime. A real run always replaces a replay. */
  live(event) {
    if (!KINDS.has(event.kind) || event.phase === "update") return;
    if (event.kind === "run" && event.phase === "start") this.stopReplay("Live: what the agents are doing right now.");
    if (this.replaying) return;
    applyEvent(this.picture, event, this.hosts);
    this.render();
  }

  stopReplay(caption) {
    clearTimeout(this.timer);
    this.replaying = false;
    this.caption.textContent = caption;
  }

  /** Play a saved run. recording: {home, partners, caption, events}. */
  replay(recording) {
    clearTimeout(this.timer);
    this.replaying = true;
    this.picture = newPicture();
    this.caption.textContent = recording.caption;
    const { events } = recording;
    const step = (index) => {
      if (!this.replaying) return;
      applyEvent(this.picture, events[index], recording);
      const busy = Object.keys(this.picture.boxes).findLast((id) => ["working", "waiting"].includes(this.picture.boxes[id].status));
      this.selected = busy || "guide";
      this.render();
      if (index + 1 < events.length) {
        const gap = events[index + 1].t - events[index].t;
        this.timer = setTimeout(step, Math.min(1600, Math.max(0, gap)), index + 1);
      } else {
        this.replaying = false;
      }
    };
    step(0);
  }

  // Lines run between the boxes' nearest sides, wherever the layout puts them.
  place() {
    const frame = this.map.getBoundingClientRect();
    if (!frame.width) return;
    this.svg.setAttribute("viewBox", `0 0 ${frame.width} ${frame.height}`);
    for (const [from, to] of LINES) {
      const a = this.boxes[from].getBoundingClientRect();
      const b = this.boxes[to].getBoundingClientRect();
      const across = b.left >= a.right;
      const back = a.left >= b.right;
      let x1, y1, x2, y2, bend;
      if (across || back) {
        x1 = across ? a.right : a.left; x2 = across ? b.left : b.right;
        y1 = a.top + a.height / 2; y2 = b.top + b.height / 2;
        bend = (x2 - x1) / 2;
      } else {
        const down = b.top >= a.bottom;
        y1 = down ? a.bottom : a.top; y2 = down ? b.top : b.bottom;
        x1 = a.left + a.width / 2; x2 = b.left + b.width / 2;
        bend = (y2 - y1) / 2;
      }
      const X = (x) => (x - frame.left).toFixed(1);
      const Y = (y) => (y - frame.top).toFixed(1);
      const middle = across || back
        ? `C${X(x1 + bend)} ${Y(y1)} ${X(x2 - bend)} ${Y(y2)}`
        : `C${X(x1)} ${Y(y1 + bend)} ${X(x2)} ${Y(y2 - bend)}`;
      this.paths[`${from}>${to}`].setAttribute("d", `M${X(x1)} ${Y(y1)} ${middle} ${X(x2)} ${Y(y2)}`);
    }
  }

  render() {
    for (const [id, box] of Object.entries(this.boxes)) {
      const state = this.picture.boxes[id];
      box.dataset.status = state.status;
      box.setAttribute("aria-pressed", String(id === this.selected));
      const label = id === "visitor" ? (state.asked ? "Asked" : "Ask in the chat") : STATUS[state.status];
      box.querySelector(".live-status").textContent = state.status === "done" && state.ms !== null ? `${label} in ${seconds(state.ms)}` : label;
    }
    for (const [key, path] of Object.entries(this.paths)) path.setAttribute("class", `live-line ${this.picture.lines[key] || ""}`);
    this.renderDetails();
    this.log.replaceChildren(...this.picture.log.map((entry) => {
      const item = make("li");
      const who = entry.from === entry.to ? BOXES[entry.from].name : `${BOXES[entry.from].name} to ${BOXES[entry.to].name}`;
      item.append(make("strong", "", `${who}: `), document.createTextNode(entry.words.length > 220 ? `${entry.words.slice(0, 217)}...` : entry.words));
      return item;
    }));
    this.place();
  }

  renderDetails() {
    const { name, role } = BOXES[this.selected];
    const state = this.picture.boxes[this.selected];
    const facts = make("dl");
    const fact = (term, words) => words && facts.append(make("dt", "", term), make("dd", "", words));
    fact(this.selected === "visitor" ? "You asked" : "Was asked", state.asked);
    fact("Did", [...new Set(state.steps)].join(". "));
    fact(this.selected === "visitor" ? "You got" : "Answered", state.answered);
    fact("Took", seconds(state.ms));
    this.details.replaceChildren(make("h3", "", name), make("p", "live-role", `${role}. ${STATUS[state.status]}.`), facts);
  }
}
