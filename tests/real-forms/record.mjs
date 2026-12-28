// Save live application forms into the local archive.
//   node tests/real-forms/record.mjs            (all forms in forms.json)
//   node tests/real-forms/record.mjs gh-vercel  (one)
import fs from "node:fs";
import path from "node:path";
import { launch, recordInto, settle, pickForms, HERE, sleep, withTimeout, indexPath } from "./lib.mjs";

const force = process.argv.includes("--force");
const forms = pickForms(process.argv.slice(2)).filter((f) => force || !fs.existsSync(indexPath(f.id)));
const browser = await launch();
fs.mkdirSync(path.join(HERE, "shots"), { recursive: true });
for (const f of forms) {
  const page = await browser.newPage();
  const index = { id: f.id, ats: f.ats, url: f.url, recordedAt: new Date().toISOString(), entries: {} };
  const flush = recordInto(page, index);
  try {
    await page.goto(f.url, { waitUntil: "domcontentloaded", timeout: 60000 });
    await settle(page);
    await withTimeout(page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)), 10000, "scroll");
    await settle(page, 1500);
    index.finalUrl = page.url();
    const n = await withTimeout(page.evaluate(() => document.querySelectorAll("input, textarea, select").length), 10000, "count");
    await withTimeout(flush(), 30000, "flush");
    await withTimeout(page.screenshot({ path: path.join(HERE, "shots", f.id + ".png"), fullPage: true }), 20000, "shot").catch(() => {});
    console.log(f.id, "controls:", n, "responses:", Object.keys(index.entries).length, index.finalUrl === f.url ? "" : "-> " + index.finalUrl);
  } catch (e) {
    console.log(f.id, "FAILED", e.message);
  }
  await withTimeout(page.close(), 10000, "close").catch(() => {});
  await sleep(500);
}
await browser.close();
