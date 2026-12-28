// Print every question each saved form asks (offline). Used to hand-label
// questions into tests/real-forms/labels.json.
import fs from "node:fs";
import path from "node:path";
import { launch, loadIndex, replayFrom, settle, pickForms, HERE } from "./lib.mjs";
import { extractFields, waitReady } from "./extract.mjs";
const CSS_escape = (id) => id.replace(/^(\d)/, "\\3$1 ").replace(/([^\w\s\\-])/g, "\\$1");
const forms = pickForms(process.argv.slice(2));
const browser = await launch();
const dumpFile = path.join(HERE, "fields-dump.json");
const all = fs.existsSync(dumpFile) ? JSON.parse(fs.readFileSync(dumpFile, "utf8")) : {}; // merge: re-dumping some forms keeps the rest
for (const f of forms) {
  const page = await browser.newPage();
  const index = loadIndex(f.id);
  await replayFrom(page, index);
  await page.goto(index.finalUrl || f.url, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
  await waitReady(page, f.ats).catch(() => {});
  await settle(page, 1000);
  all[f.id] = await page.evaluate(extractFields, f.ats);
  if (f.ats === "greenhouse") {
    // react-select renders options only while open: open each one with the
    // keyboard, read the menu, close it. Labeling aid only.
    for (const fld of all[f.id].filter((x) => x.kind === "choice" && !x.options.length)) {
      const sel = "#" + CSS_escape(fld.key);
      try {
        await page.focus(sel);
        await page.keyboard.press("ArrowDown");
        await new Promise((r) => setTimeout(r, 250));
        fld.options = await page.evaluate(() => [...document.querySelectorAll(".select__menu .select__option")].map((o) => o.textContent.trim()));
        await page.keyboard.press("Escape");
      } catch {}
    }
  }
  console.log(f.id, all[f.id].length);
  await page.close();
}
await browser.close();
fs.writeFileSync(dumpFile, JSON.stringify(all, null, 1));
