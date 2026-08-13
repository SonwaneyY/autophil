// Fuzzy option matcher (KTD1): pure, local, deterministic. Rates a saved answer
// against a candidate option label via normalized token sets plus an equivalence
// table (state abbreviations, country forms, yes/no synonyms). No AI, no network.
//
// The fill drivers run inside an injected, self-contained function (KTD2), so they
// can't import this module. Instead they receive EQUIVALENCES + THRESHOLD as
// serialized args and carry an inline copy of the scorer; tests/parity.test.mjs
// asserts the inline copy scores identically to scoreOption on the U1 pairs.

export const THRESHOLD = 60;

const STATES = {
  alabama: "al", alaska: "ak", arizona: "az", arkansas: "ar", california: "ca",
  colorado: "co", connecticut: "ct", delaware: "de", florida: "fl", georgia: "ga",
  hawaii: "hi", idaho: "id", illinois: "il", indiana: "in", iowa: "ia",
  kansas: "ks", kentucky: "ky", louisiana: "la", maine: "me", maryland: "md",
  massachusetts: "ma", michigan: "mi", minnesota: "mn", mississippi: "ms",
  missouri: "mo", montana: "mt", nebraska: "ne", nevada: "nv",
  "new hampshire": "nh", "new jersey": "nj", "new mexico": "nm", "new york": "ny",
  "north carolina": "nc", "north dakota": "nd", ohio: "oh", oklahoma: "ok",
  oregon: "or", pennsylvania: "pa", "rhode island": "ri", "south carolina": "sc",
  "south dakota": "sd", tennessee: "tn", texas: "tx", utah: "ut", vermont: "vt",
  virginia: "va", washington: "wa", "west virginia": "wv", wisconsin: "wi",
  wyoming: "wy", "district of columbia": "dc", "washington dc": "dc",
};

// Variant phrase -> canonical token. Multi-word keys are collapsed during
// canonicalization (longest match first), so "united states of america" and
// "US" land on the same token.
export const EQUIVALENCES = {
  ...STATES,
  "united states of america": "us",
  "united states": "us",
  "u s a": "us",
  "u s": "us",
  usa: "us",
  america: "us",
  "united kingdom": "uk",
  "great britain": "uk",
  y: "yes",
  true: "yes",
  n: "no",
  false: "no",
};

const STOPWORDS = new Set(["of", "the", "and", "s"]);

export const normalize = (s) =>
  (s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// Fold trailing plural/possessive s ("bachelors" ~ "bachelor's" ~ "bachelor")
// on tokens the equivalence table didn't already canonicalize.
const foldS = (t) =>
  t.length > 3 && t.endsWith("s") && !t.endsWith("ss") ? t.slice(0, -1) : t;

// Normalize, collapse equivalence phrases (greedy, longest first), drop stopwords.
export function canonicalTokens(s, equiv = EQUIVALENCES) {
  const tokens = normalize(s).split(" ").filter(Boolean);
  const maxLen = 4; // longest key in the table, in tokens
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

// 0..100: weighted token-set overlap — how much of the saved value the option
// covers (dominant) plus how much of the option is the saved value.
export function scoreOption(savedValue, optionLabel, equiv = EQUIVALENCES) {
  const a = new Set(canonicalTokens(savedValue, equiv));
  const b = new Set(canonicalTokens(optionLabel, equiv));
  if (!a.size || !b.size) return 0;
  let overlap = 0;
  for (const t of a) if (b.has(t)) overlap++;
  if (!overlap) return 0;
  return Math.round(100 * (0.6 * (overlap / a.size) + 0.4 * (overlap / b.size)));
}

// First highest-scoring label (deterministic tie-break); null when nothing scores.
export function bestOption(savedValue, labels, equiv = EQUIVALENCES) {
  let best = null;
  (labels || []).forEach((label, index) => {
    const score = scoreOption(savedValue, label, equiv);
    if (score > 0 && (!best || score > best.score)) best = { index, score };
  });
  return best;
}

// ---- fill-worthiness gate (KTD8) — popup-side scoring of scan descriptors ----
// Mirrors the injected scoreField's weights so the gate predicts what the fill
// pass will accept. Descriptors come from fillForms' scan-only mode.

export const FIELD_ACCEPT = 40; // minimum field-match score (mirrors fill.js ACCEPT)

export function wordMatch(hay, needle) {
  if (!hay || !needle) return false;
  if (hay === needle) return true;
  const esc = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp("(?:^|\\b)" + esc + "(?:\\b|$)").test(hay);
}

// Best saved field for one descriptor: { field, score, via } | null.
// `via` is the normalized text of the strongest matching signal ("autocomplete"
// for token matches) — the gate uses it to spot generic-label hits.
export function scoreFieldDescriptor(desc, fields) {
  const acCount = {};
  fields.forEach((f) => (f.autocomplete || []).forEach((t) => (acCount[t] = (acCount[t] || 0) + 1)));
  const booleanOnly = desc.kind === "checkbox" && desc.lone;
  const name = normalize(desc.name);
  const id = normalize(desc.id);
  const aria = normalize(desc.aria);
  const ph = normalize(desc.placeholder);
  const lbl = normalize(desc.label);
  let best = null;
  for (const f of fields) {
    if (f.sensitive || !f.value) continue;
    if (booleanOnly && f.kind !== "boolean") continue;
    let s = 0;
    let via = "";
    if (desc.autocomplete && acCount[desc.autocomplete] === 1 && (f.autocomplete || []).includes(desc.autocomplete)) {
      s = 100;
      via = "autocomplete";
    }
    for (const a of f.aliases || []) {
      const na = normalize(a);
      if (lbl && wordMatch(lbl, na) && s < 85) { s = 85; via = lbl; }
      if (aria && wordMatch(aria, na) && s < 75) { s = 75; via = aria; }
      if (((name && wordMatch(name, na)) || (id && wordMatch(id, na))) && s < 60) { s = 60; via = name || id; }
      if (ph && wordMatch(ph, na) && s < 40) { s = 40; via = ph; }
    }
    if (s > 0 && (!best || s > best.score)) best = { field: f, score: s, via };
  }
  return best;
}

const GENERIC_LABELS = new Set(["name", "search", "q", "your name"]);

// KTD8: fill-worthy iff >= 2 accepted matches including one non-generic —
// a lone "name"/"search" box (webmail, CRM, search bars) never triggers a write.
// Counts only descriptors the fill drivers would actually attempt: prefilled
// controls are skipped (unless fillNonEmpty), and radio/checkbox groups with no
// question text are skipped — the gate must not promise fills the drivers refuse.
export function evaluateGate(descriptors, fields, opts = {}) {
  const accept = opts.accept ?? FIELD_ACCEPT;
  const fillNonEmpty = !!opts.fillNonEmpty;
  let acceptedCount = 0;
  let nonGeneric = 0;
  let prefilledMatches = 0; // matchable fields skipped only because already filled
  for (const d of descriptors || []) {
    if (d.prefilled && !fillNonEmpty) {
      const pm = scoreFieldDescriptor(d, fields);
      if (pm && pm.score >= accept) prefilledMatches++;
      continue;
    }
    if ((d.kind === "radio" || d.kind === "checkbox") && !(d.label || "").trim()) continue;
    const m = scoreFieldDescriptor(d, fields);
    if (!m || m.score < accept) continue;
    acceptedCount++;
    const generic =
      (m.field.key === "fullName" || m.field.key === "email") &&
      m.via !== "autocomplete" &&
      GENERIC_LABELS.has(m.via);
    if (!generic) nonGeneric++;
  }
  return { fillWorthy: acceptedCount >= 2 && nonGeneric >= 1, acceptedCount, nonGeneric, prefilledMatches };
}
