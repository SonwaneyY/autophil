// Shared rig for the real-form benchmark: browser launch, the on-disk archive
// (content-addressed response bodies + one request index per form), and
// record / replay wiring. Replay is strictly offline unless `augment` is set.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ARCHIVE = path.join(HERE, "archive");
export const BLOBS = path.join(ARCHIVE, "blobs");
export const FORMS = JSON.parse(fs.readFileSync(path.join(HERE, "forms.json"), "utf8"));

const sha = (buf) => crypto.createHash("sha1").update(buf).digest("hex");
// Everything a page needs to run; pixels and fonts are skipped to keep the archive small.
const SKIP_TYPES = new Set(["image", "font", "media"]);
const SAVE_TYPES = { has: (t) => !SKIP_TYPES.has(t) };
const DROP_HEADERS = new Set(["content-encoding", "content-length", "transfer-encoding", "connection", "keep-alive"]);

function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const base = path.join(os.homedir(), ".cache", "puppeteer", "chrome");
  if (fs.existsSync(base)) {
    for (const v of fs.readdirSync(base).sort().reverse()) {
      for (const rel of ["chrome-win64/chrome.exe", "chrome-linux64/chrome", "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"]) {
        const p = path.join(base, v, rel);
        if (fs.existsSync(p)) return p;
      }
    }
  }
  for (const p of ["C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome"]) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error("No Chrome found. Set CHROME_PATH.");
}

export async function launch() {
  return puppeteer.launch({
    executablePath: chromePath(),
    headless: true,
    protocolTimeout: 240000,
    args: ["--no-first-run", "--disable-extensions", "--window-size=1280,1600"],
    defaultViewport: { width: 1280, height: 1600 },
  });
}

const keyOf = (method, url, post) => method + " " + url + (post ? " #" + sha(post) : "");
const loose = (method, url) => method + " " + url.split(/[?#]/)[0];

export function indexPath(id) {
  return path.join(ARCHIVE, id + ".json");
}

export function loadIndex(id) {
  const p = indexPath(id);
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : { id, entries: {} };
}

function saveIndex(index) {
  fs.mkdirSync(ARCHIVE, { recursive: true });
  fs.writeFileSync(indexPath(index.id), JSON.stringify(index, null, 1));
}

// Record every text-ish response the page receives into `index`.
export function recordInto(page, index) {
  fs.mkdirSync(BLOBS, { recursive: true });
  const pending = [];
  page.on("response", (res) => {
    const req = res.request();
    if (!SAVE_TYPES.has(req.resourceType())) return;
    if (!/^https?:/.test(req.url())) return;
    pending.push(
      (async () => {
        const status = res.status();
        if (status === 304) return; // a cache revalidation carries no body to replay
        const headers = {};
        for (const [k, v] of Object.entries(res.headers())) if (!DROP_HEADERS.has(k)) headers[k] = v;
        let blob = null;
        if (status < 300 || status >= 400) {
          try {
            const buf = await withTimeout(res.buffer(), 15000);
            blob = sha(buf);
            const bp = path.join(BLOBS, blob);
            if (!fs.existsSync(bp)) fs.writeFileSync(bp, buf);
          } catch {
            return; // body unavailable (preflight, aborted) — not replayable
          }
        }
        index.entries[keyOf(req.method(), req.url(), req.postData())] = { status, headers, blob };
      })()
    );
  });
  return async () => {
    await Promise.allSettled(pending);
    saveIndex(index);
  };
}

// What --augment may send to the live site: reads only. Forms such as Ashby
// auto-save every field to their server as it is filled (ApiSetFormValue);
// test data must never be posted to a real employer's ATS, so any other
// non-GET request is refused even in augment mode.
const READ_ONLY_POST = /[?&]op=ApiAutocompleteGeoLocation\b/;
const TRACKER = /google-analytics|doubleclick|snowplow|linkedin\.com|captcha|sentry|googletagmanager|segment\.|datadog/;
const mayGoLive = (req) =>
  !TRACKER.test(req.url()) && (req.method() === "GET" || (req.method() === "POST" && READ_ONLY_POST.test(req.url())));

// Serve every request from the archive. Misses abort (offline) unless
// `augment` — then they go to the network and are recorded for next time.
export async function replayFrom(page, index, { augment = false } = {}) {
  const looseMap = new Map();
  for (const k of Object.keys(index.entries)) {
    const [method, url] = k.split(" ");
    looseMap.set(loose(method, url), k);
  }
  const misses = [];
  let flush = async () => {};
  if (augment) flush = recordInto(page, index);
  await page.setCacheEnabled(false);
  await page.setBypassServiceWorker(true);
  await page.setRequestInterception(true);
  page.on("request", (req) => {
    const url = req.url();
    if (!/^https?:/.test(url)) return req.continue();
    const method = req.method();
    const exact = keyOf(method, url, req.postData());
    // A lookup POST (typeahead search) must match its exact body — serving
    // the answer to a different query would hand the page wrong suggestions.
    // Loose (query-string-blind) matching exists for cache-busted assets and
    // for write calls whose reply never varies. A data lookup — any GET the
    // page's code makes, or a typeahead POST — must match exactly: serving
    // the answer to a different query hands the page wrong suggestions.
    const type = req.resourceType();
    const lookup = method === "POST" ? READ_ONLY_POST.test(url) : type === "xhr" || type === "fetch";
    const hit = index.entries[exact] || (lookup ? null : index.entries[looseMap.get(loose(method, url))]);
    if (hit) {
      // Only the headers a page needs to run; multi-line values (report-to,
      // set-cookie) are rejected by the protocol.
      const headers = {};
      for (const [k, v] of Object.entries(hit.headers)) {
        if ((k === "content-type" || k === "location" || k.startsWith("access-control-")) && !/[\r\n]/.test(v)) headers[k] = v;
      }
      return req
        .respond({
          status: hit.status,
          headers,
          body: hit.blob ? fs.readFileSync(path.join(BLOBS, hit.blob)) : "",
        })
        .catch(() => {});
    }
    if (augment && SAVE_TYPES.has(req.resourceType()) && mayGoLive(req)) return req.continue();
    if (SAVE_TYPES.has(req.resourceType())) misses.push(method + " " + url.slice(0, 140));
    return req.abort().catch(() => {});
  });
  return { misses, flush };
}

export const withTimeout = (p, ms, what = "step") =>
  Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(what + " timed out")), ms))]);

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function settle(page, ms = 2500) {
  try {
    await page.waitForNetworkIdle({ idleTime: 800, timeout: 20000 });
  } catch {}
  await sleep(ms);
}

// Default: the 30-form main set. --holdout: forms recorded after the
// extension was tuned, never used to debug it. Named ids/ATSs pick from both.
export function pickForms(argv) {
  const want = argv.filter((a) => !a.startsWith("--"));
  if (want.length) return FORMS.filter((f) => want.some((w) => f.id.includes(w) || f.ats === w));
  const named = (argv.find((a) => a.startsWith("--set=")) || "").slice(6);
  const set = named || (argv.includes("--holdout") ? "holdout" : argv.includes("--all") ? null : "main");
  return FORMS.filter((f) => !set || (f.set || "main") === set);
}
