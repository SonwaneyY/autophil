// U1 acceptance pairs — the spec for src/match.js (run: node tests/match.test.mjs)
import assert from "node:assert/strict";
import { scoreOption, bestOption, THRESHOLD, normalize } from "../src/match.js";

let failures = 0;
function check(name, fn) {
  try {
    fn();
    console.log("ok   " + name);
  } catch (e) {
    failures++;
    console.error("FAIL " + name + "\n     " + e.message);
  }
}

check("variant spelling scores above threshold and beats near-miss", () => {
  const saved = "New York, NY, United States";
  const right = scoreOption(saved, "New York, New York, US");
  const wrong = scoreOption(saved, "Newark, NJ, US");
  assert.ok(right >= THRESHOLD, `right=${right} below threshold ${THRESHOLD}`);
  assert.ok(right > wrong, `right=${right} not above wrong=${wrong}`);
});

check("state abbreviation matches full name both directions", () => {
  assert.ok(scoreOption("CA", "California") >= THRESHOLD);
  assert.ok(scoreOption("California", "CA, United States") >= THRESHOLD);
});

check("yes matches affirmative option, no does not", () => {
  const label = "Yes, I am authorized to work";
  assert.ok(scoreOption("Yes", label) >= THRESHOLD);
  assert.ok(scoreOption("No", label) < THRESHOLD);
});

check("word order is irrelevant", () => {
  assert.ok(scoreOption("United States of America", "America, United States") >= THRESHOLD);
});

check("possessive/plural s is folded", () => {
  assert.ok(scoreOption("Bachelor's Degree", "Bachelors degree or equivalent") >= THRESHOLD);
});

check("negative: shared token alone stays below threshold", () => {
  assert.ok(scoreOption("New York", "York, United Kingdom") < THRESHOLD);
});

check("empty or whitespace input returns 0 / null, no throw", () => {
  assert.equal(scoreOption("", "California"), 0);
  assert.equal(scoreOption("   ", "California"), 0);
  assert.equal(scoreOption("California", ""), 0);
  assert.equal(bestOption("", ["a", "b"]), null);
  assert.equal(bestOption("California", []), null);
});

check("bestOption picks the winner with its index and score", () => {
  const res = bestOption("New York, NY, United States", [
    "Newark, NJ, US",
    "New York, New York, US",
    "York, United Kingdom",
  ]);
  assert.ok(res, "expected a result");
  assert.equal(res.index, 1);
  assert.ok(res.score >= THRESHOLD);
});

check("bestOption tie-break is deterministic: first highest wins", () => {
  const res = bestOption("CA", ["California", "California"]);
  assert.ok(res);
  assert.equal(res.index, 0);
});

check("bestOption returns null when nothing scores", () => {
  assert.equal(bestOption("New York", ["London", "Paris"]), null);
});

check("normalize strips punctuation and case", () => {
  assert.equal(normalize("  New-York, NY.  "), "new york ny");
});

if (failures) {
  console.error(`\n${failures} failing`);
  process.exit(1);
}
console.log("\nall match tests passed");
