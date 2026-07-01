import { loadProfile, saveProfile, resetProfile } from "./storage.js";

const $ = (sel) => document.querySelector(sel);
const fieldsEl = $("#fields");
const tpl = $("#fieldTpl");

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
  node.querySelector(".remove").addEventListener("click", () => node.remove());
  fieldsEl.appendChild(node);
}

function collect() {
  const fields = [...fieldsEl.querySelectorAll(".field")].map((node) => ({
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
  }));
  return { fields, fillNonEmpty: $("#fillNonEmpty").checked };
}

function render(profile) {
  fieldsEl.innerHTML = "";
  profile.fields.forEach(addFieldRow);
  $("#fillNonEmpty").checked = !!profile.fillNonEmpty;
}

let statusTimer;
function flash(msg) {
  $("#status").textContent = msg;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => ($("#status").textContent = ""), 2500);
}

$("#addField").addEventListener("click", () => addFieldRow({ label: "", value: "", aliases: [] }));

$("#save").addEventListener("click", async () => {
  const profile = collect();
  const labelled = profile.fields.filter((f) => f.label);
  if (labelled.length !== profile.fields.length) {
    flash("Give every answer a name before saving.");
    return;
  }
  await saveProfile(profile);
  flash("Answers saved.");
});

$("#reset").addEventListener("click", async () => {
  if (!confirm("Reset to the default answers? This erases everything you’ve saved.")) return;
  const profile = await resetProfile();
  render(profile);
  flash("Default answers restored.");
});

(async () => render(await loadProfile()))();
