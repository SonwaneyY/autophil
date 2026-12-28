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
  // demographic option wording varies per ATS ("Man" vs "Male", "Latinx")
  man: "male",
  woman: "female",
  latinx: "latino",
  latina: "latino",
  latine: "latino",
  straight: "heterosexual",
};

const STOPWORDS = new Set(["of", "the", "and", "or", "s"]);

// Negation words (after normalize: "don't" -> "don t"). A saved answer and an
// option that disagree on negation share most of their words while meaning
// the opposite ("I am not a veteran" vs "I am a veteran").
const NEGATIONS = new Set(["no", "not", "don", "doesn", "never", "none", "non"]);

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
  let score = 100 * (0.6 * (overlap / a.size) + 0.4 * (overlap / b.size));
  // A long yes/no answer against a bare "Yes"/"No" option: polarity decides.
  const first = (set) => set.values().next().value;
  if (b.size === 1 && (first(b) === "yes" || first(b) === "no") && first(a) === first(b)) score = 100;
  const neg = (set) => [...set].some((t) => NEGATIONS.has(t));
  if (neg(a) !== neg(b)) score *= 0.5;
  return Math.round(score);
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

// Option pick for a choice control: bestOption, except that a bare yes/no
// answer facing several options of the same polarity ("Yes: SF only",
// "Yes: NYC only") is ambiguous — null, the user decides.
export function pickOption(savedValue, labels, equiv = EQUIVALENCES) {
  const best = bestOption(savedValue, labels, equiv);
  const v = canonicalTokens(savedValue, equiv);
  const toks = (labels || []).map((l) => canonicalTokens(l, equiv));
  if (best && v.length === 1 && (v[0] === "yes" || v[0] === "no")) {
    const same = toks.filter((t) => t[0] === v[0]);
    if (same.length > 1 && !same.some((t) => t.length === 1)) return null;
  }
  if (best && best.score >= THRESHOLD) return best;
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

// ---- label -> saved-field matching (shared shape with fill.js scoreField) ----
// Words that carry no meaning in a field label ("What is your ...").
const FILLER = new Set(["a", "an", "the", "your", "my", "please", "enter", "of", "optional", "required", "is", "what", "s"]);
export const contentTokenCount = (norm) => norm.split(" ").filter((t) => t && !FILLER.has(t)).length;

// How well a normalized alias matches a normalized label: 0 = no match, else
// the alias length (longer alias = more specific match, used as tie-break).
// `loose` (choice controls — the option list gates the fill) accepts the alias
// anywhere. Free-text controls need a tight label ("Current location") or a
// multi-word alias — a lone word inside a long question ("... include their
// name here") is not that field.
export function aliasFit(label, alias, loose) {
  if (!wordMatch(label, alias)) return 0;
  if (loose) return alias.length;
  const aliasWords = alias.split(" ").length;
  return aliasWords >= 2 || contentTokenCount(label) <= aliasWords + 2 ? alias.length : 0;
}

// Yes/no answers may land in a free-text box only when the label is itself a
// yes/no question ("Do you require sponsorship ...?").
const YESNO_QUESTION = /^(do|does|did|are|is|am|will|would|have|has|can|could)\b/;
export const isYesNoQuestion = (norm) => YESNO_QUESTION.test(norm);

// "If other, please specify" / "If yes, ..." boxes are follow-ups to another
// answer, never a standing answer of their own.
export const isFollowUp = (norm) => /^if\b|\bif (different|other|yes|no|not|so)\b/.test(norm);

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
  const loose = desc.kind !== "text";
  const name = normalize(desc.name);
  const id = normalize(desc.id);
  const aria = normalize(desc.aria);
  const ph = normalize(desc.placeholder);
  const lbl = normalize(desc.label);
  const hay = lbl + " " + aria + " " + name;
  let best = null;
  if (!loose && isFollowUp(lbl || aria)) return null;
  for (const f of fields) {
    if (f.sensitive || !f.value) continue;
    if (booleanOnly && f.kind !== "boolean") continue;
    if (!loose && f.kind === "boolean" && !isYesNoQuestion(lbl || aria)) continue;
    if ((f.excludes || []).some((x) => hay.includes(normalize(x)))) continue;
    let s = 0;
    let via = "";
    if (desc.autocomplete && acCount[desc.autocomplete] === 1 && (f.autocomplete || []).includes(desc.autocomplete)) {
      s = 100;
      via = "autocomplete";
    }
    for (const a of f.aliases || []) {
      const na = normalize(a);
      const tiers = [
        [lbl, 85, loose],
        [aria, 75, loose],
        [name, 60, false],
        [id, 60, false],
        [ph, 40, false],
      ];
      for (const [text, tier, isLoose] of tiers) {
        const fit = text ? aliasFit(text, na, isLoose) : 0;
        if (fit && tier + fit / 1000 > s) {
          s = tier + fit / 1000;
          via = text;
        }
      }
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
  // Same derivation the fill pass makes: first + last stand in for an empty
  // full name — without it a "Name + Email" form never passes the gate.
  fields = fields.map((f) => ({ ...f }));
  const byKey = Object.fromEntries(fields.map((f) => [f.key, f]));
  if (byKey.fullName && !byKey.fullName.value && byKey.firstName?.value && byKey.lastName?.value) {
    byKey.fullName.value = (byKey.firstName.value + " " + byKey.lastName.value).trim();
  }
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
