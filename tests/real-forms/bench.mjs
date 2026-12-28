// Real-form benchmark: replay each saved form offline, fill it with the
// extension exactly as the popup does (scan -> gate -> fill, every frame,
// page main world), then grade every labeled field against truth.json.
//   node tests/real-forms/bench.mjs [ids|ats...] [--augment] [--verbose] [--jobs=N]
// --augment lets requests the archive lacks (typeahead lookups a new fill
// path triggers) reach the network once and saves them; default is offline.
import fs from "node:fs";
import path from "node:path";
import { launch, loadIndex, replayFrom, settle, pickForms, HERE, sleep, withTimeout } from "./lib.mjs";
import { extractFields, waitReady } from "./extract.mjs";
import { ORACLE, EXTENSION_VALUES } from "./persona.mjs";
import { fillForms } from "../../src/fill.js";
import { EQUIVALENCES, THRESHOLD, evaluateGate } from "../../src/match.js";
import { DEFAULT_FIELDS } from "../../src/storage.js";

const argv = process.argv.slice(2);
const augment = argv.includes("--augment");
const verbose = argv.includes("--verbose");
const jobs = Number((argv.find((a) => a.startsWith("--jobs=")) || "--jobs=4").split("=")[1]);
const forms = pickForms(argv);
const truth = JSON.parse(fs.readFileSync(path.join(HERE, "truth.json"), "utf8"));

const fields = structuredClone(DEFAULT_FIELDS).map((f) => ({ ...f, value: EXTENSION_VALUES[f.key] ?? "" }));
const profile = { fields, fillNonEmpty: false };

function grade(t, before, after) {
  const b = before ? before.state : "";
  const a = after ? after.state : "";
  if (t.category === "file" || t.category === "skip") return "excluded";
  if (t.category === "none") return a === b ? "left" : "wrongfill";
  const ok = ORACLE[t.category];
  if (!a) return "missed";
  const parts = t.kind === "multi" ? a.split("; ") : [a];
  return parts.every((p) => ok(p)) ? "right" : "wrong";
}

async function runForm(browser, f) {
  const page = await browser.newPage();
  const index = loadIndex(f.id);
  const { misses, flush } = await replayFrom(page, index, { augment });
  const out = { id: f.id, ats: f.ats, rows: [], error: null };
  try {
    await page.goto(index.finalUrl || f.url, { waitUntil: "domcontentloaded", timeout: 60000 });
    await waitReady(page, f.ats);
    await settle(page, 1000);
    const before = await page.evaluate(extractFields, f.ats);
    // popup round 1: scan every frame, gate once
    const frames = page.frames();
    const scans = await Promise.all(frames.map((fr) => fr.evaluate(fillForms, { __scanOnly: true }, EQUIVALENCES, THRESHOLD).catch(() => null)));
    const gate = evaluateGate(scans.flatMap((s) => (s && s.descriptors) || []), fields, {});
    out.gate = gate.fillWorthy;
    const t0 = Date.now();
    if (gate.fillWorthy) {
      // popup round 2: fill every frame
      const res = await withTimeout(
        Promise.all(frames.map((fr) => fr.evaluate(fillForms, profile, EQUIVALENCES, THRESHOLD).catch((e) => ({ error: String(e) })))),
        120000,
        "fill"
      );
      out.reported = res.flatMap((r) => (r && r.filled) || []).length;
    }
    out.ms = Date.now() - t0;
    await sleep(1200);
    const after = await page.evaluate(extractFields, f.ats);
    const bMap = new Map(before.map((x) => [x.key, x]));
    const aMap = new Map(after.map((x) => [x.key, x]));
    for (const t of truth[f.id]) {
      const a = aMap.get(t.key);
      out.rows.push({ key: t.key, category: t.category, kind: t.kind, question: t.question, state: a ? a.state : "", result: grade(t, bMap.get(t.key), a) });
    }
    if (augment) await withTimeout(flush(), 30000, "flush").catch(() => {});
    out.misses = misses.filter((m) => !/captcha|linkedin\.com\/li|favicon|sentry|analytics|gtm|google-analytics/.test(m));
  } catch (e) {
    out.error = e.message;
    for (const t of truth[f.id]) out.rows.push({ key: t.key, category: t.category, kind: t.kind, question: t.question, state: "", result: t.category === "none" ? "left" : ["file", "skip"].includes(t.category) ? "excluded" : "missed" });
  }
  await withTimeout(page.close(), 10000).catch(() => {});
  return out;
}

const queue = [...forms];
const results = [];
await Promise.all(
  Array.from({ length: Math.min(jobs, queue.length) }, async () => {
    const browser = await launch();
    while (queue.length) {
      const f = queue.shift();
      results.push(await runForm(browser, f));
    }
    await browser.close();
  })
);
results.sort((a, b) => forms.findIndex((f) => f.id === a.id) - forms.findIndex((f) => f.id === b.id));

const tally = (rows) => {
  const c = { right: 0, wrong: 0, missed: 0, wrongfill: 0, left: 0, excluded: 0 };
  for (const r of rows) c[r.result]++;
  c.answerable = c.right + c.wrong + c.missed;
  c.score = c.answerable + c.wrongfill ? c.right / (c.answerable + c.wrongfill) : 1;
  return c;
};
const pct = (x) => (100 * x).toFixed(1) + "%";
console.log("form            right/answerable  wrong missed wrongfill  score   fill-ms");
for (const r of results) {
  const c = tally(r.rows);
  console.log(
    r.id.padEnd(16) + (c.right + "/" + c.answerable).padEnd(18) + String(c.wrong).padEnd(6) + String(c.missed).padEnd(7) + String(c.wrongfill).padEnd(11) + pct(c.score).padEnd(8) + (r.ms ?? "") + (r.error ? "  ERROR " + r.error : "") + (r.gate === false ? "  GATE-BLOCKED" : "")
  );
  if (verbose) for (const row of r.rows) if (["wrong", "missed", "wrongfill"].includes(row.result)) console.log("    " + row.result.padEnd(10) + row.category.padEnd(14) + row.question.slice(0, 70) + (row.state ? "  => " + row.state.slice(0, 40) : ""));
  if (r.misses && r.misses.length && verbose) console.log("    offline misses:", r.misses.slice(0, 4));
}
const all = results.flatMap((r) => r.rows);
const byAts = {};
for (const r of results) (byAts[r.ats] ||= []).push(...r.rows);
console.log("");
for (const [ats, rows] of Object.entries(byAts)) {
  const c = tally(rows);
  console.log(ats.padEnd(16) + (c.right + "/" + c.answerable).padEnd(18) + String(c.wrong).padEnd(6) + String(c.missed).padEnd(7) + String(c.wrongfill).padEnd(11) + pct(c.score));
}
const c = tally(all);
console.log("TOTAL".padEnd(16) + (c.right + "/" + c.answerable).padEnd(18) + String(c.wrong).padEnd(6) + String(c.missed).padEnd(7) + String(c.wrongfill).padEnd(11) + pct(c.score));
console.log(`\nScore = right / (answerable + wrong fills on fields that should stay untouched). Left untouched correctly: ${c.left}. Excluded (uploads, ambiguous): ${c.excluded}.`);
const byCat = {};
for (const r of all) if (!["left", "excluded"].includes(r.result)) ((byCat[r.category] ||= { right: 0, n: 0 }).n++, r.result === "right" && byCat[r.category].right++);
console.log("by category: " + Object.entries(byCat).sort((a, b) => a[1].right / a[1].n - b[1].right / b[1].n).map(([k, v]) => `${k} ${v.right}/${v.n}`).join(", "));
fs.mkdirSync(path.join(HERE, "results"), { recursive: true });
const named = argv.some((a) => !a.startsWith("--"));
if (!named) fs.writeFileSync(path.join(HERE, "results", (argv.find((a) => a.startsWith("--set=")) || "").slice(6) ? (argv.find((a) => a.startsWith("--set=")) || "").slice(6) + ".json" : argv.includes("--holdout") ? "holdout.json" : argv.includes("--all") ? "all.json" : "latest.json"), JSON.stringify({ at: new Date().toISOString(), total: c, results }, null, 1));
