// Template storage: schema v2 (KTD4), persisted in chrome.storage.local.
//
// v2 shape: { version: 2, templates: [{ id, name, fields, fillNonEmpty }],
//             siteMemory: { [siteKey]: templateId }, lastTemplateId }
// Each field keeps the v1 model (ideation #3, DNS-style): ONE canonical value plus
// a flat alias list resolved at fill time; `autocomplete` carries the HTML token(s)
// for the highest-confidence match; `sensitive: true` is never auto-filled.
// `kind: "boolean"` marks yes/no answers — the only fields allowed to drive a
// lone checkbox (R3).
//
// Migration and site-key logic are pure functions so they're node-testable
// without chrome APIs (tests/storage-migrate.test.mjs).

export const STORAGE_KEY = "quickfill_profile";

// `excludes`: label fragments that veto a match — "Name Pronunciation" is not
// the name field. Matched as normalized substrings of the control's label.
//
// Demographic answers (pronouns .. disability) ship empty like every other
// field: nothing is filled until the user types an answer for them.
export const DEFAULT_FIELDS = [
  {
    key: "firstName",
    label: "First name",
    value: "",
    autocomplete: [
      "given-name"
    ],
    aliases: [
      "first name",
      "given name",
      "firstname",
      "fname",
      "legal first name",
      "first"
    ],
    sensitive: false,
    excludes: [
      "preferred"
    ]
  },
  {
    key: "lastName",
    label: "Last name",
    value: "",
    autocomplete: [
      "family-name"
    ],
    aliases: [
      "last name",
      "family name",
      "surname",
      "lastname",
      "lname",
      "legal last name",
      "last"
    ],
    sensitive: false
  },
  {
    key: "fullName",
    label: "Full name",
    value: "",
    autocomplete: [
      "name"
    ],
    aliases: [
      "full name",
      "name",
      "your name",
      "legal name",
      "full legal name",
      "candidate name",
      "first and last name",
      "legal first and last name"
    ],
    sensitive: false,
    excludes: [
      "pronunciation",
      "pronounce",
      "preferred",
      "company",
      "employer",
      "school",
      "university",
      "referr",
      "emergency",
      "manager",
      "user name",
      "username",
      "file"
    ]
  },
  {
    key: "preferredName",
    label: "Preferred name",
    value: "",
    autocomplete: [],
    aliases: [
      "preferred name",
      "preferred first name",
      "preferred first and last name",
      "nickname",
      "name you d prefer",
      "what would you like us to call you",
      "goes by"
    ],
    sensitive: false
  },
  {
    key: "email",
    label: "Email",
    value: "",
    autocomplete: [
      "email"
    ],
    aliases: [
      "email",
      "email address",
      "e-mail",
      "your email"
    ],
    sensitive: false
  },
  {
    key: "phone",
    label: "Phone",
    value: "",
    autocomplete: [
      "tel"
    ],
    aliases: [
      "phone",
      "phone number",
      "mobile",
      "telephone",
      "tel",
      "cell",
      "contact number",
      "mobile number"
    ],
    sensitive: false
  },
  {
    key: "location",
    label: "Location (city, state, country)",
    value: "",
    autocomplete: [
      "address-level2"
    ],
    aliases: [
      "location",
      "city",
      "where are you located",
      "current location",
      "city state",
      "city country",
      "town",
      "based in",
      "where are you based",
      "location city",
      "city and state",
      "city state country"
    ],
    sensitive: false,
    excludes: [
      "relocat"
    ]
  },
  {
    key: "country",
    label: "Country",
    value: "",
    autocomplete: [
      "country-name"
    ],
    aliases: [
      "country",
      "country of residence",
      "current country"
    ],
    sensitive: false,
    excludes: [
      "passport",
      "citizenship",
      "country code"
    ]
  },
  {
    key: "state",
    label: "State / province",
    value: "",
    autocomplete: [
      "address-level1"
    ],
    aliases: [
      "state",
      "province",
      "state or province",
      "state province",
      "region"
    ],
    sensitive: false
  },
  {
    key: "zip",
    label: "ZIP / postal code",
    value: "",
    autocomplete: [
      "postal-code"
    ],
    aliases: [
      "zip",
      "zip code",
      "postal code",
      "postcode",
      "zip postal code"
    ],
    sensitive: false
  },
  {
    key: "linkedin",
    label: "LinkedIn URL",
    value: "",
    autocomplete: [
      "url"
    ],
    aliases: [
      "linkedin",
      "linkedin url",
      "linkedin profile",
      "linkedin link",
      "linkedin profile url"
    ],
    sensitive: false,
    excludes: [
      "how did you hear"
    ]
  },
  {
    key: "github",
    label: "GitHub URL",
    value: "",
    autocomplete: [],
    aliases: [
      "github",
      "github url",
      "github profile",
      "github link",
      "github profile url"
    ],
    sensitive: false
  },
  {
    key: "portfolio",
    label: "Portfolio / website URL",
    value: "",
    autocomplete: [
      "url"
    ],
    aliases: [
      "portfolio",
      "portfolio url",
      "website",
      "personal website",
      "portfolio link",
      "personal site",
      "other website",
      "website url",
      "website portfolio"
    ],
    sensitive: false
  },
  {
    key: "twitter",
    label: "X / Twitter URL",
    value: "",
    autocomplete: [],
    aliases: [
      "twitter",
      "twitter url",
      "x",
      "x profile",
      "twitter profile",
      "twitter x",
      "twitter handle"
    ],
    sensitive: false
  },
  {
    key: "currentCompany",
    label: "Current company",
    value: "",
    autocomplete: [
      "organization"
    ],
    aliases: [
      "current company",
      "company",
      "company name",
      "current employer",
      "employer",
      "most recent company",
      "most recent employer",
      "organization"
    ],
    sensitive: false
  },
  {
    key: "currentTitle",
    label: "Current job title",
    value: "",
    autocomplete: [
      "organization-title"
    ],
    aliases: [
      "job title",
      "current title",
      "current job title",
      "most recent job title",
      "title",
      "current role"
    ],
    sensitive: false
  },
  {
    key: "workAuthorization",
    label: "Authorized to work (yes/no)",
    value: "",
    autocomplete: [],
    aliases: [
      "authorized to work",
      "work authorization",
      "legally authorized",
      "authorized to work in the united states",
      "right to work",
      "authorization to work",
      "eligible to work",
      "legal right to work",
      "legally authorised",
      "authorised to work",
      "right to work in"
    ],
    sensitive: false,
    kind: "boolean",
    excludes: [
      "sponsor",
      "work permit",
      "require work authorization",
      "require a work authorization"
    ],
    countryScoped: true
  },
  {
    key: "sponsorship",
    label: "Needs visa sponsorship (yes/no)",
    value: "",
    autocomplete: [],
    aliases: [
      "sponsorship",
      "visa sponsorship",
      "require sponsorship",
      "need sponsorship",
      "immigration sponsorship",
      "sponsor",
      "work permit",
      "require work authorization",
      "work visa"
    ],
    sensitive: false,
    kind: "boolean",
    excludes: [
      "without"
    ],
    countryScoped: true
  },
  {
    key: "relocation",
    label: "Willing to relocate (yes/no)",
    value: "",
    autocomplete: [],
    aliases: [
      "relocate",
      "relocation",
      "willing to relocate",
      "open to relocation"
    ],
    sensitive: false,
    kind: "boolean"
  },
  {
    key: "over18",
    label: "At least 18 years old (yes/no)",
    value: "",
    autocomplete: [],
    aliases: [
      "18 years",
      "age of 18",
      "at least 18",
      "over 18",
      "18 or older",
      "18 years of age or older"
    ],
    sensitive: false,
    kind: "boolean"
  },
  {
    key: "previouslyEmployed",
    label: "Worked at this company before (yes/no)",
    value: "",
    autocomplete: [],
    aliases: [
      "previously worked",
      "previously been employed",
      "previously employed",
      "ever worked for",
      "ever worked at",
      "worked here before",
      "currently working at",
      "former employee",
      "been employed by",
      "previously worked for",
      "previously worked at",
      "worked for us before"
    ],
    sensitive: false,
    kind: "boolean"
  },
  {
    key: "howHeard",
    label: "How did you hear about us",
    value: "",
    autocomplete: [],
    aliases: [
      "how did you hear",
      "where did you hear",
      "where did you first hear",
      "how did you first hear",
      "how did you learn about",
      "how did you first learn about",
      "how you heard",
      "how did you find",
      "referral source"
    ],
    sensitive: false
  },
  {
    key: "salary",
    label: "Salary expectation",
    value: "",
    autocomplete: [],
    aliases: [
      "desired salary",
      "salary expectation",
      "salary expectations",
      "salary range",
      "expected salary",
      "expected compensation",
      "compensation range",
      "compensation expectation",
      "compensation expectations",
      "salary requirements",
      "expected annual salary",
      "annual salary expectation",
      "desired compensation",
      "expected base salary",
      "expected total base pay",
      "expected base pay",
      "base pay expectation",
      "pay expectations"
    ],
    sensitive: false,
    excludes: [
      "current salary",
      "current annual",
      "current base",
      "current compensation"
    ]
  },
  {
    key: "school",
    label: "School / university",
    value: "",
    autocomplete: [],
    aliases: [
      "school",
      "university",
      "college",
      "college or university",
      "school name",
      "school attended",
      "university attended",
      "college attended",
      "university or school"
    ],
    sensitive: false
  },
  {
    key: "degree",
    label: "Degree",
    value: "",
    autocomplete: [],
    aliases: [
      "degree",
      "highest education",
      "highest level of education",
      "education level",
      "level of education",
      "highest level of completed education",
      "highest level of education completed",
      "education completed",
      "highest degree"
    ],
    sensitive: false
  },
  {
    key: "discipline",
    label: "Field of study",
    value: "",
    autocomplete: [],
    aliases: [
      "discipline",
      "field of study",
      "major",
      "area of study"
    ],
    sensitive: false
  },
  {
    key: "pronouns",
    label: "Pronouns",
    value: "",
    autocomplete: [],
    aliases: [
      "pronouns",
      "pronoun"
    ],
    sensitive: false
  },
  {
    key: "gender",
    label: "Gender",
    value: "",
    autocomplete: [],
    aliases: [
      "gender",
      "gender identity",
      "sex"
    ],
    sensitive: false,
    excludes: [
      "transgender"
    ]
  },
  {
    key: "transgender",
    label: "Identify as transgender (yes/no)",
    value: "",
    autocomplete: [],
    aliases: [
      "transgender",
      "transgender experience"
    ],
    sensitive: false,
    kind: "boolean"
  },
  {
    key: "orientation",
    label: "Sexual orientation",
    value: "",
    autocomplete: [],
    aliases: [
      "sexual orientation",
      "orientation"
    ],
    sensitive: false
  },
  {
    key: "hispanic",
    label: "Hispanic or Latino (yes/no)",
    value: "",
    autocomplete: [],
    aliases: [
      "hispanic latino",
      "are you hispanic",
      "hispanic or latino"
    ],
    sensitive: false,
    kind: "boolean",
    excludes: [
      "race",
      "ethnicit"
    ]
  },
  {
    key: "race",
    label: "Race / ethnicity",
    value: "",
    autocomplete: [],
    aliases: [
      "race",
      "ethnicity",
      "racial",
      "ethnic",
      "ethnicities",
      "race ethnicity"
    ],
    sensitive: false
  },
  {
    key: "veteran",
    label: "Veteran status",
    value: "",
    autocomplete: [],
    aliases: [
      "veteran",
      "veteran status",
      "protected veteran",
      "military"
    ],
    sensitive: false
  },
  {
    key: "disability",
    label: "Disability status",
    value: "",
    autocomplete: [],
    aliases: [
      "disability",
      "disability status",
      "disabilities"
    ],
    sensitive: false
  }
];

// Multi-tenant ATS hosts where one host serves many employers: the first path
// segment (the company slug) joins the site key so a template choice on
// company A never leaks to company B (KTD4).
export const MULTI_TENANT_HOSTS = ["boards.greenhouse.io", "job-boards.greenhouse.io", "jobs.lever.co", "jobs.ashbyhq.com"];

function newId() {
  return globalThis.crypto?.randomUUID
    ? crypto.randomUUID()
    : "t_" + Math.random().toString(36).slice(2, 10);
}

export function freshTemplate(name = "Default") {
  return { id: newId(), name, fields: structuredClone(DEFAULT_FIELDS), fillNonEmpty: false };
}

function freshState() {
  const t = freshTemplate();
  return { version: 2, defaultsVersion: DEFAULTS_VERSION, templates: [t], siteMemory: {}, lastTemplateId: t.id };
}

// ---- pure: site key from the top-level tab URL (never a frame origin) ----
export function siteKeyFor(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (MULTI_TENANT_HOSTS.includes(u.hostname)) {
    const seg = u.pathname.split("/").filter(Boolean)[0];
    if (seg) return u.origin + "/" + seg;
  }
  // Non-http(s) schemes (chrome://) report origin "null" — key on scheme+host instead.
  return u.origin && u.origin !== "null" ? u.origin : u.protocol + "//" + u.host;
}

// Bumped whenever DEFAULT_FIELDS gains fields or aliases; a stored state with
// an older number gets the additions merged in once (never a removal, never
// a value change).
export const DEFAULTS_VERSION = 2;

// ---- pure: fold newer shipped defaults into a stored template ----
// Missing default fields are inserted at their default position; existing
// ones gain new aliases / excludes / kind. Values, custom fields, removed
// aliases the user re-added, and the sensitive flag are left alone.
export function mergeDefaults(template) {
  const byKey = new Map(template.fields.map((f) => [f.key, f]));
  for (const d of DEFAULT_FIELDS) {
    const f = byKey.get(d.key);
    if (!f) continue;
    const have = new Set((f.aliases || []).map((x) => x.toLowerCase()));
    f.aliases = [...(f.aliases || []), ...d.aliases.filter((x) => !have.has(x.toLowerCase()))];
    if (d.excludes) f.excludes = [...new Set([...(f.excludes || []), ...d.excludes])];
    if (d.kind && !f.kind) f.kind = d.kind;
    if (d.countryScoped) f.countryScoped = true;
    if (!(f.autocomplete || []).length && d.autocomplete.length) f.autocomplete = [...d.autocomplete];
  }
  const out = [];
  const placed = new Set();
  for (const d of DEFAULT_FIELDS) {
    out.push(byKey.get(d.key) || structuredClone(d));
    placed.add(d.key);
  }
  for (const f of template.fields) if (!placed.has(f.key)) out.push(f);
  template.fields = out;
  return template;
}

function withDefaults(state) {
  if ((state.defaultsVersion || 1) < DEFAULTS_VERSION) {
    state.templates.forEach(mergeDefaults);
    state.defaultsVersion = DEFAULTS_VERSION;
  }
  return state;
}

// ---- pure: any stored value -> valid v2 state (lossless for v1) ----
export function migrateState(stored) {
  return withDefaults(migrateShape(stored));
}

function migrateShape(stored) {
  if (!stored) return freshState();
  // v1: top-level fields array, no version
  if (!stored.version && Array.isArray(stored.fields)) {
    const t = {
      id: newId(),
      name: "Default",
      fields: structuredClone(stored.fields),
      fillNonEmpty: !!stored.fillNonEmpty,
    };
    return { version: 2, templates: [t], siteMemory: {}, lastTemplateId: t.id };
  }
  if (stored.version === 2 && Array.isArray(stored.templates) && stored.templates.length) {
    const state = structuredClone(stored);
    const ids = new Set(state.templates.map((t) => t.id));
    state.siteMemory = Object.fromEntries(
      Object.entries(state.siteMemory || {}).filter(([, id]) => ids.has(id))
    );
    if (!ids.has(state.lastTemplateId)) state.lastTemplateId = state.templates[0].id;
    return state;
  }
  return freshState();
}

// ---- pure: template CRUD on a v2 state (mutate the passed state, return it) ----
export function createTemplate(state, name, fromTemplateId) {
  const src = fromTemplateId && state.templates.find((t) => t.id === fromTemplateId);
  const t = src
    ? { id: newId(), name, fields: structuredClone(src.fields), fillNonEmpty: src.fillNonEmpty }
    : freshTemplate(name);
  if (!src) t.name = name;
  state.templates.push(t);
  // KTD5: only a manual popup choice moves lastTemplateId — creating a (still
  // empty) template in Options must not hijack the fill precedence chain.
  return t;
}

export function renameTemplate(state, templateId, name) {
  const t = state.templates.find((t) => t.id === templateId);
  if (t) t.name = name;
  return t;
}

// Refuses to delete the last remaining template; prunes site memory and
// repoints lastTemplateId. Returns true when deleted.
export function deleteTemplate(state, templateId) {
  if (state.templates.length <= 1) return false;
  const i = state.templates.findIndex((t) => t.id === templateId);
  if (i < 0) return false;
  state.templates.splice(i, 1);
  state.siteMemory = Object.fromEntries(
    Object.entries(state.siteMemory).filter(([, id]) => id !== templateId)
  );
  if (state.lastTemplateId === templateId) state.lastTemplateId = state.templates[0].id;
  return true;
}

export function setSiteMemory(state, siteKey, templateId) {
  if (siteKey) state.siteMemory[siteKey] = templateId;
  state.lastTemplateId = templateId;
}

// Template pick per page (KTD5): site memory -> last-used -> first. Pure;
// tolerates stale ids (falls through the chain).
export function selectTemplate({ templates, siteMemory, lastTemplateId }, siteKey) {
  const byId = (id) => templates.find((t) => t.id === id);
  return (siteKey && byId((siteMemory || {})[siteKey])) || byId(lastTemplateId) || templates[0];
}

export function activeTemplate(state) {
  return state.templates.find((t) => t.id === state.lastTemplateId) || state.templates[0];
}

// ---- chrome-backed API ----
export async function loadState() {
  const res = await chrome.storage.local.get(STORAGE_KEY);
  const state = migrateState(res[STORAGE_KEY]);
  if (JSON.stringify(state) !== JSON.stringify(res[STORAGE_KEY])) await saveState(state);
  return state;
}

export async function saveState(state) {
  await chrome.storage.local.set({ [STORAGE_KEY]: state });
}

export async function resetTemplate(state, templateId) {
  const t = state.templates.find((t) => t.id === templateId);
  if (t) {
    t.fields = structuredClone(DEFAULT_FIELDS);
    t.fillNonEmpty = false;
  }
  await saveState(state);
  return t;
}
