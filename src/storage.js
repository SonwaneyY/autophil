// Profile storage: canonical fields + alias table, persisted in chrome.storage.local.
//
// Model (ideation #3, DNS-style): each field has ONE canonical value plus a flat list
// of aliases (label variants) resolved at fill time. Adding an alias is one array entry,
// never a duplicated value. `autocomplete` carries the HTML autocomplete token(s) for the
// highest-confidence match. `sensitive: true` fields are never auto-filled (safety bonus).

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
];

function freshProfile() {
  return { fields: structuredClone(DEFAULT_FIELDS), fillNonEmpty: false };
}

export async function loadProfile() {
  const res = await chrome.storage.local.get(STORAGE_KEY);
  const stored = res[STORAGE_KEY];
  if (stored && Array.isArray(stored.fields)) return stored;
  const profile = freshProfile();
  await saveProfile(profile);
  return profile;
}

export async function saveProfile(profile) {
  await chrome.storage.local.set({ [STORAGE_KEY]: profile });
}

export async function resetProfile() {
  const profile = freshProfile();
  await saveProfile(profile);
  return profile;
}
