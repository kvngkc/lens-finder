import assert from "node:assert/strict";
import test from "node:test";
import { checkPrescription, writeEye } from "../core/prescription.js";
import { matchLenses, NEED_IDS, NOTICE } from "../core/match-lenses.js";
import { LENS_IDS } from "../core/lenses.js";

const today = new Date(2027, 0, 1);
const eye = (sphere, cylinder = "", axis = "", add = "") => ({ sphere, cylinder, axis, add });
const check = (right, left, rest = {}) => checkPrescription({ right, left, pd: "63", ...rest }, today);
const texts = (list) => list.map((item) => item.text).join("\n");

test("a full, sound prescription passes with nothing to fix", () => {
  const rx = check(eye("-2.25", "-0.50", "90", "+2.00"), eye("-2.00", "", "", "2.00"), { written: "2026-08" });
  assert.equal(rx.ready, true);
  assert.deepEqual(rx.errors, []);
  assert.deepEqual(rx.warnings, []);
  assert.equal(rx.strongest, -2.75); // -2.25 and -0.50 in the same direction
  assert.equal(rx.add, 2);
  assert.equal(writeEye(rx.eyes.right), "Sphere -2.25, Cylinder -0.50, Axis 90, Add +2.00");
});

test("an empty form is not an error, and is not ready", () => {
  const rx = checkPrescription({}, today);
  assert.equal(rx.started, false);
  assert.equal(rx.ready, false);
  assert.deepEqual(rx.errors, []);
});

test("common copying mistakes are refused with a question to check", () => {
  for (const [right, pattern] of [
    [eye("2.00"), /plus or minus/],
    [eye("-225"), /mean -2\.25/],
    [eye("-2.00", "-0.75"), /no axis/],
    [eye("-2.00", "-0.75", "190"), /up to 180/],
    [eye("-2.00", "-0.75", "9.5"), /whole number/],
    [eye("-2.00", "", "", "-2.00"), /always plus/],
    [eye("-2.00", "", "", "9"), /\+0\.50 to \+4\.00/],
    [eye("-2.00", "", "", "200"), /mean \+2\.00/],
    [eye("abc"), /not a number/],
    [eye("-21"), /outside the range/],
  ]) {
    const rx = check(right, eye("-1.00"));
    assert.equal(rx.ready, false, JSON.stringify(right));
    assert.match(texts(rx.errors), pattern);
  }
  assert.match(texts(check(eye("-1.00"), eye("")).errors), /Left eye is empty/);
  assert.match(texts(check(eye("-1.00"), eye("-1.00"), { pd: "630" }).errors), /40 and 80/);
  assert.match(texts(check(eye("-1.00"), eye("-1.00"), { written: "2027-02" }).errors), /not come yet/);
});

test("plano, unusual minus signs, commas, axis 0 and limits are read correctly", () => {
  const rx = check(eye("PL", "\u22120,75", "0"), eye("+20.00", "-10", "180"));
  assert.deepEqual(rx.errors, []);
  assert.deepEqual(rx.eyes.right, { sphere: 0, cylinder: -0.75, axis: 180, add: null });
  assert.equal(rx.strongest, 20);
});

test("odd but possible numbers give warnings and still go through", () => {
  for (const [right, left, rest, pattern] of [
    [eye("-2.00"), eye("+2.00"), {}, /One eye is plus/],
    [eye("-1.00"), eye("-3.25"), {}, /more than 2\.00 apart/],
    [eye("-1.00", "-0.50", "90"), eye("-1.00", "+0.50", "90"), {}, /same sign/],
    [eye("-1.00", "", "", "+2.00"), eye("-1.00"), {}, /addition is not the same/],
    [eye("-5.75", "-0.50", "90"), eye("-5.75"), {}, /strong prescription/],
    [eye("-1.10"), eye("-1.00"), {}, /steps of 0\.25/],
    [eye("-1.00", "", "90"), eye("-1.00"), {}, /axis but no cylinder/],
    [eye("-1.00"), eye("-1.00"), { pd: "" }, /eye distance/],
    [eye("-1.00"), eye("-1.00"), { written: "2024-12" }, /two years old/],
  ]) {
    const rx = check(right, left, rest);
    assert.equal(rx.ready, true);
    assert.match(texts(rx.warnings), pattern);
  }
  // Both sides of each boundary.
  assert.deepEqual(check(eye("-1.00"), eye("-3.00")).warnings, []);
  assert.deepEqual(check(eye("-6.00"), eye("-6.00")).warnings, []);
  assert.deepEqual(check(eye("-1.00"), eye("-1.00"), { written: "2025-01" }).warnings, []);
});

const far = check(eye("-2.00"), eye("-2.00"));
const withAdd = check(eye("-2.00", "", "", "+2.00"), eye("-2.00", "", "", "+2.00"));
const ids = (rx, needs) => matchLenses(rx, needs).lenses.map((lens) => lens.id);

test("lenses follow the matching table", () => {
  assert.deepEqual(ids(far, ["far"]), ["clear", "anti_glare"]);
  assert.deepEqual(ids(far, ["far", "night"]), ["anti_glare", "clear"]);
  assert.deepEqual(ids(far, ["sun"]), ["photochromic", "clear"]);
  assert.deepEqual(ids(far, ["sun", "night"]), ["photochromic", "anti_glare"]);
  assert.deepEqual(ids(far, ["blue", "screens"]), ["blue_cut", "anti_glare"]);
  assert.deepEqual(ids(far, ["blue", "sun"]), ["photochromic_blue_cut", "photochromic"]);
  assert.deepEqual(ids(far, ["far", "reading"]), ["clear", "anti_glare"]);
  assert.deepEqual(ids(withAdd, ["far", "reading"]), ["progressive", "bifocal"]);
  assert.deepEqual(ids(withAdd, ["reading"]), ["clear", "anti_glare"]);
  assert.deepEqual(ids(withAdd, ["far", "reading", "sun"]), ["progressive_photochromic", "bifocal_photochromic"]);
  assert.deepEqual(ids(withAdd, ["far", "reading", "sun", "blue"]), ["progressive_photochromic_blue_cut", "progressive_photochromic", "bifocal_photochromic"]);
  assert.deepEqual(ids(withAdd, ["far", "sun"]), ["photochromic", "clear"]);
});

test("every mix of needs gives one to three real lenses, each with a reason, and the notice", () => {
  for (const rx of [far, withAdd]) {
    for (let bits = 1; bits < 2 ** NEED_IDS.length; bits++) {
      const needs = NEED_IDS.filter((need, index) => bits & (1 << index));
      const result = matchLenses(rx, needs);
      assert.equal(result.notice, NOTICE);
      assert.ok(result.lenses.length >= 1 && result.lenses.length <= 3);
      for (const lens of result.lenses) {
        assert.ok(LENS_IDS.includes(lens.id));
        assert.ok(lens.why.length);
      }
      assert.equal(new Set(result.lenses.map((lens) => lens.id)).size, result.lenses.length);
      assert.doesNotMatch(JSON.stringify(result), /cure|protects? your eyes|free delivery/i);
    }
  }
});

test("nothing is matched without numbers or needs", () => {
  assert.equal(matchLenses(checkPrescription({}, today), ["far"]).ok, false);
  assert.match(matchLenses(far, []).reason, /Choose at least one/);
});
