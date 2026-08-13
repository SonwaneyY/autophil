// Popup flow (U6): opening the popup IS the fill action (KTD7), gated on the
// page actually looking like an application form (KTD8). Two injection rounds:
// a scan returns field descriptors from every frame, the popup evaluates the
// gate and picks ONE template (KTD5), then the fill runs with it. The popup
// closes the instant the page is focused, so on open it first re-discovers any
// fill that already ran this page load instead of re-running it.

import {
  loadState,
  saveState,
  selectTemplate,
  setSiteMemory,
  siteKeyFor,
} from "./storage.js";
import { fillForms, restoreForms, getFillState } from "./fill.js";
import { EQUIVALENCES, THRESHOLD, evaluateGate } from "./match.js";

const $ = (sel) => document.querySelector(sel);

let state = null;
let tab = null;
let siteKey = null;
let currentTemplate = null;
let fillRanOnPage = false;

async function activeTab() {
  const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
  return t;
}

function exec(func, args = []) {
  return chrome.scripting.executeScript({
    target: { tabId: tab.id, allFrames: true },
    world: "MAIN",
    func,
    args,
  });
}

function setStatus(msg) {
  $("#status").textContent = msg;
}

function setBusy(busy) {
  $("#fill").disabled = busy;
  $("#undo").disabled = busy || !$("#undo").dataset.enabled;
  $("#templateSwitch").disabled = busy;
}

function setUndoEnabled(on) {
  $("#undo").dataset.enabled = on ? "1" : "";
  $("#undo").disabled = !on;
}

function confidenceLabel(score) {
  if (score >= 85) return "high";
  if (score >= 60) return "med";
  return "low";
}

function renderResults(filled, skipped, { rediscovered = false } = {}) {
  const list = $("#results");
  list.innerHTML = "";
  for (const f of filled) {
    const li = document.createElement("li");
    const conf = confidenceLabel(f.score);
    li.innerHTML =
      `<span class="dot ${conf}"></span>` +
      `<span class="label"></span>` +
      `<span class="value"></span>`;
    li.querySelector(".label").textContent = f.label;
    li.querySelector(".value").textContent = f.value;
    if (f.undoable === false) {
      const badge = document.createElement("span");
      badge.className = "no-undo";
      badge.title = "This widget can't be restored by Undo";
      badge.textContent = "no undo";
      li.querySelector(".value").after(badge);
      li.classList.add("has-badge");
    }
    list.appendChild(li);
  }
  if (!filled.length) {
    setStatus("No fields on this page matched your answers.");
  } else if (rediscovered) {
    setStatus(`Filled ${filled.length} field${filled.length === 1 ? "" : "s"} earlier on this page.`);
  } else {
    setStatus(
      `Filled ${filled.length} field${filled.length === 1 ? "" : "s"}${skipped ? `. ${skipped} left for you` : ""}.`
    );
  }
}

function renderTemplateBar() {
  const row = $("#templateRow");
  const sel = $("#templateSwitch");
  sel.innerHTML = "";
  for (const t of state.templates) {
    const opt = document.createElement("option");
    opt.value = t.id;
    opt.textContent = t.name;
    sel.appendChild(opt);
  }
  sel.value = currentTemplate.id;
  row.hidden = false;
}

async function runFill(template) {
  setBusy(true);
  setStatus("Filling…");
  try {
    const res = await exec(fillForms, [
      { fields: template.fields, fillNonEmpty: template.fillNonEmpty },
      EQUIVALENCES,
      THRESHOLD,
    ]);
    const filled = res.flatMap((r) => r.result?.filled || []);
    const skipped = res.reduce((a, r) => a + (r.result?.skipped || 0), 0);
    fillRanOnPage = fillRanOnPage || filled.length > 0;
    renderResults(filled, skipped);
    setUndoEnabled(filled.some((f) => f.undoable !== false));
    $("#fill").textContent = "Fill again";
  } catch (e) {
    setStatus("Couldn’t fill this page. Try reloading it, then fill again.");
  } finally {
    setBusy(false);
  }
}

async function runUndo() {
  setBusy(true);
  try {
    const res = await exec(restoreForms);
    const restored = res.reduce((a, r) => a + (r.result?.restored || 0), 0);
    setStatus(`Cleared ${restored} filled field${restored === 1 ? "" : "s"}.`);
    $("#results").innerHTML = "";
    setUndoEnabled(false);
    fillRanOnPage = false;
  } catch (e) {
    setStatus("Couldn’t undo. Reload the page to clear the fields.");
  } finally {
    setBusy(false);
  }
}

// Switching templates: undo the current fill, refill with the chosen template
// (fill wins over undo for non-undoable widgets — no mixed-template state),
// then remember the choice for this site.
async function onTemplateSwitch() {
  const id = $("#templateSwitch").value;
  const chosen = state.templates.find((t) => t.id === id);
  if (!chosen) return;
  currentTemplate = chosen;
  setSiteMemory(state, siteKey, id);
  await saveState(state);
  if (fillRanOnPage) {
    setBusy(true);
    try {
      await exec(restoreForms);
    } catch (e) {
      /* restore is best-effort before refill */
    }
    await runFill(chosen);
  } else {
    setStatus(`Template “${chosen.name}” selected.`);
  }
}

function showEmptyState() {
  $("#actions").hidden = true;
  $("#templateRow").hidden = true;
  setStatus("No saved answers yet. Add your answers to start filling forms.");
  $("#options").classList.add("cta");
}

async function init() {
  $("#fill").addEventListener("click", () => runFill(currentTemplate));
  $("#undo").addEventListener("click", runUndo);
  $("#options").addEventListener("click", () => chrome.runtime.openOptionsPage());
  $("#templateSwitch").addEventListener("change", onTemplateSwitch);

  tab = await activeTab();
  state = await loadState();

  const anyValues = state.templates.some((t) => t.fields.some((f) => f.value));
  if (!anyValues) return showEmptyState(); // R8: no injection attempt at all

  siteKey = tab?.url ? siteKeyFor(tab.url) : null;
  currentTemplate = selectTemplate(state, siteKey);
  renderTemplateBar();

  if (!tab?.id || !/^(https?|file):/.test(tab.url || "")) {
    setStatus("Open a web page to fill first.");
    return;
  }

  try {
    // Controls stay disabled until init settles: a Fill click or template
    // switch during the probe/scan rounds would start a second fillForms
    // concurrent with round 2, violating serial-within-frame (KTD3).
    setBusy(true);
    // Round 0: does this page already carry a fill from this page load?
    const probes = await exec(getFillState);
    const ran = probes.some((r) => r.result?.ran);
    const undone = probes.some((r) => r.result?.undone);
    if (ran) {
      const results = probes.flatMap((r) => r.result?.results || []);
      fillRanOnPage = true;
      renderResults(results, 0, { rediscovered: true });
      setUndoEnabled(probes.some((r) => r.result?.hasUndo));
      $("#fill").textContent = "Fill again";
      return;
    }
    if (undone) {
      setStatus("Fill undone on this page. Use Fill to run it again.");
      return;
    }

    // Round 1: scan + gate (KTD8). Below the gate nothing is written.
    const scans = await exec(fillForms, [{ __scanOnly: true }, EQUIVALENCES, THRESHOLD]);
    const descriptors = scans.flatMap((r) => r.result?.descriptors || []);
    const gate = evaluateGate(descriptors, currentTemplate.fields, {
      fillNonEmpty: currentTemplate.fillNonEmpty,
    });
    if (gate.fillWorthy) {
      await runFill(currentTemplate); // round 2
    } else if (gate.prefilledMatches >= 2) {
      setStatus("This form already looks filled in — nothing changed.");
    } else {
      setStatus("This page doesn’t look like an application form — nothing filled.");
    }
  } catch (e) {
    setStatus("Couldn’t read this page. Try reloading it, then fill again.");
  } finally {
    setBusy(false);
  }
}

init();
