// U2 pure-logic checks for the fill drivers' extractable parts (no DOM):
// checkbox-group part matching and boolean interpretation, via fillForms'
// __export escape hatch. (run: node tests/fill-logic.test.mjs)
import assert from "node:assert/strict";
import { EQUIVALENCES, THRESHOLD } from "../src/match.js";
import { fillForms } from "../src/fill.js";

const inner = await fillForms({ __export: true }, EQUIVALENCES, THRESHOLD);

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

check("comma-separated value checks exactly the matching subset", () => {
  const labels = ["JavaScript", "Python", "Rust", "Go"];
  const picked = inner.matchGroupParts("JavaScript, Rust", labels);
  assert.deepEqual([...picked].sort(), [0, 2]);
});

check("single value picks single matching option", () => {
  const picked = inner.matchGroupParts("python", ["JavaScript", "Python", "Rust"]);
  assert.deepEqual([...picked], [1]);
});

check("no matching part picks nothing", () => {
  const picked = inner.matchGroupParts("C++", ["JavaScript", "Python"]);
  assert.equal(picked.size, 0);
});

check("empty saved value picks nothing, no throw", () => {
  assert.equal(inner.matchGroupParts("", ["A", "B"]).size, 0);
  assert.equal(inner.matchGroupParts("  ,  ", ["A", "B"]).size, 0);
});

check("interpretBoolean maps yes/no synonyms via equivalence table", () => {
  assert.equal(inner.interpretBoolean("yes"), true);
  assert.equal(inner.interpretBoolean("Yes"), true);
  assert.equal(inner.interpretBoolean("y"), true);
  assert.equal(inner.interpretBoolean("true"), true);
  assert.equal(inner.interpretBoolean("no"), false);
  assert.equal(inner.interpretBoolean("N"), false);
  assert.equal(inner.interpretBoolean("false"), false);
  assert.equal(inner.interpretBoolean("maybe"), null);
  assert.equal(inner.interpretBoolean(""), null);
});

check("queryTextFor takes the first comma-segment for search-driven widgets", () => {
  assert.equal(inner.queryTextFor("New York, NY, United States"), "New York");
  assert.equal(inner.queryTextFor("Eastern Time, US"), "Eastern Time");
  assert.equal(inner.queryTextFor("No"), "No");
  assert.equal(inner.queryTextFor("  Denver  "), "Denver");
  assert.equal(inner.queryTextFor(""), "");
  assert.equal(inner.queryTextFor(null), "");
});

if (failures) {
  console.error(`\n${failures} failing`);
  process.exit(1);
}
console.log("\nall fill-logic tests passed");
