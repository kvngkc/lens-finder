// Reads a glasses prescription as the visitor typed it, explains each number in plain
// words and points out what is missing or looks mistyped. Ordinary code, no AI.
// It never says what is wrong with someone's eyes: only what each number on the paper does.

export const EYES = ["right", "left"];
export const EYE_NAMES = { right: "Right eye", left: "Left eye" };

const LIMITS = { sphere: 20, cylinder: 10 };
const BLANK = "";

/** Show a power the way a prescription does: two decimals and always a sign. */
export function showPower(value) {
  if (value === 0) return "0.00";
  return `${value > 0 ? "+" : "-"}${Math.abs(value).toFixed(2)}`;
}

function clean(raw) {
  return String(raw ?? BLANK).trim().replace(/[\u2212\u2013\u2014]/g, "-").replace(/,/g, ".").replace(/\s+/g, "");
}

// "plano", "PL" and "DS" are how opticians write "no power here".
function isNoPower(text) {
  return /^(pl|plano|ds|sph|nil|0+(\.0+)?|[+-]0+(\.0+)?)$/i.test(text);
}

function readPower(raw, name, limit) {
  const text = clean(raw);
  if (!text) return { value: null };
  if (isNoPower(text)) return { value: 0 };
  if (!/^[+-]?\d*\.?\d+$/.test(text)) {
    return { error: `"${String(raw).trim().slice(0, 20)}" is not a number I can read. ${name} looks like -2.25 or +1.50.` };
  }
  const size = Math.abs(Number(text));
  // A missing decimal point: 225 is how many papers write 2.25.
  if (size > limit && Number.isInteger(size) && size >= 25 && size % 25 === 0 && size / 100 <= limit) {
    const sign = /^[+-]/.test(text) ? text[0] : "";
    return { error: `${text} is too strong to be real. Did the paper mean ${sign}${(size / 100).toFixed(2)}?` };
  }
  if (size > limit) return { error: `${text} is outside the range this page can check. Look at the paper again.` };
  if (!/^[+-]/.test(text)) {
    return { error: `Is it plus or minus? +${size.toFixed(2)} and -${size.toFixed(2)} are opposite lenses.` };
  }
  return { value: Number(text) };
}

function readAxis(raw) {
  const text = clean(raw).replace(/[°x×]/gi, "");
  if (!text) return { value: null };
  if (!/^\d+$/.test(text)) return { error: "Axis is a whole number from 1 to 180." };
  const value = Number(text);
  if (value > 180) return { error: `Axis only goes up to 180, so ${value} cannot be right.` };
  // 0 and 180 are the same direction, and prescriptions write 180.
  return { value: value === 0 ? 180 : value };
}

function readAdd(raw) {
  const text = clean(raw);
  if (!text || isNoPower(text)) return { value: null };
  if (/^-/.test(text)) return { error: "A reading addition is always plus." };
  if (!/^\+?\d*\.?\d+$/.test(text)) return { error: "A reading addition looks like +2.00." };
  const value = Number(text);
  if (value > 4 && value >= 50 && value <= 400 && value % 25 === 0) return { error: `Did the paper mean +${(value / 100).toFixed(2)}?` };
  if (value < 0.5 || value > 4) return { error: "Reading additions normally run from +0.50 to +4.00. Look at the paper again." };
  return { value };
}

function readPd(raw) {
  const text = clean(raw).replace(/mm$/i, "");
  if (!text) return { value: null };
  if (!/^\d+(\.\d+)?$/.test(text)) return { error: "Eye distance (PD) is one number in millimetres, such as 63." };
  const value = Number(text);
  if (value < 40 || value > 80) return { error: "Eye distance (PD) is normally between 40 and 80 mm." };
  return { value };
}

const quarterStep = (value) => Number.isInteger(Math.round(value * 1000) / 250);

/** The strongest power anywhere in one lens: it matters for thickness and for what a seller can make. */
export function strongestInLens(eye) {
  const sphere = eye.sphere ?? 0;
  const other = sphere + (eye.cylinder ?? 0);
  return Math.abs(other) > Math.abs(sphere) ? other : sphere;
}

function explainEye(eye) {
  const lines = [];
  if (eye.sphere === 0 || (eye.sphere === null && eye.cylinder)) {
    lines.push({ field: "sphere", value: "0.00", text: "No main power in this lens." });
  } else if (eye.sphere !== null) {
    lines.push({
      field: "sphere",
      value: showPower(eye.sphere),
      text: eye.sphere < 0
        ? "Minus. This lens makes things far away clearer. It is thinner in the middle and thicker at the edge."
        : "Plus. This lens helps with near things and eases focusing. It is thicker in the middle.",
    });
  }
  if (eye.cylinder) {
    lines.push({
      field: "cylinder",
      value: showPower(eye.cylinder),
      text: "Extra power in one direction only. It evens out an eye that focuses differently up-and-down and side-to-side. This is called astigmatism.",
    });
  }
  if (eye.axis !== null && eye.cylinder) {
    lines.push({ field: "axis", value: String(eye.axis), text: `The angle, in degrees, where the cylinder is set. It is a direction, not a strength.` });
  }
  if (eye.add !== null) {
    lines.push({ field: "add", value: showPower(eye.add), text: "Extra power for reading and close work, added to the main power." });
  }
  return lines;
}

/**
 * Check a prescription.
 * input: {right: {sphere, cylinder, axis, add}, left: {...}, pd, written}
 * Every value is a string as typed. "written" is "YYYY-MM" or empty.
 * Returns {ready, eyes, pd, errors, warnings, explanation, strongest}.
 * Errors stop the lens matching. Warnings are things to ask about.
 */
export function checkPrescription(input = {}, today = new Date()) {
  const errors = [];
  const warnings = [];
  const eyes = {};
  for (const side of EYES) {
    const typed = input[side] || {};
    const reads = {
      sphere: readPower(typed.sphere, "Sphere", LIMITS.sphere),
      cylinder: readPower(typed.cylinder, "Cylinder", LIMITS.cylinder),
      axis: readAxis(typed.axis),
      add: readAdd(typed.add),
    };
    const eye = {};
    for (const [field, read] of Object.entries(reads)) {
      if (read.error) errors.push({ eye: side, field, text: read.error });
      eye[field] = read.error ? null : read.value;
    }
    eyes[side] = eye;
    const name = EYE_NAMES[side];
    if (eye.cylinder && eye.axis === null && !reads.axis.error) {
      errors.push({ eye: side, field: "axis", text: `${name} has a cylinder but no axis. A lens cannot be made without it. Ask the person who wrote the prescription.` });
    }
    if (eye.axis !== null && !eye.cylinder && !reads.cylinder.error) {
      warnings.push({ eye: side, field: "cylinder", text: `${name} has an axis but no cylinder. Check whether a cylinder number is missing.` });
    }
    for (const field of ["sphere", "cylinder", "add"]) {
      if (eye[field] !== null && !quarterStep(eye[field])) {
        warnings.push({ eye: side, field, text: `${name}: ${showPower(eye[field])} is unusual. Lens powers normally go in steps of 0.25.` });
      }
    }
  }
  const pd = readPd(input.pd);
  if (pd.error) errors.push({ eye: null, field: "pd", text: pd.error });

  const has = (side) => eyes[side].sphere !== null || eyes[side].cylinder !== null;
  const failed = (side) => errors.some((item) => item.eye === side);
  const started = EYES.some((side) => has(side) || failed(side));
  if (started) {
    for (const side of EYES) {
      if (!has(side) && !failed(side)) {
        errors.push({ eye: side, field: "sphere", text: `${EYE_NAMES[side]} is empty. If the paper says plano, PL or 0.00, type 0.` });
      }
    }
  }
  const { right, left } = eyes;
  if (started && !errors.length) {
    const powers = EYES.map((side) => strongestInLens(eyes[side]));
    if (right.sphere && left.sphere && Math.sign(right.sphere) !== Math.sign(left.sphere)) {
      warnings.push({ eye: null, field: "sphere", text: "One eye is plus and the other is minus. It happens, but it is also a common copying mistake. Check the signs." });
    } else if (Math.abs(powers[0] - powers[1]) > 2) {
      warnings.push({ eye: null, field: "sphere", text: "The two eyes are more than 2.00 apart. Ask your optician how the glasses will feel before you order." });
    }
    if (right.cylinder && left.cylinder && Math.sign(right.cylinder) !== Math.sign(left.cylinder)) {
      warnings.push({ eye: null, field: "cylinder", text: "One cylinder is plus and the other is minus. One paper normally uses the same sign for both." });
    }
    if ((right.add ?? null) !== (left.add ?? null)) {
      warnings.push({ eye: null, field: "add", text: "The reading addition is not the same for both eyes. It usually is, so check the paper." });
    }
    if (powers.some((power) => Math.abs(power) > 6)) {
      warnings.push({ eye: null, field: "sphere", text: "This is a strong prescription. Ask the seller about thinner lenses, and if they can make it." });
    }
    if (pd.value === null) {
      warnings.push({ eye: null, field: "pd", text: "No eye distance (PD). The seller needs it to centre the lenses, so ask your optician or the seller to measure it." });
    }
  }
  const months = monthsSince(input.written, today);
  if (months !== null && months < 0) errors.push({ eye: null, field: "written", text: "That date has not come yet." });
  if (months !== null && months > 24) {
    warnings.push({ eye: null, field: "written", text: "This prescription is more than two years old. Your eyes may have changed, so have a new eye test first." });
  }

  const ready = started && !errors.length;
  const explanation = {};
  for (const side of EYES) explanation[side] = explainEye(eyes[side]);
  let strongest = null;
  let add = null;
  if (ready) {
    strongest = EYES.map((side) => strongestInLens(eyes[side])).reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a));
    add = right.add ?? left.add;
  }
  return { started, ready, eyes, pd: pd.error ? null : pd.value, errors, warnings, explanation, strongest, add };
}

function monthsSince(written, today) {
  const match = /^(\d{4})-(\d{2})/.exec(String(written || ""));
  if (!match) return null;
  return (today.getFullYear() - Number(match[1])) * 12 + today.getMonth() + 1 - Number(match[2]);
}

/** One line per eye, as it would be written on paper, for the message to the seller. */
export function writeEye(eye) {
  const parts = [`Sphere ${showPower(eye.sphere ?? 0)}`];
  if (eye.cylinder) parts.push(`Cylinder ${showPower(eye.cylinder)}`, `Axis ${eye.axis}`);
  if (eye.add !== null) parts.push(`Add ${showPower(eye.add)}`);
  return parts.join(", ");
}
