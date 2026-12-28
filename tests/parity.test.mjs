// KTD2 parity gate: the scorer copy inlined in the injected fillForms must produce
// identical scores to src/match.js on the U1 acceptance pairs — drift between the
// tested module and the code that runs in pages is a test failure here, not a
// silent divergence. (run: node tests/parity.test.mjs)
import assert from "node:assert/strict";
import { scoreOption, bestOption, pickOption, aliasFit, isYesNoQuestion, EQUIVALENCES, THRESHOLD } from "../src/match.js";
import { fillForms } from "../src/fill.js";

const inline = await fillForms({ __export: true }, EQUIVALENCES, THRESHOLD);

const PAIRS = [
  ["New York, NY, United States", "New York, New York, US"],
  ["New York, NY, United States", "Newark, NJ, US"],
  ["CA", "California"],
  ["California", "CA, United States"],
  ["Yes", "Yes, I am authorized to work"],
  ["No", "Yes, I am authorized to work"],
  ["United States of America", "America, United States"],
  ["New York", "York, United Kingdom"],
  ["", "California"],
  ["California", ""],
  ["   ", "  "],
  ["Bachelor's Degree", "Bachelors degree or equivalent"],
  ["remote", "Fully remote (US only)"],
  ["I am not a protected veteran", "Yes, I am a veteran"],
  ["I am not a protected veteran", "No, I am not a veteran"],
  ["No, I do not have a disability", "No"],
  ["No, I do not have a disability", "Yes"],
  ["Male", "Man"],
  ["Hispanic or Latino", "Hispanic, Latinx or of Spanish Origin"],
];

let failures = 0;
for (const [saved, label] of PAIRS) {
  const mod = scoreOption(saved, label);
  const inj = inline.scoreOption(saved, label);
  if (mod !== inj) {
    failures++;
    console.error(`FAIL "${saved}" vs "${label}": module=${mod} inline=${inj}`);
  } else {
    console.log(`ok   "${saved}" vs "${label}" -> ${mod}`);
  }
}

// bestOption parity on a label list
const labels = ["Newark, NJ, US", "New York, New York, US", "York, United Kingdom"];
assert.deepEqual(
  inline.bestOption("New York, NY, United States", labels),
  bestOption("New York, NY, United States", labels),
  "bestOption diverged"
);
console.log("ok   bestOption parity");

// pickOption / aliasFit / isYesNoQuestion parity
const yesish = ["Yes: San Francisco ONLY", "Yes: NYC ONLY", "No"];
assert.deepEqual(inline.pickOption("Yes", yesish), pickOption("Yes", yesish), "pickOption diverged");
assert.equal(pickOption("Yes", yesish), null, "ambiguous yes must not pick");
assert.equal(pickOption("No", yesish).index, 2);
for (const [label, alias, loose] of [
  ["current location", "location", false],
  ["has someone referred you if so please include their name here", "name", false],
  ["has someone referred you if so please include their name here", "name", true],
  ["please provide the name of your current or most recent company", "most recent company", false],
]) {
  assert.equal(inline.aliasFit(label, alias, loose), aliasFit(label, alias, loose), "aliasFit diverged: " + label);
}
assert.equal(aliasFit("has someone referred you if so please include their name here", "name", false), 0);
assert.ok(aliasFit("current location", "location", false) > 0);
for (const q of ["do you require sponsorship", "what is the address you work from"]) {
  assert.equal(inline.isYesNoQuestion(q), isYesNoQuestion(q), "isYesNoQuestion diverged");
}
const vets = ["Active Reserve", "Retired", "No military service", "I don't wish to answer"];
assert.deepEqual(inline.pickOption("I am not a protected veteran", vets), pickOption("I am not a protected veteran", vets));
assert.equal(pickOption("I am not a protected veteran", vets).index, 2, "polarity fallback should pick the lone negative answer");
assert.equal(pickOption("Male", ["Non-binary", "I don't wish to answer"]), null, "positive answers get no fallback");
console.log("ok   pickOption / aliasFit / isYesNoQuestion parity");

if (failures) {
  console.error(`\n${failures} parity mismatches`);
  process.exit(1);
}
console.log("\nparity gate passed");
