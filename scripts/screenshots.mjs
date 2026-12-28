// Regenerates the Chrome Web Store images in docs/store-assets/ from the real
// extension:  node scripts/screenshots.mjs
// Uses the made-up benchmark persona and a self-authored demo form (no third
// party's page or branding appears in a store image).
import path from "node:path";
import os from "node:os";
import fs from "node:fs";
import http from "node:http";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { EXTENSION_VALUES } from "../tests/real-forms/persona.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "docs", "store-assets");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const base = path.join(os.homedir(), ".cache", "puppeteer", "chrome");
const exe = process.env.CHROME_PATH || path.join(base, fs.readdirSync(base).sort().reverse()[0], "chrome-win64", "chrome.exe");

const server = http.createServer((req, res) => {
  res.setHeader("content-type", "text/html; charset=utf-8");
  res.end(fs.readFileSync(path.join(OUT, "demo-form.html")));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const formUrl = `http://127.0.0.1:${server.address().port}/apply`;

const browser = await puppeteer.launch({
  executablePath: exe,
  headless: true,
  args: [`--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`, "--no-first-run"],
  defaultViewport: { width: 1280, height: 800 },
});
const mgr = await browser.newPage();
await mgr.goto("chrome://extensions");
await sleep(800);
const id = await mgr.evaluate(() => document.querySelector("extensions-manager").shadowRoot.querySelector("extensions-item-list").shadowRoot.querySelector("extensions-item").id);
await mgr.close();

// 1 + 3: options page
const opt = await browser.newPage();
await opt.goto(`chrome-extension://${id}/src/options.html`);
await opt.waitForSelector("#fields .field");
await opt.evaluate((vals) => {
  for (const node of document.querySelectorAll("#fields .field")) {
    const v = vals[node.dataset.key];
    if (v) node.querySelector(".f-value").value = v;
  }
  document.querySelector("#save").click();
}, EXTENSION_VALUES);
await sleep(3000); // let the "saved" flash clear
await opt.evaluate(() => window.scrollTo(0, 0));
await opt.screenshot({ path: path.join(OUT, "screenshot-1-answers.png") });
await opt.evaluate(() => {
  const f = [...document.querySelectorAll("#fields .field")].find((n) => n.dataset.key === "workAuthorization");
  window.scrollTo(0, f.getBoundingClientRect().top + window.scrollY - 150);
});
await sleep(300);
await opt.screenshot({ path: path.join(OUT, "screenshot-3-more-answers.png") });

// 2: a filled form with the popup over it
const page = await browser.newPage();
await page.goto(formUrl);
await page.bringToFront();
const tab = await opt.evaluate(async (u) => {
  const t = (await chrome.tabs.query({})).find((x) => x.url === u);
  return { id: t.id, url: t.url };
}, formUrl);
const pop = await browser.newPage();
await pop.setViewport({ width: 280, height: 620, deviceScaleFactor: 2 });
await pop.evaluateOnNewDocument((t) => {
  const real = chrome.tabs.query.bind(chrome.tabs);
  chrome.tabs.query = async (q) => (q && q.active ? [t] : real(q));
}, tab);
await pop.goto(`chrome-extension://${id}/src/popup.html`);
await pop.waitForFunction(() => /Filled \d+ field/.test(document.querySelector("#status").textContent), { timeout: 30000 });
await sleep(300);
const card = await pop.$("body");
const popupPng = await card.screenshot({ encoding: "base64" });
const popupBox = await card.boundingBox();
const formPng = await page.screenshot({ encoding: "base64" });
const comp = await browser.newPage();
await comp.setViewport({ width: 1280, height: 800 });
await comp.setContent(`<body style="margin:0;position:relative;width:1280px;height:800px;overflow:hidden">
  <img src="data:image/png;base64,${formPng}" style="position:absolute;inset:0;width:1280px;height:800px">
  <img src="data:image/png;base64,${popupPng}" style="position:absolute;top:14px;right:36px;width:${popupBox.width}px;border-radius:10px;box-shadow:0 18px 50px rgba(20,20,30,.28),0 0 0 1px rgba(20,20,30,.10)">
</body>`);
await sleep(300);
await comp.screenshot({ path: path.join(OUT, "screenshot-2-filled-form.png") });

// small promo tile 440x280
const icon = fs.readFileSync(path.join(ROOT, "src/icons/icon-128.png")).toString("base64");
const font = fs.readFileSync(path.join(ROOT, "src/fonts/geist-latin.woff2")).toString("base64");
const tile = await browser.newPage();
await tile.setViewport({ width: 440, height: 280 });
await tile.setContent(`<style>
  @font-face { font-family: Geist; font-weight: 100 900; src: url(data:font/woff2;base64,${font}) format("woff2"); }
  body { margin:0; width:440px; height:280px; background:#f4f0e6; color:#1b1a16; font-family:Geist,sans-serif; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:10px; }
  img { width:84px; height:84px; }
  h1 { margin:6px 0 0; font-size:38px; font-weight:650; letter-spacing:-0.8px; }
  p { margin:0; font-size:16px; color:#3c3a31; }
  i { display:block; width:44px; height:3px; background:#b07d2b; border-radius:2px; margin-top:6px; }
</style><img src="data:image/png;base64,${icon}"><h1>AutoPhil</h1><p>Job applications, filled in one click.</p><i></i>`);
await sleep(400);
await tile.screenshot({ path: path.join(OUT, "promo-small-440x280.png") });

await browser.close();
server.close();
for (const f of fs.readdirSync(OUT).filter((x) => x.endsWith(".png"))) console.log(f, fs.statSync(path.join(OUT, f)).size);
