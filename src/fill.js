// Core fill logic. Both functions are injected into the page's MAIN world via
// chrome.scripting.executeScript({ world: "MAIN", func }). Because Chrome serializes
// the function source, each MUST be fully self-contained — every helper is declared
// inside, and the only inputs are the serializable args. No imports, no outer closure refs.
//
// Running in MAIN world (not the content-script isolated world) is what lets the native
// value setter + dispatched events register with React/Vue controlled inputs (ideation #1).

export function fillForms(profile) {
  const TEXT_TYPES = ["text", "email", "tel", "url", "search", ""];
  const ACCEPT = 40; // minimum match score to fill

  // ---- helpers (self-contained) ----
  const normalize = (s) =>
    (s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

  function wordMatch(hay, needle) {
    if (!hay || !needle) return false;
    if (hay === needle) return true;
    const esc = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp("(?:^|\\b)" + esc + "(?:\\b|$)").test(hay);
  }

  function labelTextFor(el) {
    // Resolve labels within the element's own root (document OR a shadow root),
    // so fields inside web-component shadow DOM still find their <label>.
    const root = el.getRootNode();
    const scope = root instanceof ShadowRoot || root instanceof Document ? root : document;
    let t = "";
    if (el.id) {
      const l = scope.querySelector('label[for="' + CSS.escape(el.id) + '"]');
      if (l) t = l.textContent;
    }
    if (!t) {
      const wrap = el.closest("label");
      if (wrap) t = wrap.textContent;
    }
    if (!t) {
      const ref = el.getAttribute("aria-labelledby");
      if (ref) {
        t = ref
          .split(/\s+/)
          .map((id) => scope.getElementById && scope.getElementById(id))
          .filter(Boolean)
          .map((n) => n.textContent)
          .join(" ");
      }
    }
    return t;
  }

  // Collect matching elements across the document AND any open shadow roots,
  // so embedded form widgets that render into shadow DOM are covered too.
  function deepQuery(selector) {
    const out = [];
    const walk = (root) => {
      out.push(...root.querySelectorAll(selector));
      root.querySelectorAll("*").forEach((node) => {
        if (node.shadowRoot) walk(node.shadowRoot);
      });
    };
    walk(document);
    return out;
  }

  function setNativeValue(el, value) {
    const proto =
      el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : el instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
  }

  function fillSelect(el, value) {
    const v = normalize(value);
    if (!v) return false;
    const opts = [...el.options];
    let opt =
      opts.find((o) => normalize(o.textContent) === v || normalize(o.value) === v) ||
      opts.find((o) => {
        const ot = normalize(o.textContent);
        return ot && (ot.includes(v) || v.includes(ot));
      });
    if (!opt) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set;
    setter.call(el, opt.value);
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  // ---- build working field set (derive fullName from first+last when empty) ----
  const fields = structuredClone(profile.fields || []);
  const byKey = Object.fromEntries(fields.map((f) => [f.key, f]));
  if (byKey.fullName && !byKey.fullName.value && byKey.firstName?.value && byKey.lastName?.value) {
    byKey.fullName.value = (byKey.firstName.value + " " + byKey.lastName.value).trim();
  }

  // autocomplete token is only decisive when exactly one field claims it
  const acCount = {};
  fields.forEach((f) => (f.autocomplete || []).forEach((t) => (acCount[t] = (acCount[t] || 0) + 1)));

  function scoreField(el, labelText) {
    const ac = (el.getAttribute("autocomplete") || "").trim().toLowerCase();
    const name = normalize(el.getAttribute("name") || "");
    const id = normalize(el.id || "");
    const aria = normalize(el.getAttribute("aria-label") || "");
    const ph = normalize(el.getAttribute("placeholder") || "");
    const lbl = normalize(labelText || "");
    let best = null;
    for (const f of fields) {
      if (f.sensitive || !f.value) continue;
      let s = 0;
      if (ac && acCount[ac] === 1 && (f.autocomplete || []).includes(ac)) s = 100;
      for (const a of f.aliases || []) {
        const na = normalize(a);
        if (lbl && wordMatch(lbl, na)) s = Math.max(s, 85);
        if (aria && wordMatch(aria, na)) s = Math.max(s, 75);
        if ((name && wordMatch(name, na)) || (id && wordMatch(id, na))) s = Math.max(s, 60);
        if (ph && wordMatch(ph, na)) s = Math.max(s, 40);
      }
      if (s > 0 && (!best || s > best.score)) best = { field: f, score: s };
    }
    return best;
  }

  // ---- scan + fill ----
  const candidates = deepQuery("input, textarea, select").filter((el) => {
    if (el.disabled || el.readOnly) return false;
    if (!el.getClientRects().length) return false; // not visible
    if (el.tagName.toLowerCase() === "input") {
      const ty = (el.getAttribute("type") || "text").toLowerCase();
      if (!TEXT_TYPES.includes(ty)) return false;
    }
    return true;
  });

  const filled = [];
  let skipped = 0;
  const undo = [];

  for (const el of candidates) {
    const isSelect = el.tagName.toLowerCase() === "select";
    if (!isSelect && el.value && !profile.fillNonEmpty) {
      skipped++;
      continue;
    }
    const match = scoreField(el, labelTextFor(el));
    if (!match || match.score < ACCEPT) {
      skipped++;
      continue;
    }
    const prev = { value: el.value };
    let ok = true;
    if (isSelect) {
      ok = fillSelect(el, match.field.value);
    } else {
      setNativeValue(el, match.field.value);
    }
    if (!ok) {
      skipped++;
      continue;
    }
    undo.push({ el, prev });
    filled.push({ key: match.field.key, label: match.field.label, value: match.field.value, score: match.score });
  }

  window.__quickfillUndo = (window.__quickfillUndo || []).concat(undo);

  return { filled, skipped, frame: location.href };
}

export function restoreForms() {
  const setNativeValue = (el, value) => {
    const proto =
      el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : el instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const undo = window.__quickfillUndo || [];
  let restored = 0;
  for (const { el, prev } of undo) {
    try {
      setNativeValue(el, prev.value);
      restored++;
    } catch (e) {
      /* element gone from DOM — skip */
    }
  }
  window.__quickfillUndo = [];
  return { restored };
}
