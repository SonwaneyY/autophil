// End-to-end smoke of the real, unpacked extension (not just the injected
// engine): options page -> storage -> popup auto-fill -> undo, on a saved
// real form replayed offline.   node tests/real-forms/e2e.mjs [form-id]
//
// The popup is opened as a tab, so chrome.tabs.query is shimmed to hand it the
// form tab — the one thing a toolbar click would otherwise supply. Everything
// else (storage, gate, chrome.scripting injection, results UI) is the shipped code.
import path from "node:path";
import os from "node:os";
import fs from "node:fs";
import puppeteer from "puppeteer-core";
import { loadIndex, replayFrom, FORMS, HERE, sleep } from "./lib.mjs";
import { extractFields, waitReady } from "./extract.mjs";
import { EXTENSION_VALUES } from "./persona.mjs";

const ext = path.resolve(HERE, "../..", process.argv.includes("--dist") ? "dist/unpacked" : ".");
const form = FORMS.find((f) => f.id === (process.argv.slice(2).find((a) => !a.startsWith("--")) || "gh-vercel"));
const base = path.join(os.homedir(), ".cache", "puppeteer", "chrome");
const exe = process.env.CHROME_PATH || path.join(base, fs.readdirSync(base).sort().reverse()[0], "chrome-win64", "chrome.exe");
const browser = await puppeteer.launch({
  executablePath: exe,
  headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--no-first-run"],
  defaultViewport: { width: 1280, height: 1400 },
});
const checks = [];
const check = (name, ok, detail = "") => {
  checks.push(ok);
  console.log((ok ? "ok   " : "FAIL ") + name + (detail ? "  — " + detail : ""));
};
try {
  // extension id
  const mgr = await browser.newPage();
  await mgr.goto("chrome://extensions");
  await sleep(800);
  const id = await mgr.evaluate(() => document.querySelector("extensions-manager").shadowRoot.querySelector("extensions-item-list").shadowRoot.querySelector("extensions-item").id);
  check("extension loads", /^[a-p]{32}$/.test(id), id);

  // options: fresh install renders every default answer, save persists
  const opt = await browser.newPage();
  const errors = [];
  opt.on("pageerror", (e) => errors.push(String(e)));
  await opt.goto(`chrome-extension://${id}/src/options.html`);
  await opt.waitForSelector("#fields .field");
  const n = await opt.evaluate(() => document.querySelectorAll("#fields .field").length);
  check("options page renders default answers", n >= 30, n + " answers");
  await opt.evaluate((vals) => {
    for (const node of document.querySelectorAll("#fields .field")) {
      const v = vals[node.dataset.key];
      if (v) node.querySelector(".f-value").value = v;
    }
    document.querySelector("#save").click();
  }, EXTENSION_VALUES);
  await sleep(500);
  const stored = await opt.evaluate(async () => (await chrome.storage.local.get("quickfill_profile")).quickfill_profile);
  const t = stored.templates[0];
  check("save writes the template to chrome.storage.local", t.fields.find((f) => f.key === "email").value === EXTENSION_VALUES.email);
  check("field metadata survives the editor round-trip", t.fields.find((f) => f.key === "workAuthorization").countryScoped === true && Array.isArray(t.fields.find((f) => f.key === "fullName").excludes) && t.fields.find((f) => f.key === "sponsorship").kind === "boolean");
  check("options page has no script errors", errors.length === 0, errors.join("; "));

  // the real form, offline
  const page = await browser.newPage();
  await replayFrom(page, loadIndex(form.id));
  await page.goto(loadIndex(form.id).finalUrl || form.url, { waitUntil: "domcontentloaded" });
  await waitReady(page, form.ats);
  await sleep(1500);
  await page.bringToFront();
  const tabInfo = await opt.evaluate(async (u) => {
    const tabs = await chrome.tabs.query({});
    const tab = tabs.find((x) => x.url && x.url.split("#")[0] === u);
    return tab && { id: tab.id, url: tab.url };
  }, page.url().split("#")[0]);
  check("form tab visible to the extension", !!tabInfo);

  // popup: opening it IS the fill
  const pop = await browser.newPage();
  const perr = [];
  pop.on("pageerror", (e) => perr.push(String(e)));
  await pop.evaluateOnNewDocument((tab) => {
    const real = chrome.tabs.query.bind(chrome.tabs);
    chrome.tabs.query = async (q) => (q && q.active ? [tab] : real(q));
  }, tabInfo);
  await pop.goto(`chrome-extension://${id}/src/popup.html`);
  await pop.waitForFunction(() => /Filled \d+ field|doesn|Couldn|No fields/.test(document.querySelector("#status").textContent), { timeout: 60000 });
  const status = await pop.evaluate(() => document.querySelector("#status").textContent);
  const rows = await pop.evaluate(() => document.querySelectorAll("#results li").length);
  check("popup auto-fills on open", /Filled \d+ field/.test(status) && rows > 5, status);
  const after = await page.evaluate(extractFields, form.ats);
  const get = (q) => (after.find((x) => x.question === q) || {}).state;
  check("values landed in the page", get("Email") === EXTENSION_VALUES.email || get("Email") === undefined, `Email="${get("Email")}"`);
  const filledCount = after.filter((x) => x.state).length;

  // undo
  const undoEnabled = await pop.evaluate(() => !document.querySelector("#undo").disabled);
  await pop.evaluate(() => document.querySelector("#undo").click());
  await sleep(1200);
  const undone = await page.evaluate(extractFields, form.ats);
  const still = undone.filter((x) => x.state).length;
  check("undo clears the undoable fields", undoEnabled && still < filledCount, `${filledCount} filled -> ${still} after undo (dropdown widgets are marked no-undo)`);
  check("popup has no script errors", perr.length === 0, perr.join("; "));
} catch (e) {
  check("run completed", false, e.message);
}
await browser.close();
console.log(checks.every(Boolean) ? "\nE2E PASS" : "\nE2E FAIL");
process.exit(checks.every(Boolean) ? 0 : 1);
