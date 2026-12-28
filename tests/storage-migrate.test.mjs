// U4: lossless v1 -> v2 migration, CRUD guards, site keys (run: node tests/storage-migrate.test.mjs)
import assert from "node:assert/strict";
import {
  migrateState,
  createTemplate,
  deleteTemplate,
  renameTemplate,
  setSiteMemory,
  siteKeyFor,
  activeTemplate,
  mergeDefaults,
  DEFAULT_FIELDS,
  DEFAULTS_VERSION,
} from "../src/storage.js";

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

const v1 = {
  fields: [
    {
      key: "email",
      label: "Email",
      value: "ada@example.com",
      autocomplete: ["email"],
      aliases: ["email", "e-mail"],
      sensitive: false,
    },
    { key: "ssn", label: "SSN", value: "123", autocomplete: [], aliases: ["ssn"], sensitive: true },
  ],
  fillNonEmpty: true,
};

check("v1 in, v2 out: Default template carries everything unchanged", () => {
  const s = migrateState(v1);
  assert.equal(s.version, 2);
  assert.equal(s.templates.length, 1);
  const t = s.templates[0];
  assert.equal(t.name, "Default");
  // Every stored field survives with its value, flags and aliases intact
  // (shipped defaults may be merged in around them — see mergeDefaults tests).
  for (const old of v1.fields) {
    const now = t.fields.find((f) => f.key === old.key);
    assert.ok(now, old.key + " lost");
    assert.equal(now.value, old.value);
    assert.equal(now.sensitive, old.sensitive);
    for (const a of old.aliases) assert.ok(now.aliases.includes(a), "alias lost: " + a);
  }
  assert.equal(t.fillNonEmpty, true);
  assert.equal(s.lastTemplateId, t.id);
  assert.deepEqual(s.siteMemory, {});
});

check("fresh install produces v2 with one Default template", () => {
  const s = migrateState(undefined);
  assert.equal(s.version, 2);
  assert.equal(s.templates.length, 1);
  assert.equal(s.templates[0].name, "Default");
  assert.ok(s.templates[0].fields.some((f) => f.kind === "boolean"));
});

check("v2 input passes through untouched (idempotent)", () => {
  const s1 = migrateState(v1);
  const s2 = migrateState(s1);
  assert.deepEqual(s2, s1);
});

check("siteMemory entries pointing at unknown templates are pruned on load", () => {
  const s1 = migrateState(v1);
  s1.siteMemory["https://example.com"] = "ghost-id";
  s1.lastTemplateId = "ghost-id";
  const s2 = migrateState(s1);
  assert.deepEqual(s2.siteMemory, {});
  assert.equal(s2.lastTemplateId, s2.templates[0].id);
});

check("delete-last-template is refused", () => {
  const s = migrateState(v1);
  assert.equal(deleteTemplate(s, s.templates[0].id), false);
  assert.equal(s.templates.length, 1);
});

check("duplicate copies values and aliases; edits don't cross-bleed", () => {
  const s = migrateState(v1);
  const copy = createTemplate(s, "Engineering", s.templates[0].id);
  assert.deepEqual(copy.fields, s.templates[0].fields);
  copy.fields.find((f) => f.key === "email").value = "changed@example.com";
  assert.equal(s.templates[0].fields.find((f) => f.key === "email").value, "ada@example.com");
});

check("delete prunes siteMemory and repoints lastTemplateId", () => {
  const s = migrateState(v1);
  const copy = createTemplate(s, "Engineering", s.templates[0].id);
  setSiteMemory(s, "https://example.com", copy.id);
  assert.equal(s.lastTemplateId, copy.id);
  assert.equal(deleteTemplate(s, copy.id), true);
  assert.deepEqual(s.siteMemory, {});
  assert.equal(s.lastTemplateId, s.templates[0].id);
});

check("rename changes only the name", () => {
  const s = migrateState(v1);
  renameTemplate(s, s.templates[0].id, "Design");
  assert.equal(s.templates[0].name, "Design");
});

check("createTemplate never moves lastTemplateId (KTD5: only manual popup choice does)", () => {
  const s = migrateState(v1);
  const before = s.lastTemplateId;
  createTemplate(s, "Two");
  assert.equal(s.lastTemplateId, before);
  assert.equal(activeTemplate(s).id, before);
});

check("activeTemplate follows lastTemplateId, falls back to first", () => {
  const s = migrateState(v1);
  createTemplate(s, "Two");
  setSiteMemory(s, null, s.templates[1].id); // manual choice moves last-used
  assert.equal(activeTemplate(s).id, s.templates[1].id);
  s.lastTemplateId = "nope";
  assert.equal(activeTemplate(s).id, s.templates[0].id);
});

check("site keys: plain origin for normal hosts", () => {
  assert.equal(siteKeyFor("https://careers.example.com/apply?x=1"), "https://careers.example.com");
});

check("site keys: company slug on multi-tenant ATS hosts", () => {
  assert.equal(
    siteKeyFor("https://boards.greenhouse.io/companya/jobs/123"),
    "https://boards.greenhouse.io/companya"
  );
  assert.equal(
    siteKeyFor("https://jobs.lever.co/companyb/456"),
    "https://jobs.lever.co/companyb"
  );
  assert.equal(
    siteKeyFor("https://jobs.ashbyhq.com/ambrook/4b5ec581/application"),
    "https://jobs.ashbyhq.com/ambrook"
  );
  assert.notEqual(
    siteKeyFor("https://boards.greenhouse.io/companya/jobs/1"),
    siteKeyFor("https://boards.greenhouse.io/companyb/jobs/1")
  );
});

check("site keys: invalid url returns null, no throw", () => {
  assert.equal(siteKeyFor("chrome://extensions"), "chrome://extensions");
  assert.equal(siteKeyFor(""), null);
  assert.equal(siteKeyFor(undefined), null);
});

check("mergeDefaults adds missing shipped fields without touching values or custom fields", () => {
  const s = migrateState(v1);
  const t = s.templates[0];
  assert.equal(s.defaultsVersion, DEFAULTS_VERSION);
  for (const d of DEFAULT_FIELDS) assert.ok(t.fields.some((f) => f.key === d.key), "missing default " + d.key);
  assert.equal(t.fields.find((f) => f.key === "ssn").value, "123"); // custom field kept
  assert.equal(t.fields.find((f) => f.key === "ssn").sensitive, true);
  assert.equal(t.fields.find((f) => f.key === "github").value, ""); // new fields arrive empty
  assert.ok(t.fields.find((f) => f.key === "email").aliases.includes("email address")); // new aliases merged
});

check("mergeDefaults runs once: a current-version state is left exactly as stored", () => {
  const s = migrateState(v1);
  s.templates[0].fields = s.templates[0].fields.filter((f) => f.key !== "github"); // user removed a field
  const again = migrateState(structuredClone(s));
  assert.equal(again.templates[0].fields.some((f) => f.key === "github"), false);
});

check("mergeDefaults is idempotent", () => {
  const t = { fields: structuredClone(v1.fields) };
  const once = JSON.stringify(mergeDefaults(t).fields);
  assert.equal(JSON.stringify(mergeDefaults(t).fields), once);
});

if (failures) {
  console.error(`\n${failures} failing`);
  process.exit(1);
}
console.log("\nall storage-migrate tests passed");
