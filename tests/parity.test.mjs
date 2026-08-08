// KTD2 parity gate: the scorer copy inlined in the injected fillForms must produce
// identical scores to src/match.js on the U1 acceptance pairs — drift between the
// tested module and the code that runs in pages is a test failure here, not a
// silent divergence. (run: node tests/parity.test.mjs)
import assert from "node:assert/strict";
import { scoreOption, bestOption, EQUIVALENCES, THRESHOLD } from "../src/match.js";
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

if (failures) {
  console.error(`\n${failures} parity mismatches`);
  process.exit(1);
}
console.log("\nparity gate passed");
