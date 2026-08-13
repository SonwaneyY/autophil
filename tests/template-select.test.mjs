// U5: template precedence chain (KTD5) + fill-worthiness gate (KTD8)
// (run: node tests/template-select.test.mjs)
import assert from "node:assert/strict";
import { selectTemplate, siteKeyFor, migrateState, createTemplate } from "../src/storage.js";
import { evaluateGate, scoreFieldDescriptor } from "../src/match.js";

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

function twoTemplateState() {
  const s = migrateState(undefined);
  s.templates[0].fields.find((f) => f.key === "email").value = "a@x.com";
  createTemplate(s, "Engineering", s.templates[0].id);
  return s;
}

check("site memory for the tab origin wins over last-used", () => {
  const s = twoTemplateState();
  const [a, b] = s.templates;
  s.siteMemory["https://example.com"] = a.id;
  s.lastTemplateId = b.id;
  assert.equal(selectTemplate(s, "https://example.com").id, a.id);
});

check("no site memory -> last-used; no last-used -> first", () => {
  const s = twoTemplateState();
  const [a, b] = s.templates;
  s.lastTemplateId = b.id;
  assert.equal(selectTemplate(s, "https://other.com").id, b.id);
  s.lastTemplateId = null;
  assert.equal(selectTemplate(s, "https://other.com").id, a.id);
});

check("site memory pointing at a deleted template falls through to last-used", () => {
  const s = twoTemplateState();
  const [, b] = s.templates;
  s.siteMemory["https://example.com"] = "deleted-id";
  s.lastTemplateId = b.id;
  assert.equal(selectTemplate(s, "https://example.com").id, b.id);
});

check("single-template state short-circuits to that template", () => {
  const s = migrateState(undefined);
  assert.equal(selectTemplate(s, "https://any.com").id, s.templates[0].id);
});

check("multi-tenant site keys separate companies on a shared host", () => {
  const a = siteKeyFor("https://boards.greenhouse.io/companyA/jobs/1");
  const b = siteKeyFor("https://boards.greenhouse.io/companyB/jobs/1");
  assert.notEqual(a, b);
  const s = twoTemplateState();
  s.siteMemory[a] = s.templates[0].id;
  s.lastTemplateId = s.templates[1].id;
  assert.equal(selectTemplate(s, a).id, s.templates[0].id);
  assert.equal(selectTemplate(s, b).id, s.templates[1].id);
});

// ---- KTD8 gate ----

const FIELDS = [
  { key: "fullName", label: "Full name", value: "Ada Lovelace", aliases: ["full name", "name"], autocomplete: ["name"], sensitive: false },
  { key: "email", label: "Email", value: "a@x.com", aliases: ["email", "email address"], autocomplete: ["email"], sensitive: false },
  { key: "phone", label: "Phone", value: "555", aliases: ["phone", "phone number"], autocomplete: ["tel"], sensitive: false },
  { key: "workAuthorization", label: "Work auth", value: "Yes", kind: "boolean", aliases: ["authorized to work"], autocomplete: [], sensitive: false },
];

const d = (over) => ({
  kind: "text", lone: false, label: "", aria: "", name: "", id: "", placeholder: "", autocomplete: "", prefilled: false,
  ...over,
});

check("gate: one generic name/search input is not fill-worthy", () => {
  const g = evaluateGate([d({ label: "Search", name: "q" }), d({ label: "Name" })], FIELDS);
  assert.equal(g.fillWorthy, false);
});

check("gate: 2 matches incl. one non-generic is fill-worthy", () => {
  const g = evaluateGate([d({ label: "Name" }), d({ label: "Phone number" })], FIELDS);
  assert.equal(g.fillWorthy, true);
  assert.equal(g.acceptedCount, 2);
});

check("gate: single strong match alone is not enough", () => {
  const g = evaluateGate([d({ label: "Phone number" })], FIELDS);
  assert.equal(g.fillWorthy, false);
});

check("gate: unmatched controls contribute nothing", () => {
  const g = evaluateGate([d({ label: "Favourite color" }), d({ label: "Security question" })], FIELDS);
  assert.equal(g.fillWorthy, false);
  assert.equal(g.acceptedCount, 0);
});

check("gate: lone checkbox scores only against boolean fields", () => {
  const lone = d({ kind: "checkbox", lone: true, label: "Are you authorized to work in the US?" });
  const m = scoreFieldDescriptor(lone, FIELDS);
  assert.equal(m.field.key, "workAuthorization");
  const nonBool = d({ kind: "checkbox", lone: true, label: "Email updates please" });
  assert.equal(scoreFieldDescriptor(nonBool, FIELDS), null);
});

check("gate: autocomplete-token match counts as non-generic", () => {
  const g = evaluateGate(
    [d({ label: "Name", autocomplete: "name" }), d({ label: "Your email", autocomplete: "email" })],
    FIELDS
  );
  assert.equal(g.fillWorthy, true);
});

check("gate: radio-group descriptor with question text matches like a field", () => {
  const g = evaluateGate(
    [d({ kind: "radio", label: "Are you authorized to work in the United States?" }), d({ label: "Phone number" })],
    FIELDS
  );
  assert.equal(g.fillWorthy, true);
});

check("gate: prefilled controls are skipped unless fillNonEmpty", () => {
  const descs = [d({ label: "Phone number", prefilled: true }), d({ label: "Your email", prefilled: true })];
  assert.equal(evaluateGate(descs, FIELDS).fillWorthy, false);
  assert.equal(evaluateGate(descs, FIELDS, { fillNonEmpty: true }).fillWorthy, true);
});

check("gate: radio/checkbox groups without question text are not counted", () => {
  const g = evaluateGate(
    [d({ kind: "radio", label: "", name: "sponsorship" }), d({ kind: "radio", label: "", name: "relocation" })],
    FIELDS
  );
  assert.equal(g.acceptedCount, 0);
  assert.equal(g.fillWorthy, false);
});

if (failures) {
  console.error(`\n${failures} failing`);
  process.exit(1);
}
console.log("\nall template-select tests passed");
