// Options page (U7): template bar (select / add / duplicate / rename / delete)
// above the existing per-field editor. The editor edits one template at a time;
// Save always writes the whole v2 state.

import {
  loadState,
  saveState,
  createTemplate,
  renameTemplate,
  deleteTemplate,
  resetTemplate,
} from "./storage.js";

const $ = (sel) => document.querySelector(sel);
const fieldsEl = $("#fields");
const tpl = $("#fieldTpl");

let state = null;
let editingId = null; // which template the editor currently shows

function editingTemplate() {
  return state.templates.find((t) => t.id === editingId) || state.templates[0];
}

function slug(s) {
  return (s || "field").toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 40) || "field";
}

function addFieldRow(field) {
  const node = tpl.content.firstElementChild.cloneNode(true);
  node.dataset.key = field.key || slug(field.label) + "_" + Math.random().toString(36).slice(2, 6);
  node.querySelector(".f-label").value = field.label || "";
  node.querySelector(".f-value").value = field.value || "";
  node.querySelector(".f-aliases").value = (field.aliases || []).join(", ");
  node.querySelector(".f-sensitive").checked = !!field.sensitive;
  node.dataset.autocomplete = JSON.stringify(field.autocomplete || []);
  if (field.kind) node.dataset.kind = field.kind;
  if (field.excludes) node.dataset.excludes = JSON.stringify(field.excludes);
  if (field.countryScoped) node.dataset.countryScoped = "1";
  if (field.kind === "boolean") node.querySelector(".f-value").placeholder = "Yes or No";
  node.querySelector(".remove").addEventListener("click", () => node.remove());
  fieldsEl.appendChild(node);
}

function collectFields() {
  return [...fieldsEl.querySelectorAll(".field")].map((node) => {
    const f = {
      key: node.dataset.key,
      label: node.querySelector(".f-label").value.trim(),
      value: node.querySelector(".f-value").value.trim(),
      aliases: node
        .querySelector(".f-aliases")
        .value.split(",")
        .map((a) => a.trim())
        .filter(Boolean),
      sensitive: node.querySelector(".f-sensitive").checked,
      autocomplete: JSON.parse(node.dataset.autocomplete || "[]"),
    };
    if (node.dataset.kind) f.kind = node.dataset.kind;
    if (node.dataset.excludes) f.excludes = JSON.parse(node.dataset.excludes);
    if (node.dataset.countryScoped) f.countryScoped = true;
    return f;
  });
}

// Pull the editor's current contents into the in-memory template, so switching
// templates never loses or cross-bleeds edits (they persist on Save).
function stashEditor() {
  const t = editingTemplate();
  t.fields = collectFields();
  t.fillNonEmpty = $("#fillNonEmpty").checked;
}

function renderTemplateBar() {
  const sel = $("#templateSelect");
  sel.innerHTML = "";
  for (const t of state.templates) {
    const opt = document.createElement("option");
    opt.value = t.id;
    opt.textContent = t.name;
    sel.appendChild(opt);
  }
  sel.value = editingId;
}

function renderEditor() {
  const t = editingTemplate();
  editingId = t.id;
  fieldsEl.innerHTML = "";
  t.fields.forEach(addFieldRow);
  $("#fillNonEmpty").checked = !!t.fillNonEmpty;
  renderTemplateBar();
}

let statusTimer;
function flash(msg) {
  $("#status").textContent = msg;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => ($("#status").textContent = ""), 2500);
}

// Empty-label guard shared by every path that persists state: Save, New, and
// Duplicate all write the whole v2 state, so all of it must be valid.
function invalidTemplate() {
  return state.templates.find((t) => t.fields.some((f) => !f.label));
}

$("#templateSelect").addEventListener("change", () => {
  stashEditor();
  editingId = $("#templateSelect").value;
  renderEditor();
});

$("#tplAdd").addEventListener("click", async () => {
  const name = prompt("Name for the new template:", "New template");
  if (!name) return;
  stashEditor();
  const bad = invalidTemplate();
  if (bad) {
    flash(`Give every answer in “${bad.name}” a name first.`);
    return;
  }
  const t = createTemplate(state, name.trim());
  editingId = t.id;
  await saveState(state);
  renderEditor();
  flash(`Template “${t.name}” created.`);
});

$("#tplDuplicate").addEventListener("click", async () => {
  stashEditor();
  const src = editingTemplate();
  const name = prompt("Name for the copy:", src.name + " copy");
  if (!name) return;
  const bad = invalidTemplate();
  if (bad) {
    flash(`Give every answer in “${bad.name}” a name first.`);
    return;
  }
  const t = createTemplate(state, name.trim(), src.id);
  editingId = t.id;
  await saveState(state);
  renderEditor();
  flash(`Template “${t.name}” duplicated from “${src.name}”.`);
});

$("#tplRename").addEventListener("click", async () => {
  const t = editingTemplate();
  const name = prompt("Rename template:", t.name);
  if (!name || name.trim() === t.name) return;
  renameTemplate(state, t.id, name.trim());
  await saveState(state);
  renderTemplateBar();
  flash("Template renamed.");
});

$("#tplDelete").addEventListener("click", async () => {
  const t = editingTemplate();
  if (state.templates.length <= 1) {
    flash("Can’t delete the only template.");
    return;
  }
  if (!confirm(`Delete template “${t.name}” and all its answers?`)) return;
  deleteTemplate(state, t.id);
  editingId = state.templates[0].id;
  await saveState(state);
  renderEditor();
  flash(`Template “${t.name}” deleted.`);
});

$("#addField").addEventListener("click", () => addFieldRow({ label: "", value: "", aliases: [] }));

$("#save").addEventListener("click", async () => {
  stashEditor();
  // Validate every template, not just the visible one — edits stashed while
  // switching templates must not slip past the empty-label guard.
  const bad = invalidTemplate();
  if (bad) {
    flash(`Give every answer in “${bad.name}” a name before saving.`);
    return;
  }
  await saveState(state);
  flash("Answers saved.");
});

$("#reset").addEventListener("click", async () => {
  const t = editingTemplate();
  if (!confirm(`Reset the “${t.name}” template to the default answers? Other templates are untouched.`)) return;
  await resetTemplate(state, t.id);
  renderEditor();
  flash("Default answers restored for this template.");
});

(async () => {
  state = await loadState();
  editingId = state.lastTemplateId;
  renderEditor();
})();
