// Independent reader of a saved form: every question the page asks, what kind
// of control answers it, its options, and its current state. Deliberately
// shares no code with src/fill.js — the benchmark must not grade the
// extension with the extension's own idea of what a field is.
// Runs inside the page (serialized by puppeteer), so it is self-contained.
export function extractFields(ats) {
  const vis = (el) => !!el.getClientRects().length;
  const clean = (s) => (s || "").replace(/\s+/g, " ").replace(/[*✱]/g, "").trim();
  const out = [];
  const seenKeys = new Map();
  const push = (key, kind, question, state, options) => {
    const n = (seenKeys.get(key) || 0) + 1;
    seenKeys.set(key, n);
    out.push({ key: n > 1 ? key + "#" + n : key, kind, question: clean(question), state: clean(state), options: (options || []).map(clean) });
  };
  const optLabel = (i) => clean((i.labels && i.labels[0] && i.labels[0].textContent) || (i.closest("label") || {}).textContent || i.value);
  const checkedState = (els) => els.filter((e) => e.checked).map(optLabel).join("; ");

  if (ats === "greenhouse") {
    const groups = new Map();
    for (const el of document.querySelectorAll("form input, form textarea, form select")) {
      const type = (el.getAttribute("type") || "text").toLowerCase();
      if (type === "hidden" || /recaptcha/.test(el.id)) continue;
      if (el.closest(".iti__dropdown-content")) continue; // dial-code search popup
      const label = el.id ? document.querySelector('label[for="' + CSS.escape(el.id) + '"]') : null;
      if (type === "file") {
        const box = el.closest(".file-upload");
        push(el.id || "file", "file", box ? (box.querySelector(".label, label") || box).textContent : el.id, "");
      } else if (type === "checkbox" || type === "radio") {
        const fs = el.closest("fieldset") || el.parentElement;
        if (!groups.has(fs)) groups.set(fs, []);
        groups.get(fs).push(el);
      } else if (el.getAttribute("role") === "combobox") {
        const ctl = el.closest(".select__control");
        // The phone-country select shows only a dial code ("+1"); its flag
        // class names the country actually chosen.
        const vals = ctl
          ? [...ctl.querySelectorAll(".select__single-value, .select__multi-value__label")].map((n) => {
              const flag = n.querySelector('[class*="iti__flag"]');
              const cc = flag && (flag.className.match(/iti__([a-z]{2})\b/) || [])[1];
              return n.textContent + (cc ? " [flag:" + cc + "]" : "");
            })
          : [];
        push(el.id, "choice", label ? label.textContent : el.id, vals.join("; "));
      } else if (!el.id && el.closest(".select-shell, .select")) {
        continue; // react-select's hidden required-proxy input
      } else if (vis(el)) {
        push(el.id || el.name, "text", label ? label.textContent : el.getAttribute("aria-label") || el.id, el.value);
      }
    }
    for (const [fs, els] of groups) {
      const lg = fs.querySelector("legend") || fs.previousElementSibling;
      push("group:" + clean(lg && lg.textContent).slice(0, 60), els[0].type === "radio" ? "choice" : "multi", lg ? lg.textContent : "", checkedState(els), els.map(optLabel));
    }
  }

  if (ats === "lever") {
    const qOf = (el) => {
      for (let n = el.parentElement; n && n.tagName !== "FORM"; n = n.parentElement) {
        const l = n.querySelector(".application-label");
        if (l) return { node: n, text: l.textContent };
      }
      return { node: el.parentElement, text: "" };
    };
    const groups = new Map();
    for (const el of document.querySelectorAll("form input, form textarea, form select")) {
      const type = (el.getAttribute("type") || "text").toLowerCase();
      if (type === "hidden" || type === "submit" || /captcha/i.test(el.name + el.id)) continue;
      const q = qOf(el);
      if (type === "file") push("file:" + el.name, "file", q.text, "");
      else if (type === "checkbox" || type === "radio") {
        if (!groups.has(q.node)) groups.set(q.node, { text: q.text, els: [] });
        groups.get(q.node).els.push(el);
      } else if (el.tagName === "SELECT") {
        const o = el.options[el.selectedIndex];
        push(el.name, "choice", q.text, o && o.value ? o.textContent : "", [...el.options].filter((x) => x.value).map((x) => x.textContent));
      } else if (vis(el)) push(el.name || el.id, "text", q.text, el.value);
    }
    for (const { text, els } of groups.values()) {
      push("group:" + (els[0].name || clean(text).slice(0, 60)), els[0].type === "radio" ? "choice" : "multi", text, checkedState(els), els.map(optLabel));
    }
  }

  if (ats === "ashby") {
    const entries = [...document.querySelectorAll('[class*="_fieldEntry_"]')];
    for (const entry of entries) {
      const title = entry.querySelector('[class*="question-title"], label, legend');
      const q = title ? title.textContent : "";
      const key = (entry.querySelector("input, textarea") || {}).name || clean(q).slice(0, 60);
      const yesno = entry.querySelector('[class*="_yesno_"]');
      const radios = [...entry.querySelectorAll('input[type="radio"]')];
      const boxes = [...entry.querySelectorAll('input[type="checkbox"]')].filter(vis);
      const combo = entry.querySelector('input[role="combobox"]');
      const file = entry.querySelector('input[type="file"]');
      const text = entry.querySelector('input:not([type="radio"]):not([type="checkbox"]):not([type="file"]):not([type="hidden"]), textarea');
      if (yesno) {
        const btns = [...yesno.querySelectorAll("button")];
        const on = btns.filter((b) => /_active_/.test(b.className) || b.getAttribute("aria-pressed") === "true");
        push(key, "choice", q, on.map((b) => b.textContent).join("; "), btns.map((b) => b.textContent));
      } else if (radios.length) {
        // A text input sharing the entry (phone + SMS-consent radios) is its own field.
        if (text) push(key + ":text", "text", q, text.value);
        push(key, "choice", text ? q + " (follow-up choice)" : q, checkedState(radios), radios.map(optLabel));
      }
      else if (boxes.length) push(key, boxes.length > 1 ? "multi" : "check", q, checkedState(boxes), boxes.map(optLabel));
      else if (file) push(key, "file", q, "");
      else if (combo) push(key, "choice", q, combo.value);
      else if (text) push(key, "text", q, text.value);
    }
  }
  return out;
}

export const READY = {
  greenhouse: "form #first_name, form input",
  lever: "form .application-question",
  ashby: '[class*="_fieldEntry_"]',
};

// A server-rendered form is visible before its JavaScript has attached;
// filling in that window is wiped on hydration and measures nothing a user
// would see. Wait until the framework owns the first form control.
export async function waitReady(page, ats) {
  await page.waitForSelector(READY[ats], { timeout: 20000 });
  if (ats === "lever") return;
  await page
    .waitForFunction(
      () => {
        const el = document.querySelector("form input, [class*='_fieldEntry_'] input");
        return !!el && Object.keys(el).some((k) => k.startsWith("__reactFiber") || k.startsWith("__reactProps"));
      },
      { timeout: 20000 }
    )
    .catch(() => {});
}
