import { loadProfile } from "./storage.js";
import { fillForms, restoreForms } from "./fill.js";

const $ = (sel) => document.querySelector(sel);

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

function setStatus(msg) {
  $("#status").textContent = msg;
}

function confidenceLabel(score) {
  if (score >= 85) return "high";
  if (score >= 60) return "med";
  return "low";
}

function renderResults(filled, skipped) {
  const list = $("#results");
  list.innerHTML = "";
  for (const f of filled) {
    const li = document.createElement("li");
    const conf = confidenceLabel(f.score);
    li.innerHTML =
      `<span class="dot ${conf}"></span>` +
      `<span class="label">${f.label}</span>` +
      `<span class="value">${f.value}</span>`;
    list.appendChild(li);
  }
  if (!filled.length) {
    setStatus(`No matching fields found${skipped ? ` (${skipped} skipped)` : ""}.`);
  } else {
    setStatus(`Filled ${filled.length} field${filled.length === 1 ? "" : "s"}${skipped ? `, ${skipped} skipped` : ""}.`);
  }
}

$("#fill").addEventListener("click", async () => {
  const tab = await activeTab();
  if (!tab?.id) return setStatus("No active tab.");
  const profile = await loadProfile();

  const hasValues = profile.fields.some((f) => f.value);
  if (!hasValues) {
    setStatus("No answers saved yet — open “Edit answers” first.");
    return;
  }

  setStatus("Filling…");
  try {
    const res = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      world: "MAIN",
      func: fillForms,
      args: [profile],
    });
    const filled = res.flatMap((r) => r.result?.filled || []);
    const skipped = res.reduce((a, r) => a + (r.result?.skipped || 0), 0);
    renderResults(filled, skipped);
    $("#undo").disabled = filled.length === 0;
  } catch (e) {
    setStatus("Couldn’t fill this page: " + e.message);
  }
});

$("#undo").addEventListener("click", async () => {
  const tab = await activeTab();
  if (!tab?.id) return;
  try {
    const res = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      world: "MAIN",
      func: restoreForms,
    });
    const restored = res.reduce((a, r) => a + (r.result?.restored || 0), 0);
    setStatus(`Undid ${restored} field${restored === 1 ? "" : "s"}.`);
    $("#results").innerHTML = "";
    $("#undo").disabled = true;
  } catch (e) {
    setStatus("Undo failed: " + e.message);
  }
});

$("#options").addEventListener("click", () => chrome.runtime.openOptionsPage());
