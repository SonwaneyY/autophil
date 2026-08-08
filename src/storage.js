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

export const DEFAULT_FIELDS = [
  {
    key: "firstName",
    label: "First name",
    value: "",
    autocomplete: ["given-name"],
    aliases: ["first name", "given name", "firstname", "fname", "legal first name", "first"],
    sensitive: false,
  },
  {
    key: "lastName",
    label: "Last name",
    value: "",
    autocomplete: ["family-name"],
    aliases: ["last name", "family name", "surname", "lastname", "lname", "legal last name", "last"],
    sensitive: false,
  },
  {
    key: "fullName",
    label: "Full name",
    value: "",
    autocomplete: ["name"],
    aliases: ["full name", "name", "your name", "legal name", "full legal name", "candidate name"],
    sensitive: false,
  },
  {
    key: "email",
    label: "Email",
    value: "",
    autocomplete: ["email"],
    aliases: ["email", "email address", "e-mail", "your email"],
    sensitive: false,
  },
  {
    key: "phone",
    label: "Phone",
    value: "",
    autocomplete: ["tel"],
    aliases: ["phone", "phone number", "mobile", "telephone", "tel", "cell", "contact number", "mobile number"],
    sensitive: false,
  },
  {
    key: "location",
    label: "Location",
    value: "",
    autocomplete: ["address-level2"],
    aliases: ["location", "city", "where are you located", "current location", "city state", "town", "based in"],
    sensitive: false,
  },
  {
    key: "linkedin",
    label: "LinkedIn URL",
    value: "",
    autocomplete: ["url"],
    aliases: ["linkedin", "linkedin url", "linkedin profile", "linkedin link"],
    sensitive: false,
  },
  {
    key: "portfolio",
    label: "Portfolio URL",
    value: "",
    autocomplete: ["url"],
    aliases: ["portfolio", "portfolio url", "website", "personal website", "portfolio link", "personal site"],
    sensitive: false,
  },
  {
    key: "workAuthorization",
    label: "Authorized to work (yes/no)",
    value: "",
    kind: "boolean",
    autocomplete: [],
    aliases: ["authorized to work", "work authorization", "legally authorized", "authorized to work in the united states", "right to work"],
    sensitive: false,
  },
  {
    key: "sponsorship",
    label: "Needs visa sponsorship (yes/no)",
    value: "",
    kind: "boolean",
    autocomplete: [],
    aliases: ["sponsorship", "visa sponsorship", "require sponsorship", "need sponsorship", "immigration sponsorship"],
    sensitive: false,
  },
  {
    key: "relocation",
    label: "Willing to relocate (yes/no)",
    value: "",
    kind: "boolean",
    autocomplete: [],
    aliases: ["relocate", "relocation", "willing to relocate", "open to relocation"],
    sensitive: false,
  },
];

// Multi-tenant ATS hosts where one host serves many employers: the first path
// segment (the company slug) joins the site key so a template choice on
// company A never leaks to company B (KTD4).
export const MULTI_TENANT_HOSTS = ["boards.greenhouse.io", "jobs.lever.co"];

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
  return { version: 2, templates: [t], siteMemory: {}, lastTemplateId: t.id };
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

// ---- pure: any stored value -> valid v2 state (lossless for v1) ----
export function migrateState(stored) {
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
  state.lastTemplateId = t.id;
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

// ---- v1 compatibility wrappers (deleted in U7 once popup/options use loadState) ----
export async function loadProfile() {
  const state = await loadState();
  const t = activeTemplate(state);
  return { fields: t.fields, fillNonEmpty: t.fillNonEmpty };
}

export async function saveProfile(profile) {
  const state = await loadState();
  const t = activeTemplate(state);
  t.fields = profile.fields;
  t.fillNonEmpty = !!profile.fillNonEmpty;
  await saveState(state);
}

export async function resetProfile() {
  const state = await loadState();
  const t = await resetTemplate(state, activeTemplate(state).id);
  return { fields: t.fields, fillNonEmpty: t.fillNonEmpty };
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
