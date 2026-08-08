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
