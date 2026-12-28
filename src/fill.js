// Core fill logic. Both functions are injected into the page's MAIN world via
// chrome.scripting.executeScript({ world: "MAIN", func }). Because Chrome serializes
// the function source, each MUST be fully self-contained — every helper is declared
// inside, and the only inputs are the serializable args. No imports, no outer closure refs.
//
// Running in MAIN world (not the content-script isolated world) is what lets the native
// value setter + dispatched events register with React/Vue controlled inputs (ideation #1).
//
// The option matcher lives in src/match.js; per KTD2 the injected function receives the
// equivalence table + threshold as serialized args and carries an inline copy of the
// scorer. tests/parity.test.mjs asserts the inline copy scores identically to the module
// (fillForms called with { __export: true } returns its internals without touching the DOM).

export async function fillForms(profile, equiv, optionThreshold) {
  // ---- pure matcher (inline copy of src/match.js — keep in sync, parity-gated) ----
  const STOPWORDS = new Set(["of", "the", "and", "or", "s"]);
  const NEGATIONS = new Set(["no", "not", "don", "doesn", "never", "none", "non"]);
  const normalize = (s) =>
    (s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const foldS = (t) =>
    t.length > 3 && t.endsWith("s") && !t.endsWith("ss") ? t.slice(0, -1) : t;

  function canonicalTokens(s) {
    const tokens = normalize(s).split(" ").filter(Boolean);
    const maxLen = 4;
    const out = [];
    let i = 0;
    while (i < tokens.length) {
      let matched = false;
      for (let len = Math.min(maxLen, tokens.length - i); len >= 1; len--) {
        const phrase = tokens.slice(i, i + len).join(" ");
        if (equiv[phrase] !== undefined) {
          out.push(equiv[phrase]);
          i += len;
          matched = true;
          break;
        }
      }
      if (!matched) {
        if (!STOPWORDS.has(tokens[i])) out.push(foldS(tokens[i]));
        i++;
      }
    }
    return out;
  }

  function scoreOption(savedValue, optionLabel) {
    const a = new Set(canonicalTokens(savedValue));
    const b = new Set(canonicalTokens(optionLabel));
    if (!a.size || !b.size) return 0;
    let overlap = 0;
    for (const t of a) if (b.has(t)) overlap++;
    if (!overlap) return 0;
    let score = 100 * (0.6 * (overlap / a.size) + 0.4 * (overlap / b.size));
    const first = (set) => set.values().next().value;
    if (b.size === 1 && (first(b) === "yes" || first(b) === "no") && first(a) === first(b)) score = 100;
    const neg = (set) => [...set].some((t) => NEGATIONS.has(t));
    if (neg(a) !== neg(b)) score *= 0.5;
    return Math.round(score);
  }

  function bestOption(savedValue, labels) {
    let best = null;
    (labels || []).forEach((label, index) => {
      const score = scoreOption(savedValue, label);
      if (score > 0 && (!best || score > best.score)) best = { index, score };
    });
    return best;
  }

  // bestOption, except a bare yes/no answer facing several same-polarity
  // options is ambiguous -> null (see src/match.js pickOption).
  function pickOption(savedValue, labels) {
    const best = bestOption(savedValue, labels);
    const v = canonicalTokens(savedValue);
    const toks = (labels || []).map((l) => canonicalTokens(l));
    if (best && v.length === 1 && (v[0] === "yes" || v[0] === "no")) {
      const same = toks.filter((t) => t[0] === v[0]);
      if (same.length > 1 && !same.some((t) => t.length === 1)) return null;
    }
    if (best && best.score >= optionThreshold) return best;
    // Polarity fallback: a negative answer ("No", "I am not a veteran") facing
    // exactly one negative option ("No military service", "I have not been
    // employed here") means that option. "Prefer not to say"-style rows are not
    // answers and never count.
    const isNeg = (t) => t.some((x) => NEGATIONS.has(x));
    if (isNeg(v)) {
      const DECLINE = /\b(wish|prefer|decline|choose|rather)\b/;
      const negs = [];
      (labels || []).forEach((l, i) => {
        if (isNeg(toks[i]) && !DECLINE.test(normalize(l))) negs.push(i);
      });
      if (negs.length === 1) return { index: negs[0], score: 60 };
    }
    return best;
  }

  function wordMatch(hay, needle) {
    if (!hay || !needle) return false;
    if (hay === needle) return true;
    const esc = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\  // Comma-separated saved value vs checkbox-group labels");
    return new RegExp("(?:^|\\b)" + esc + "(?:\\b|$)").test(hay);
  }

  // Label -> field matching helpers (inline copy of src/match.js, parity-gated).
  const FILLER = new Set(["a", "an", "the", "your", "my", "please", "enter", "of", "optional", "required", "is", "what", "s"]);
  const contentTokenCount = (norm) => norm.split(" ").filter((t) => t && !FILLER.has(t)).length;
  function aliasFit(label, alias, loose) {
    if (!wordMatch(label, alias)) return 0;
    if (loose) return alias.length;
    const aliasWords = alias.split(" ").length;
    return aliasWords >= 2 || contentTokenCount(label) <= aliasWords + 2 ? alias.length : 0;
  }
  const isFollowUp = (norm) => /^if\b|\bif (different|other|yes|no|not|so)\b/.test(norm);
  const isYesNoQuestion = (norm) => /^(do|does|did|are|is|am|will|would|have|has|can|could)\b/.test(norm);

  // Comma-separated saved value vs checkbox-group labels: indexes to check.
  function matchGroupParts(savedValue, labels) {
    const parts = (savedValue || "").split(",").map((p) => p.trim()).filter(Boolean);
    const picked = new Set();
    labels.forEach((label, i) => {
      if (parts.some((p) => scoreOption(p, label) >= optionThreshold)) picked.add(i);
    });
    return picked;
  }

  // "yes"/"no" (and synonyms via the equivalence table) -> true/false, else null.
  function interpretBoolean(value) {
    const t = canonicalTokens(value);
    if (t.includes("yes")) return true;
    if (t.includes("no")) return false;
    return null;
  }

  // Query to type into a search-driven widget: the first comma-segment of the
  // saved value. Geocoder-style searches reject the full "City, ST, Country"
  // string but match on "City" and return options the matcher can then score.
  function queryTextFor(value) {
    return (value || "").split(",")[0].trim();
  }

  // The single most telling word of a value, for a second search attempt:
  // the longest word that isn't generic institution/filler vocabulary.
  function keywordFor(value) {
    const GENERIC = new Set(["university", "college", "institute", "school", "state", "of", "at", "the", "and", "for", "in"]);
    const words = normalize(queryTextFor(value)).split(" ").filter((w) => w && !GENERIC.has(w));
    return words.sort((a, b) => b.length - a.length)[0] || "";
  }

  // Node-test escape hatch: return the pure internals without touching the DOM.
  if (profile && profile.__export) {
    return { scoreOption, bestOption, pickOption, aliasFit, isYesNoQuestion, isFollowUp, canonicalTokens, matchGroupParts, interpretBoolean, queryTextFor, keywordFor };
  }

  const TEXT_TYPES = ["text", "email", "tel", "url", "search", ""];
  const ACCEPT = 40; // minimum field-match score to fill
  const COMBO_OPTION_TIMEOUT = 2000; // ms to wait for a widget's options to render
  const COMBO_FRAME_BUDGET = 25000; // ms total for all combobox work in this frame

  // ---- DOM helpers (self-contained) ----
  // A label's own words: a <label> that wraps its control (Lever) would
  // otherwise read "GenderSelect ...MaleFemale" — option text glued on.
  function textSansControls(node) {
    if (!node.querySelector("select, input, textarea, button, option")) return node.textContent;
    const copy = node.cloneNode(true);
    copy.querySelectorAll("select, input, textarea, button, script, style").forEach((n) => n.remove());
    return copy.textContent;
  }

  function labelTextFor(el) {
    // Resolve labels within the element's own root (document OR a shadow root),
    // so fields inside web-component shadow DOM still find their <label>.
    const root = el.getRootNode();
    const scope = root instanceof ShadowRoot || root instanceof Document ? root : document;
    let t = "";
    if (el.id) {
      const l = scope.querySelector('label[for="' + CSS.escape(el.id) + '"]');
      if (l) t = textSansControls(l);
    }
    if (!t) {
      const wrap = el.closest("label");
      if (wrap) t = textSansControls(wrap);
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
    if (!t) t = el.getAttribute("aria-label") || "";
    return t;
  }

  // Bounded walk up nearby containers scanning preceding siblings for a
  // label-ish node. Never climbs past the form (or body): a page-level
  // paragraph is not this control's question, and matching it mis-fills.
  // Shared by group-question resolution and the unlabeled-widget fallback
  // (Ashby's searchable-select has no label wiring at all — its question
  // text is a preceding sibling).
  function precedingQuestionText(el) {
    let node = el.closest("div, section, td, li, ul, ol") || el.parentElement;
    for (let depth = 0; node && depth < 6; depth++, node = node.parentElement) {
      if (/^(FORM|BODY|HTML)$/.test(node.tagName)) break;
      let sib = node.previousElementSibling;
      let hops = 0;
      while (sib && hops < 3) {
        const text = sib.textContent.trim();
        if (/^(LABEL|LEGEND|H1|H2|H3|H4|H5|H6|P)$/.test(sib.tagName) && text) {
          return sib.textContent;
        }
        // Lever-style question text: a plain div/span that holds words and no
        // controls of its own (an option row is never a question).
        if (
          /^(DIV|SPAN|STRONG|B)$/.test(sib.tagName) &&
          text.length >= 2 &&
          text.length <= 400 &&
          !sib.querySelector("input, select, textarea, button, [role='radio'], [role='option']")
        ) {
          return sib.textContent;
        }
        sib = sib.previousElementSibling;
        hops++;
      }
    }
    return "";
  }

  // Question text for a lone control: explicit label wiring first, preceding
  // sibling as fallback. Used for text/select/combobox field matching — radio
  // OPTION labels must keep plain labelTextFor (an option's label is its own
  // text, never the group question).
  function questionTextFor(el) {
    return labelTextFor(el) || precedingQuestionText(el);
  }

  // Question text for a radio/checkbox group: fieldset legend, shared
  // aria-labelledby, ARIA group label, else nearest preceding label/heading.
  function groupQuestionText(els) {
    const first = els[0];
    const root = first.getRootNode();
    const scope = root instanceof ShadowRoot || root instanceof Document ? root : document;
    const fs = first.closest("fieldset");
    if (fs) {
      const lg = fs.querySelector("legend");
      // The legend is this group's question only when the fieldset holds no
      // other groups — an EEO-style fieldset wrapping several questions would
      // otherwise label every group with the section heading.
      const foreign = [...fs.querySelectorAll('input[type="radio"], input[type="checkbox"]')].some(
        (i) => !els.includes(i)
      );
      if (lg && lg.textContent.trim() && !foreign) return lg.textContent;
    }
    const ref = first.getAttribute("aria-labelledby");
    if (ref && els.every((e) => e.getAttribute("aria-labelledby") === ref)) {
      const t = ref
        .split(/\s+/)
        .map((id) => scope.getElementById && scope.getElementById(id))
        .filter(Boolean)
        .map((n) => n.textContent)
        .join(" ");
      if (t.trim()) return t;
    }
    const grp = first.closest('[role="radiogroup"], [role="group"]');
    if (grp) {
      const al = grp.getAttribute("aria-label");
      if (al) return al;
      const gref = grp.getAttribute("aria-labelledby");
      if (gref) {
        const t = gref
          .split(/\s+/)
          .map((id) => scope.getElementById && scope.getElementById(id))
          .filter(Boolean)
          .map((n) => n.textContent)
          .join(" ");
        if (t.trim()) return t;
      }
    }
    return precedingQuestionText(first);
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
    // React 17+ maps onBlur to native focusout, not blur — commit-on-blur
    // forms (Ashby) never move the value from input state to the answer
    // store without it, and submit then reports the field as missing.
    el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  }

  // A real click is what React-controlled checkboxes (Ashby) listen for —
  // writing .checked and dispatching change leaves their state untouched and
  // the box reverts on the next render. Setter + events is the fallback for
  // a click some handler swallowed.
  function setNativeChecked(el, checked) {
    if (el.checked === checked) return;
    el.click();
    if (el.checked === checked) return;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "checked").set;
    setter.call(el, checked);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function fire(el, type, init) {
    const Ev = type.startsWith("pointer")
      ? PointerEvent
      : type.startsWith("mouse") || type === "click"
      ? MouseEvent
      : Event;
    el.dispatchEvent(new Ev(type, { bubbles: true, cancelable: true, ...init }));
  }

  const visible = (el) => !!el.getClientRects().length;

  // ---- typed undo store (KTD6): first-seen snapshot per element, page-session scoped ----
  const legacy = window.__quickfillUndo;
  const store =
    legacy && legacy.snapshots instanceof Map
      ? legacy
      : (window.__quickfillUndo = { snapshots: new Map(), results: [] });
  const snappedNow = new Set(); // snapshots THIS run created (for failed-fill retraction)
  function snap(el, snapshot) {
    if (!store.snapshots.has(el)) {
      store.snapshots.set(el, snapshot);
      snappedNow.add(el);
    }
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

  // Work-eligibility answers are true for one country. When the question
  // names a country and it isn't the one saved in the profile ("authorized to
  // work in Canada?" for a US-based user), a blanket Yes/No would be a guess
  // about a legal fact — those fields (countryScoped) sit that question out.
  const COUNTRIES = {
    us: ["united states", "usa", "u s a", "u s", "the us", "america"],
    uk: ["united kingdom", "uk", "u k", "great britain", "england", "scotland", "wales"],
    canada: ["canada"], india: ["india"], spain: ["spain"], germany: ["germany"], france: ["france"],
    ireland: ["ireland"], netherlands: ["netherlands"], australia: ["australia"], singapore: ["singapore"],
    japan: ["japan"], china: ["china"], mexico: ["mexico"], brazil: ["brazil"], poland: ["poland"],
    portugal: ["portugal"], italy: ["italy"], sweden: ["sweden"], switzerland: ["switzerland"],
    israel: ["israel"], uae: ["united arab emirates", "uae", "dubai"], "new zealand": ["new zealand"],
    "south korea": ["south korea", "korea"], philippines: ["philippines"], argentina: ["argentina"],
    colombia: ["colombia"], belgium: ["belgium"], denmark: ["denmark"], norway: ["norway"],
    finland: ["finland"], austria: ["austria"], romania: ["romania"], turkey: ["turkey"],
    "south africa": ["south africa"], nigeria: ["nigeria"], pakistan: ["pakistan"], vietnam: ["vietnam"],
    thailand: ["thailand"], malaysia: ["malaysia"], indonesia: ["indonesia"], "hong kong": ["hong kong"],
    taiwan: ["taiwan"],
  };
  function countriesIn(norm) {
    const found = new Set();
    for (const [c, names] of Object.entries(COUNTRIES)) {
      if (names.some((n) => wordMatch(norm, n))) found.add(c);
    }
    return found;
  }
  const homeCountries = countriesIn(
    normalize(((byKey.country && byKey.country.value) || "") + " , " + ((byKey.location && byKey.location.value) || ""))
  );

  const IDENT_ATTRS = ["data-field-path", "data-automation-id", "data-testid", "data-qa", "data-field", "data-name"];

  // opts.loose: choice controls (the option list gates the fill) accept an
  // alias anywhere in the question; free-text controls need a tight label or a
  // multi-word alias. Within a tier the longer (more specific) alias wins.
  function scoreFieldAll(el, labelText, opts) {
    const booleanOnly = !!(opts && opts.booleanOnly);
    const loose = !!(opts && opts.loose);
    const ac = (el.getAttribute("autocomplete") || "").trim().toLowerCase();
    const name = normalize(el.getAttribute("name") || "");
    const id = normalize(el.id || "");
    const aria = normalize(el.getAttribute("aria-label") || "");
    const ph = normalize(el.getAttribute("placeholder") || "");
    const lbl = normalize(labelText || "");
    const hay = lbl + " " + aria + " " + name;
    const tiers = [
      [lbl, 85, loose],
      [aria, 75, loose],
      [name, 60, false],
      [id, 60, false],
      [ph, 40, false],
    ];
    // Machine identifiers ATSs hang on the control or its wrapper
    // (Ashby data-field-path="_systemfield_location", Workday
    // data-automation-id) — same weight as name/id.
    let node = el;
    for (let i = 0; node && i < 4; i++, node = node.parentElement) {
      for (const attr of IDENT_ATTRS) {
        const v = node.getAttribute && node.getAttribute(attr);
        if (v && v.length <= 80) tiers.push([normalize(v.replace(/([a-z])([A-Z])/g, "$1 $2")), 60, false]);
      }
    }
    const ranked = [];
    const named = countriesIn(lbl);
    const foreign = named.size > 0 && homeCountries.size > 0 && ![...named].some((c) => homeCountries.has(c));
    // "If other, please specify" / "If yes, ..." boxes are follow-ups to
    // another answer, never a standing answer of their own.
    if (!loose && isFollowUp(lbl || aria)) return ranked;
    for (const f of fields) {
      if (f.sensitive || !f.value) continue;
      if (booleanOnly && f.kind !== "boolean") continue;
      // A yes/no answer goes into a free-text box only under a yes/no question.
      if (!loose && !booleanOnly && f.kind === "boolean" && !isYesNoQuestion(lbl || aria)) continue;
      if ((f.excludes || []).some((x) => hay.includes(normalize(x)))) continue;
      if (f.countryScoped && foreign) continue;
      let s = 0;
      if (ac && acCount[ac] === 1 && (f.autocomplete || []).includes(ac)) s = 100;
      for (const al of f.aliases || []) {
        const na = normalize(al);
        for (const [text, tier, isLoose] of tiers) {
          const fit = text ? aliasFit(text, na, isLoose) : 0;
          if (fit) s = Math.max(s, tier + fit / 1000);
        }
      }
      if (s >= ACCEPT) ranked.push({ field: f, score: s });
    }
    // Stable sort: equal scores keep template order.
    return ranked.sort((a, b) => b.score - a.score);
  }

  // Best single match (free-text controls).
  function scoreField(el, labelText, opts) {
    return scoreFieldAll(el, labelText, opts)[0] || null;
  }

  // Choice controls: the question can name two saved answers at once ("require
  // the company to sponsor a visa" -> company, sponsorship). The first ranked
  // answer that actually matches one of the offered options is the one meant.
  function chooseFor(el, labelText, opts, labels) {
    for (const m of scoreFieldAll(el, labelText, { ...opts, loose: true })) {
      const pick = pickOption(m.field.value, labels);
      if (pick && pick.score >= optionThreshold) return { match: m, pick };
    }
    return null;
  }

  // ---- scan + classify ----
  const raw = deepQuery('input, textarea, select, [role="combobox"], [aria-haspopup="listbox"], [role="radio"], button[aria-pressed]');
  const seen = new Set();
  const texts = [];
  const selects = [];
  const combos = [];
  const groupMap = new Map(); // root -> Map(name -> { type, els })
  const anonContainers = new Map(); // container el -> stable index for unnamed radios
  let anonSeq = 0; // unnamed checkboxes: independent singletons
  const ariaRadioGroups = new Map(); // container el -> [role=radio] members (non-input widgets)
  // aria-pressed toggle buttons sharing a parent (Ashby's Yes / No pair) are
  // driven by the same driver; this records which attribute marks the choice.
  const pressedGroups = new Set();
  const checkedAttr = (els) => (pressedGroups.has(els) ? "aria-pressed" : "aria-checked");

  function isCombobox(el) {
    if (el.tagName === "SELECT") return false;
    if (el.getAttribute("role") === "combobox") return true;
    if ((el.getAttribute("aria-haspopup") || "").toLowerCase() === "listbox") return true;
    const ctrl = el.getAttribute("aria-controls") || el.getAttribute("aria-owns");
    if (ctrl) {
      const root = el.getRootNode();
      const scope = root.getElementById ? root : document;
      const target = scope.getElementById(ctrl.split(/\s+/)[0]);
      if (target && target.getAttribute("role") === "listbox") return true;
    }
    return false;
  }

  for (const el of raw) {
    if (seen.has(el)) continue;
    seen.add(el);
    if (el.disabled || el.readOnly) continue;
    if (el.getAttribute("aria-disabled") === "true") continue;
    if (!visible(el)) continue;
    const tag = el.tagName.toLowerCase();
    if (tag === "select") {
      selects.push(el);
    } else if (tag === "input") {
      const ty = (el.getAttribute("type") || "text").toLowerCase();
      if (ty === "radio" || ty === "checkbox") {
        const root = el.getRootNode();
        if (!groupMap.has(root)) groupMap.set(root, new Map());
        const byName = groupMap.get(root);
        // Unnamed radios group by their container (radios are inherently a
        // group); unnamed checkboxes stay independent singletons. Keys must be
        // deterministic — a random key would split radio sets into singletons.
        let key;
        const nm = el.getAttribute("name");
        if (nm) {
          key = ty + ":" + nm;
        } else if (ty === "radio") {
          // Nearest per-question container only — a fieldset often wraps many
          // questions and would merge separate unnamed groups into one.
          const container = el.closest('[role="radiogroup"]') || el.parentElement || el;
          if (!anonContainers.has(container)) anonContainers.set(container, anonContainers.size);
          key = "radio:#anon" + anonContainers.get(container);
        } else {
          key = "checkbox:#anon" + anonSeq++;
        }
        // Checkbox sets whose boxes each carry their own name (Ashby names a
        // box after its option) are still one question when a fieldset / ARIA
        // group holds nothing but them.
        {
          const box = ty === "checkbox" ? el.closest('fieldset, [role="group"]') : null;
          if (box) {
            const inside = [...box.querySelectorAll('input[type="checkbox"]')];
            // No two boxes in the set share a name -> names label options
            // ("Other" may repeat across different sets on the page).
            const names = inside.map((c) => c.getAttribute("name")).filter(Boolean);
            const allSolo = new Set(names).size === names.length;
            if (inside.length >= 2 && allSolo && !box.querySelector('input[type="radio"]')) {
              if (!anonContainers.has(box)) anonContainers.set(box, anonContainers.size);
              key = "checkbox:#set" + anonContainers.get(box);
            }
          }
        }
        if (!byName.has(key)) byName.set(key, { type: ty, els: [] });
        byName.get(key).els.push(el);
      } else if (isCombobox(el)) {
        combos.push(el);
      } else if (TEXT_TYPES.includes(ty)) {
        texts.push(el);
      }
    } else if (tag === "textarea") {
      texts.push(el);
    } else if (isCombobox(el)) {
      combos.push(el);
    } else if (tag === "button" && el.hasAttribute("aria-pressed") && el.getAttribute("role") !== "radio") {
      const container = el.parentElement || el;
      if (!ariaRadioGroups.has(container)) {
        const members = [];
        ariaRadioGroups.set(container, members);
        pressedGroups.add(members);
      }
      ariaRadioGroups.get(container).push(el);
    } else if (el.getAttribute("role") === "radio") {
      // Custom single-choice widget (div/button role=radio) — grouped by its
      // radiogroup container, driven by the ARIA radio driver below.
      const container = el.closest('[role="radiogroup"]') || el.parentElement || el;
      if (!ariaRadioGroups.has(container)) ariaRadioGroups.set(container, []);
      ariaRadioGroups.get(container).push(el);
    }
  }

  // Scan-only mode (KTD8/U5 round 1): return serializable descriptors of every
  // candidate control — no template choice, no writes. The popup aggregates
  // descriptors across frames, evaluates the fill-worthiness gate, and picks
  // ONE template for round 2; per-frame decisions could diverge otherwise.
  if (profile && profile.__scanOnly) {
    const desc = (el, kind, label, lone) => ({
      kind,
      lone: !!lone,
      label: label || "",
      aria: el.getAttribute("aria-label") || "",
      name: el.getAttribute("name") || "",
      id: el.id || "",
      placeholder: el.getAttribute("placeholder") || "",
      autocomplete: (el.getAttribute("autocomplete") || "").trim().toLowerCase(),
      prefilled:
        el.tagName === "SELECT"
          ? el.selectedIndex > 0 && !!el.value
          : el.tagName === "INPUT" || el.tagName === "TEXTAREA"
          ? !!el.value
          : false,
    });
    const descriptors = [
      ...texts.map((el) => desc(el, "text", questionTextFor(el))),
      ...selects.map((el) => desc(el, "select", questionTextFor(el))),
      ...combos.map((el) => desc(el, "combobox", questionTextFor(el))),
    ];
    for (const byName of groupMap.values()) {
      for (const { type, els } of byName.values()) {
        const lone = type === "checkbox" && els.length === 1;
        const label = lone
          ? labelTextFor(els[0]) || groupQuestionText(els)
          : groupQuestionText(els);
        const dsc = desc(els[0], type, label, lone);
        // A radio/checkbox input's .value is always truthy (defaults to "on")
        // — for groups "prefilled" means something is already checked, which
        // is the same signal the fill driver's anyChecked guard uses.
        dsc.prefilled = els.some((e) => e.checked);
        descriptors.push(dsc);
      }
    }
    for (const els of ariaRadioGroups.values()) {
      const dsc = desc(els[0], "radio", groupQuestionText(els));
      if (els.length < 2) continue;
      dsc.prefilled = els.some((e) => e.getAttribute(checkedAttr(els)) === "true");
      descriptors.push(dsc);
    }
    return { descriptors, frame: location.href };
  }

  const filled = [];
  let skipped = 0;
  const textRows = []; // el -> result row, for the typeahead recovery pass

  // ---- text-like inputs ----
  for (const el of texts) {
    if (el.value && !profile.fillNonEmpty) {
      skipped++;
      continue;
    }
    const match = scoreField(el, questionTextFor(el));
    if (!match || match.score < ACCEPT) {
      skipped++;
      continue;
    }
    snap(el, { kind: "value", prev: el.value });
    setNativeValue(el, match.field.value);
    const row = {
      key: match.field.key,
      label: match.field.label,
      value: match.field.value,
      score: match.score,
      undoable: true,
    };
    filled.push(row);
    textRows.push({ el, row });
  }

  // ---- native selects ----
  for (const el of selects) {
    // Pre-fill guard (mirrors the text-input guard): a selection past index 0
    // is a deliberate choice — index 0 is almost always the placeholder row.
    if (el.selectedIndex > 0 && el.value && !profile.fillNonEmpty) {
      skipped++;
      continue;
    }
    const opts = [...el.options];
    const q = questionTextFor(el);
    const chosen = chooseFor(el, q, {}, opts.map((o) => o.textContent)) || chooseFor(el, q, {}, opts.map((o) => o.value));
    if (!chosen) {
      skipped++;
      continue;
    }
    const match = chosen.match;
    const bestI = chosen.pick.index;
    snap(el, { kind: "value", prev: el.value });
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set;
    setter.call(el, opts[bestI].value);
    el.dispatchEvent(new Event("change", { bubbles: true }));
    filled.push({
      key: match.field.key,
      label: match.field.label,
      value: match.field.value,
      score: match.score,
      undoable: true,
    });
  }

  // ---- radio / checkbox groups ----
  for (const byName of groupMap.values()) {
    for (const { type, els } of byName.values()) {
      const lone = type === "checkbox" && els.length === 1;
      const anyChecked = els.some((e) => e.checked);
      if (anyChecked && !profile.fillNonEmpty) {
        skipped++;
        continue;
      }
      // A lone checkbox's own label IS its question ("Are you willing to
      // relocate?"); group question text is only a fallback for it.
      const question = lone
        ? labelTextFor(els[0]) || groupQuestionText(els)
        : groupQuestionText(els);
      // Lone checkboxes may only be driven by boolean-kind fields (R3) — a fuzzy
      // match against a free-text field must never toggle a consent-style box.
      let match = scoreField(els[0], question, { booleanOnly: lone, loose: true });
      let radioPick = null;
      if (type === "radio" && question.trim()) {
        const chosen = chooseFor(els[0], question, {}, els.map((e) => labelTextFor(e) || e.value || ""));
        match = chosen ? chosen.match : null;
        radioPick = chosen ? chosen.pick : null;
      }
      if (!match || match.score < ACCEPT || !question.trim()) {
        skipped++;
        continue;
      }
      const row = {
        key: match.field.key,
        label: match.field.label,
        value: match.field.value,
        score: match.score,
        undoable: true,
      };
      if (type === "radio") {
        const best = radioPick;
        els.forEach((e) => snap(e, { kind: "checked", prev: e.checked }));
        const target = els[best.index];
        if (!target.checked) target.click(); // click fires React-visible events
        filled.push(row);
      } else if (lone) {
        const want = interpretBoolean(match.field.value);
        if (want === null) {
          skipped++;
          continue;
        }
        const el = els[0];
        if (el.checked === want) {
          skipped++;
          continue;
        }
        snap(el, { kind: "checked", prev: el.checked });
        setNativeChecked(el, want);
        filled.push(row);
      } else {
        const labels = els.map((e) => labelTextFor(e) || e.value || "");
        let picked = new Set();
        for (const m of scoreFieldAll(els[0], question, { loose: true })) {
          picked = matchGroupParts(m.field.value, labels);
          if (picked.size) {
            Object.assign(row, { key: m.field.key, label: m.field.label, value: m.field.value, score: m.score });
            break;
          }
        }
        if (!picked.size) {
          skipped++;
          continue;
        }
        els.forEach((e) => snap(e, { kind: "checked", prev: e.checked }));
        picked.forEach((i) => {
          if (!els[i].checked) setNativeChecked(els[i], true);
        });
        filled.push(row);
      }
    }
  }

  // ---- custom comboboxes (KTD3): serial within the frame, bounded budget ----
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  function visibleOptions() {
    return deepQuery('[role="option"]').filter(
      (o) => visible(o) && o.getAttribute("aria-disabled") !== "true"
    );
  }

  // Options the widget explicitly links to via aria-controls / aria-owns.
  function linkedOptions(el) {
    const ids = ((el.getAttribute("aria-controls") || "") + " " + (el.getAttribute("aria-owns") || "")).trim();
    if (!ids) return [];
    const root = el.getRootNode();
    const scope = root.getElementById ? root : document;
    const out = [];
    for (const id of ids.split(/\s+/)) {
      const box = scope.getElementById(id) || document.getElementById(id);
      if (box) out.push(...box.querySelectorAll('[role="option"]'));
    }
    return out.filter((o) => visible(o) && o.getAttribute("aria-disabled") !== "true");
  }

  // Only this widget's options: the linked listbox when the widget declares one,
  // else options that appeared after opening — pre-existing options elsewhere on
  // the page (another widget, docs chrome) must never be scored.
  function waitForOptions(el, preexisting) {
    const pick = () => {
      const linked = linkedOptions(el);
      if (linked.length) return linked;
      const fresh = visibleOptions().filter((o) => !preexisting.has(o));
      return fresh.length ? fresh : null;
    };
    return new Promise((resolve) => {
      const first = pick();
      if (first) return resolve(first);
      let done = false;
      const finish = (opts) => {
        if (done) return;
        done = true;
        observer.disconnect();
        clearTimeout(timer);
        resolve(opts);
      };
      const observer = new MutationObserver(() => {
        // Widgets portal their options to document.body (Workday-style), so the
        // observer watches the whole body, not the widget subtree.
        const opts = pick();
        if (opts) finish(opts);
      });
      observer.observe(document.body, { childList: true, subtree: true, attributes: true });
      const timer = setTimeout(() => finish([]), COMBO_OPTION_TIMEOUT);
    });
  }

  function openWidget(el) {
    el.focus();
    fire(el, "pointerdown");
    fire(el, "mousedown");
    fire(el, "pointerup");
    fire(el, "mouseup");
    fire(el, "click");
    el.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", code: "ArrowDown", bubbles: true })
    );
  }

  function closeWidget(el) {
    el.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true })
    );
    el.blur && el.blur();
  }

  // Per-character synthetic typing. Search-driven widgets (Lever's geocoder,
  // Ashby's searchable-select) ignore a single value-write but run their query
  // on insertText input events — no trusted events required. Characters are
  // dispatched in one synchronous burst: widgets debounce their query after
  // the LAST input event, and per-char timers get clamped to ~1s each in
  // throttled tabs, which would blow the frame budget on a single field.
  async function typeInto(el, text) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    el.focus();
    for (const ch of text) {
      el.dispatchEvent(new KeyboardEvent("keydown", { key: ch, bubbles: true }));
      setter.call(el, el.value + ch);
      el.dispatchEvent(new InputEvent("input", { bubbles: true, data: ch, inputType: "insertText" }));
      el.dispatchEvent(new KeyboardEvent("keyup", { key: ch, bubbles: true }));
    }
    await wait(120); // let the widget's debounced query see the settled value
  }

  function clearTyped(el) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    setter.call(el, "");
    el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "deleteContentBackward" }));
  }

  function displayedText(el) {
    const own = (el.value !== undefined && el.value) || "";
    if (own) return own;
    // Prefer the widget's own text — ancestor hosts drag in label/placeholder
    // text, which made commit verification false-positive.
    const self = (el.textContent || "").trim();
    if (self) return self;
    const host = el.closest('[class*="select"], [class*="combobox"], [class*="dropdown"]');
    return host ? (host.textContent || "").trim() : "";
  }

  // `candidates`: ranked saved answers for this question; the first whose value
  // matches a rendered option wins (search queries use the top one only).
  // Resolves to the answer that was committed, or null.
  async function fillCombobox(el, candidates) {
    let field = candidates[0];
    const prevText = displayedText(el);
    const preexisting = new Set(visibleOptions());
    const typable = el.value !== undefined && !el.readOnly;
    let queryTyped = "";
    openWidget(el);
    let options = await waitForOptions(el, preexisting);
    if (!options.length && typable) {
      // Search-driven widget (Ashby-style): options render only after a typed
      // query. Type the saved value's first comma-segment and wait again.
      queryTyped = queryTextFor(field.value);
      if (queryTyped) {
        await typeInto(el, queryTyped);
        options = await waitForOptions(el, preexisting);
      }
    }
    if (!options.length) {
      if (queryTyped) clearTyped(el);
      closeWidget(el);
      return null;
    }
    let labels = options.map((o) => (o.textContent || "").trim());
    let best = null;
    for (const cand of candidates) {
      best = pickOption(cand.value, labels);
      if (best && best.score >= optionThreshold) {
        field = cand;
        break;
      }
    }
    if ((!best || best.score < optionThreshold) && typable && !queryTyped) {
      // A long list shows only its first page (Greenhouse's school picker):
      // the right row exists but isn't rendered until the widget is searched.
      // First the whole first segment; if the list spells it differently
      // ("University of Texas - Austin"), once more with its key word alone.
      for (const query of [queryTextFor(field.value), keywordFor(field.value)]) {
        if (!query || query === queryTyped) continue;
        if (queryTyped) clearTyped(el);
        queryTyped = query;
        await typeInto(el, query);
        await wait(700); // search round-trip / client-side filter
        const linked = linkedOptions(el);
        options = linked.length ? linked : visibleOptions().filter((o) => !preexisting.has(o));
        labels = options.map((o) => (o.textContent || "").trim());
        best = pickOption(field.value, labels);
        if (best && best.score >= optionThreshold) break;
      }
    }
    if (!best || best.score < optionThreshold) {
      if (queryTyped) clearTyped(el);
      closeWidget(el);
      return null;
    }
    const target = options[best.index];
    fire(target, "pointerdown");
    fire(target, "mousedown");
    fire(target, "pointerup");
    fire(target, "mouseup");
    fire(target, "click");
    await wait(150);
    // Verify commit: displayed value reflects the choice, aria marks it selected,
    // or (weakest signal) the menu we scored closed in response to the click —
    // scoped to this widget's options, never a page-global "no options" check.
    // After a typed query the input still holds the query text, which would
    // fuzzy-match the option label — the text signal only counts once the
    // displayed value moved past what we typed ourselves.
    const now = displayedText(el);
    const committed =
      (now && now !== queryTyped && scoreOption(labels[best.index], now) >= optionThreshold) ||
      target.getAttribute("aria-selected") === "true" ||
      el.getAttribute("aria-expanded") === "false" ||
      !options.some((o) => o.isConnected && visible(o));
    if (!committed) {
      if (queryTyped) clearTyped(el);
      closeWidget(el);
      return null;
    }
    // Snapshot only after a verified commit — a failed attempt must leave no
    // trace, or getFillState would report ran:true and the popup would suppress
    // auto-fill on a page where nothing was actually filled.
    snap(el, { kind: "combo", prevText });
    return field;
  }

  const comboStart = Date.now();
  for (const el of combos) {
    // Pre-fill guard: an input-based combobox with a value, or one we already
    // committed this page load, is not re-driven (no re-open/re-animate churn).
    // After an undo (store.undone) the value guard is waived: restoreForms
    // can't clear non-undoable widgets, and a template-switch refill must be
    // able to overwrite them — fill wins over undo, no mixed-template state.
    const alreadySet =
      (store.snapshots.get(el) || {}).kind === "combo" ||
      (el.value !== undefined && el.value && !store.undone);
    if (alreadySet && !profile.fillNonEmpty) {
      skipped++;
      continue;
    }
    const ranked = scoreFieldAll(el, questionTextFor(el), { loose: true });
    if (!ranked.length) {
      skipped++;
      continue;
    }
    if (Date.now() - comboStart > COMBO_FRAME_BUDGET) {
      skipped++;
      continue;
    }
    let done = null;
    try {
      done = await fillCombobox(el, ranked.map((m) => m.field));
    } catch (e) {
      done = null;
    }
    if (done) {
      const match = ranked.find((m) => m.field === done);
      filled.push({
        key: match.field.key,
        label: match.field.label,
        value: match.field.value,
        score: match.score,
        undoable: false, // custom widgets can't be reliably restored (KTD6)
      });
    } else {
      skipped++;
    }
  }

  // ---- ARIA radio groups (custom single-choice widgets, KTD3-adjacent) ----
  // div/button[role=radio] members inside a radiogroup: score the group
  // question, click the best-matching member, verify aria-checked committed.
  // Undo re-clicks the previously-checked member; a group with no prior
  // selection can't be reliably cleared, so its row is marked non-undoable.
  for (const els of ariaRadioGroups.values()) {
    if (els.length < 2) continue; // a lone toggle is not a choice group
    const attr = checkedAttr(els);
    const anyChecked = els.some((e) => e.getAttribute(attr) === "true");
    if (anyChecked && !profile.fillNonEmpty) {
      skipped++;
      continue;
    }
    const question = groupQuestionText(els);
    const labels = els.map((e) => (pressedGroups.has(els) ? "" : labelTextFor(e)) || (e.textContent || "").trim());
    const chosen = question.trim() ? chooseFor(els[0], question, {}, labels) : null;
    if (!chosen) {
      skipped++;
      continue;
    }
    const match = chosen.match;
    const best = chosen.pick;
    const target = els[best.index];
    const prev = els.find((e) => e.getAttribute(attr) === "true") || null;
    fire(target, "pointerdown");
    fire(target, "mousedown");
    fire(target, "pointerup");
    fire(target, "mouseup");
    fire(target, "click");
    if (attr === "aria-checked") {
      target.dispatchEvent(
        new KeyboardEvent("keydown", { key: " ", code: "Space", bubbles: true })
      );
    }
    await wait(80);
    if (target.getAttribute(attr) !== "true") {
      skipped++;
      continue;
    }
    if (prev) snap(els[0], { kind: "ariaradio", prev, target });
    filled.push({
      key: match.field.key,
      label: match.field.label,
      value: match.field.value,
      score: match.score,
      undoable: !!prev,
    });
  }

  // ---- typeahead recovery for reverted text writes (Lever-style geocoders) ----
  // A bare geocoder input (no ARIA) accepts our value-write, then rejects it
  // once its search finds nothing for the full string. Detect the reversion,
  // re-drive the field as a typeahead: per-char query, wait for suggestion
  // nodes near the input, score them, click the best. Serial, bounded.
  function leafCandidates(scope, input) {
    return [...scope.querySelectorAll("*")].filter(
      (n) =>
        n !== input &&
        !n.children.length &&
        visible(n) &&
        !/^(SCRIPT|STYLE|LABEL|LEGEND)$/.test(n.tagName) &&
        n.textContent.trim().length >= 2 &&
        n.textContent.trim().length <= 80 &&
        !n.contains(input)
    );
  }

  function suggestionScope(el) {
    // Suggestions render inside a nearby ancestor container, not portaled to
    // body on the widgets seen so far (Lever). Two levels above the closest
    // div bounds the search without swallowing the whole form.
    let n = el.closest("div") || el.parentElement;
    for (let i = 0; i < 2 && n && n.parentElement && !/^(FORM|BODY|HTML)$/.test(n.parentElement.tagName); i++) {
      n = n.parentElement;
    }
    return n || document.body;
  }

  function waitForLeaves(scope, input, preexisting) {
    const pick = () => {
      const fresh = leafCandidates(scope, input).filter((n) => !preexisting.has(n));
      return fresh.length ? fresh : null;
    };
    return new Promise((resolve) => {
      const first = pick();
      if (first) return resolve(first);
      let done = false;
      const finish = (nodes) => {
        if (done) return;
        done = true;
        observer.disconnect();
        clearTimeout(timer);
        resolve(nodes);
      };
      const observer = new MutationObserver(() => {
        const nodes = pick();
        if (nodes) finish(nodes);
      });
      observer.observe(scope, { childList: true, subtree: true });
      const timer = setTimeout(() => finish([]), COMBO_OPTION_TIMEOUT);
    });
  }

  function retractRow(el, row) {
    const i = filled.indexOf(row);
    if (i >= 0) filled.splice(i, 1);
    skipped++;
    if (snappedNow.has(el)) {
      store.snapshots.delete(el);
      snappedNow.delete(el);
    }
  }

  const revertedTexts = [];
  if (textRows.length) {
    await wait(300); // give reject-on-search widgets a beat to revert the write
    for (const entry of textRows) {
      // Only a CLEARED value counts as rejection — formatters that rewrite the
      // value (phone masks, trimmers) accepted the fill and must be left alone.
      if (entry.el.isConnected && entry.el.value === "") revertedTexts.push(entry);
    }
  }
  const typeaheadStart = Date.now();
  for (const { el, row } of revertedTexts) {
    if (Date.now() - typeaheadStart > COMBO_FRAME_BUDGET) {
      retractRow(el, row);
      continue;
    }
    const query = queryTextFor(row.value);
    if (!query) {
      retractRow(el, row);
      continue;
    }
    let ok = false;
    try {
      const scope = suggestionScope(el);
      const preexisting = new Set(leafCandidates(scope, el));
      clearTyped(el);
      await typeInto(el, query);
      const cands = await waitForLeaves(scope, el, preexisting);
      const labels = cands.map((n) => n.textContent.trim());
      const best = bestOption(row.value, labels);
      if (best && best.score >= optionThreshold) {
        const target = cands[best.index];
        fire(target, "pointerdown");
        fire(target, "mousedown");
        fire(target, "pointerup");
        fire(target, "mouseup");
        fire(target, "click");
        await wait(300);
        // Commit = the widget wrote something beyond our own typed query.
        ok = !!el.value && el.value !== query;
      }
    } catch (e) {
      ok = false;
    }
    if (!ok) {
      try {
        clearTyped(el);
        el.blur && el.blur();
      } catch (e) {
        /* element gone — retraction below still applies */
      }
      retractRow(el, row);
    }
  }

  if (filled.length) {
    store.results = filled;
    store.undone = false;
  }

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
    // focusout so commit-on-blur forms (React 17+ onBlur) accept the restore
    el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  };
  const setNativeChecked = (el, checked) => {
    if (el.checked === checked) return;
    if (el.type === "checkbox") {
      el.click(); // React-controlled boxes only follow real clicks
      if (el.checked === checked) return;
    }
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "checked").set.call(el, checked);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const clickSeq = (el) => {
    for (const t of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
      const Ev = t.startsWith("pointer") ? PointerEvent : MouseEvent;
      el.dispatchEvent(new Ev(t, { bubbles: true, cancelable: true }));
    }
  };
  const store = window.__quickfillUndo;
  let restored = 0;
  if (store && store.snapshots instanceof Map) {
    for (const [el, snapshot] of store.snapshots) {
      try {
        if (snapshot.kind === "value") {
          setNativeValue(el, snapshot.prev);
          restored++;
        } else if (snapshot.kind === "checked") {
          setNativeChecked(el, snapshot.prev);
          restored++;
        } else if (snapshot.kind === "ariaradio" && snapshot.prev && snapshot.prev.isConnected) {
          // Custom single-choice widget: re-click the member that was checked
          // before the fill (snapshot only exists when there was one).
          clickSeq(snapshot.prev);
          restored++;
        }
        // kind "combo": non-undoable — leave as-is (row was marked in results)
      } catch (e) {
        /* element gone from DOM — skip */
      }
    }
  }
  // `undone: true` tells the reopened popup the user deliberately cleared this
  // page — it must not auto-fill again (KTD8 trust posture).
  window.__quickfillUndo = { snapshots: new Map(), results: [], undone: true };
  return { restored };
}

// Injected read-only probe: the popup dies the instant the page is focused, so on
// open it re-discovers whether a fill already ran this page load (U6) instead of
// assuming it observed the run.
export function getFillState() {
  const store = window.__quickfillUndo;
  if (!store || !(store.snapshots instanceof Map)) {
    return { ran: false, undone: false, results: [], hasUndo: false };
  }
  let hasUndo = false;
  for (const s of store.snapshots.values()) {
    if (s.kind !== "combo") {
      hasUndo = true;
      break;
    }
  }
  return {
    ran: store.snapshots.size > 0 || (store.results || []).length > 0,
    undone: !!store.undone,
    results: store.results || [],
    hasUndo,
  };
}
