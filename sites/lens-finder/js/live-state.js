// Turns the runtime's trace into the picture the live view draws. Pure: one event in, a
// changed picture out, so a recorded run and a live run go through exactly the same code.

export const BOXES = {
  visitor: { name: "You", role: "Your question" },
  guide: { name: "Lens guide", role: "Lens Finder's agent" },
  rules: { name: "Lens rules", role: "Ordinary code on this page, no AI" },
  desk: { name: "Seller desk", role: "Only this agent may contact sellers" },
  mcdaves: { name: "McDaves", role: "Agent from another site" },
  lab: { name: "Sample lab", role: "Made-up seller, another site" },
};
export const LINES = [["visitor", "guide"], ["guide", "rules"], ["guide", "desk"], ["desk", "rules"], ["desk", "mcdaves"], ["desk", "lab"]];
export const STATUS = { idle: "Not used yet", working: "Working", waiting: "Waiting for your permission", done: "Answered", declined: "You said no", error: "Did not answer" };

const AGENTS = { lens_guide: "guide", seller_desk: "desk" };
const ACTIONS = {
  get_prescription: "Read the form on this page",
  fill_prescription: "Type numbers into the form",
  set_needs: "Set what the glasses are for",
  draft_request: "Write the WhatsApp message on the page",
  get_seller_question: "Get the question for sellers, without the full prescription",
  check_numbers: "Check these numbers",
};

export function newPicture() {
  const boxes = {};
  for (const id of Object.keys(BOXES)) boxes[id] = { status: "idle", asked: "", answered: "", ms: null, steps: [] };
  return { boxes, lines: {}, log: [], spans: {}, running: false };
}

const text = (value) => (typeof value === "string" ? value : value?.request ?? (value ? JSON.stringify(value) : ""));

// A tool's answer is a receipt or a wrapped chat answer. Show the words, not the wrapping.
function plain(preview) {
  const value = String(preview || "");
  const wrapped = /^\{"cruse":1,"text":"((?:[^"\\]|\\.)*)/.exec(value);
  if (wrapped) return wrapped[1].replace(/\\n/g, " ").replace(/\\(.)/g, "$1");
  return value;
}

/** partners: {host: "mcdaves" | "lab"}; home: this site's host. Returns the same picture, changed. */
export function applyEvent(picture, event, { partners, home }) {
  const { boxes, lines, spans, log } = picture;
  const at = event.t ?? 0;
  const say = (from, to, words) => log.push({ t: at, from, to, words });
  const open = (from, to) => { lines[`${from}>${to}`] = "asking"; };
  const close = (from, to, state = "answered") => { lines[`${from}>${to}`] = state; };

  if (event.kind === "run") {
    if (event.phase === "start") {
      Object.assign(picture, newPicture(), { running: true });
      picture.spans[event.id] = { box: "visitor", t: at };
      picture.boxes.visitor = { ...picture.boxes.visitor, status: "done", asked: text(event.input) };
      picture.boxes.guide = { ...picture.boxes.guide, status: "working", asked: text(event.input) };
      picture.lines["visitor>guide"] = "asking";
      picture.log.push({ t: at, from: "visitor", to: "guide", words: text(event.input) });
    } else if (event.phase === "end") {
      const failed = event.status === "error";
      picture.running = false;
      boxes.guide.status = failed ? "error" : "done";
      boxes.guide.answered ||= failed ? event.error || "Stopped." : text(event.answerPreview);
      boxes.guide.ms = event.durationMs ?? null;
      boxes.visitor.answered = boxes.guide.answered;
      close("visitor", "guide", failed ? "stopped" : "answered");
      say("guide", "visitor", boxes.guide.answered);
      for (const box of Object.values(boxes)) if (box.status === "working" || box.status === "waiting") box.status = "error";
    }
    return picture;
  }

  const partner = partners[event.peerOrigin] || partners[event.origin];
  if (event.kind === "consent_asked" && partners[event.peerOrigin]) {
    boxes[partner].status = "waiting";
    boxes[partner].asked = text(event.requestText);
    lines[`desk>${partner}`] = "waiting";
    say("desk", partner, "Asked for your permission first");
  } else if (event.kind === "consent_answered" && partners[event.peerOrigin]) {
    const no = event.decision === "decline";
    boxes[partner].status = no ? "declined" : "working";
    lines[`desk>${partner}`] = no ? "stopped" : "asking";
    say("visitor", partner, no ? "You said no, so nothing was sent" : "You said yes");
  } else if (event.kind === "agent" && event.phase === "start") {
    spans[event.id] = { box: event.origin === home ? AGENTS[event.agent] : partner, t: at };
  } else if (event.kind === "agent_result") {
    const box = event.origin === home ? AGENTS[event.agent] : partner;
    if (box && event.text) boxes[box].answered = event.text;
  } else if (event.kind === "remote_call" && partner) {
    if (event.phase === "start") {
      boxes[partner].status = "working";
      boxes[partner].asked = text(event.requestPayload?.user_message?.text) || boxes[partner].asked;
      say("desk", partner, boxes[partner].asked);
    } else if (event.phase === "end") {
      const failed = event.status === "error";
      boxes[partner].status = failed ? "error" : "done";
      boxes[partner].ms = event.durationMs ?? null;
      boxes[partner].answered ||= failed ? event.error || "" : text(event.responsePreview);
      close("desk", partner, failed ? "stopped" : "answered");
      say(partner, "desk", boxes[partner].answered);
    }
  } else if (event.kind === "tool") {
    toolEvent(picture, event, { partner: event.origin === home ? null : partner, say, open, close, at });
  }
  return picture;
}

function toolEvent(picture, event, { partner, say, open, close, at }) {
  const { boxes, spans } = picture;
  const action = /^website_(.+)/.exec(event.tool || "")?.[1];
  if (partner) {
    // A seller's agent checking its own facts, on its own site.
    if (event.phase === "start" && action) {
      const words = action === "check_order" ? "Checked its own price list and limits" : "Read its own shop facts";
      boxes[partner].steps.push(words);
      say(partner, partner, words);
    }
    return;
  }
  const from = spans[event.parent]?.box || "guide";
  if (event.phase === "start") {
    const to = action ? "rules" : AGENTS[event.tool];
    if (!to) return; // A seller: its own events below say more.
    spans[event.id] = { from, to, t: at };
    boxes[to].status = "working";
    boxes[to].asked = action ? ACTIONS[action] || action : text(event.args);
    if (!action) boxes[to].answered = "";
    open(from, to);
    say(from, to, boxes[to].asked);
  } else if (event.phase === "end") {
    const known = spans[event.id];
    if (!known) return;
    const failed = event.status === "error";
    const box = boxes[known.to];
    box.status = failed ? "error" : "done";
    box.ms = event.durationMs ?? null;
    if (action) {
      box.steps.push(box.asked);
      box.answered = failed ? plain(event.resultPreview) : /"ok":false,"reason":"([^"]*)/.exec(event.resultPreview || "")?.[1] || "Done.";
    } else {
      box.answered ||= plain(event.resultPreview);
    }
    close(known.from, known.to, failed ? "stopped" : "answered");
    say(known.to, known.from, box.answered);
  }
}

/** Keep only what the picture needs, for a recording that can be published. */
export function trimEvent(event) {
  const kept = {};
  for (const key of ["phase", "kind", "id", "parent", "origin", "peerOrigin", "agent", "tool", "args", "input", "text", "status", "error", "durationMs", "answerPreview", "responsePreview", "resultPreview", "requestText", "decision", "t"]) {
    if (event[key] !== undefined) kept[key] = event[key];
  }
  if (event.requestPayload) kept.requestPayload = { user_message: { text: event.requestPayload.user_message?.text } };
  return kept;
}
export const KINDS = new Set(["run", "agent", "agent_result", "tool", "remote_call", "consent_asked", "consent_answered"]);
