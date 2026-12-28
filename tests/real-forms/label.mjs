// Turn fields-dump.json into truth.json: one category per question.
// Rules below are a first pass only — truth.json is the reviewed ground truth
// and carries hand overrides (OVERRIDES) where a rule would mislabel.
//   category = a PERSONA key  -> the profile answers it; must end up correct
//   "none"                   -> job-specific / consent / essay; must stay untouched
//   "file"                   -> upload; out of scope, excluded
//   "skip"                   -> genuinely ambiguous; excluded
import fs from "node:fs";
import path from "node:path";
import { HERE } from "./lib.mjs";
import { ORACLE } from "./persona.mjs";

const RULES = [
  [/consent|acknowledge|by checking|by selecting|by submitting|by clicking|arbitrat|double-check|privacy|i agree|stay connected|contact me about future|follow-up choice/, "none"],
  [/^if |if (other|not|no|yes|you selected)|please specify|^$/, "none"],
  [/pronunciation|lgbtq|first-generation|passport|security clearance|export control|replit profile|other links|how did you apply/, "none"],
  [/preferred (first )?name|name you'd prefer|what would you like us to call/, "preferredName"],
  [/^first name$/, "firstName"],
  [/^last name$/, "lastName"],
  [/^(full name|name|legal name)$/, "fullName"],
  [/^email$/, "email"],
  [/^phone( number)?$/, "phone"],
  [/how did you (first )?(hear|learn)|where did you (first )?hear|how you heard/, "howHeard"],
  [/linkedin/, "linkedin"],
  [/github/, "github"],
  [/twitter|^x$/, "twitter"],
  [/^(website|portfolio|portfolio url|other website|website\/portfolio|personal website or portfolio url)$/, "portfolio"],
  [/(current|most recent).*company/, "company"],
  [/job title/, "title"],
  [/zip code|postal/, "zip"],
  [/^country$|country of residence/, "country"],
  [/state or canadian province/, "state"],
  [/^(location|location \(city\)|current location|where are you based\?|\(city, country\)|from where do you intend to work\?)$/, "location"],
  [/pronouns/, "pronouns"],
  [/transgender/, "transgender"],
  [/sexual orientation/, "orientation"],
  [/disab/, "disability"],
  [/veteran|military/, "veteran"],
  [/are you hispanic/, "hispanic"],
  [/\brac(e|ial)\b|ethnic/, "race"],
  [/gender/, "gender"],
  [/sponsor/, "sponsorship"],
  [/authoriz/, "workAuth"],
  [/relocat/, "relocate"],
  [/\b18\b/, "over18"],
  [/(worked|employed|working) (for|at)\b|previously been employed/, "prevEmployee"],
  [/university|college|^school$/, "school"],
  [/^degree$|highest (level of )?education/, "degree"],
  [/^discipline$|field of study|major field/, "discipline"],
  [/salary|compensation range/, "salary"],
];

// form id -> question prefix -> category. Reviewed by hand.
const OVERRIDES = {
  // long option lists were truncated in the dump; Texas / United States are present on the live control
  "gh-affirm": { "Do you now, or will you in the future, require immigration sponsorship to work for Affirm in Canada": "skip", "Which U.S. State or Canadian Province": "state" },
  // Replit's HQ question carries the instruction: if open to relocation, select "Yes".
  "ab-replit": { "If not currently in the Bay Area, are you willing to relocate": "relocate", "Are you able to work from our Foster City": "relocate" },
  "lv-veeva": { "Are you legally authorized to work in Spain": "none" },
  "gh-discord": { "Are you currently based in or willing to relocate": "skip" },
  "gh-vercel": { "Are you currently based in any of these countries": "country" },
  // Both ask "based nearby, or able/open to relocate?" — the persona is, so Yes.
  "gh-reddit": { "If not, tell us a bit more": "none", "The person in this role is required": "relocate" },
  "ab-ramp": { "Where do you plan on working from": "location" },
  // labelled "Location" but its help text reads "Country you're currently residing in"
  "ab-elevenlabs": { "Location": "country" },
  "gh-anthropic": { "What is the address from which you plan": "none" },
  "lv-palantir": { "Are you eligible to obtain": "none" },
  "ab-linear": { "Have you worked in-house": "none" },
  "gh-gitlab": { "GitLab employs team members in Poland": "none", "What is your current country of residence": "country", "Are you subject to any employment agreements": "none" },
};

// Held-out forms: labels reviewed by hand before the extension was ever run on them.
Object.assign(OVERRIDES, {
  "gh-robinhood": {
    "Have you ever worked for Robinhood": "prevEmployee",
    "Are you legally eligible to work": "workAuth",
    "Will you now (or in the future) require a work permit": "sponsorship", // a "do you need sponsorship" question: No
  },
  "gh-cloudflare": {
    "Would you like to include your LinkedIn profile, personal website or blog": "anyLink",
    "Do you currently live or are you willing to relocate": "relocate",
  },
  "lv-gohighlevel": {
    "What is your current annual salary": "none", // the persona only has an expectation
    "Will you now or in the future require sponsorship for employment (e.g., work visa, visa transfer) in Indi": "skip",
  },
  "ab-lovable": {
    "Email ID": "email",
    "Do you currently have the legal right to work": "workAuth",
    "What are your compensation expectations": "salary",
  },
  "ab-cohere": { "Do you, now or in the future, require sponorship": "sponsorship" },
  "ab-harvey": {
    "Legal First and Last Name": "fullName",
    "Preferred Last Name": "skip",
    "Current or Most Recent Employer": "company",
  },
});

// Second held-out batch: again labelled by hand before any run.
Object.assign(OVERRIDES, {
  "gh-calendly": { "Calendly is registered as an employer": "state" },
  "gh-gemini": { "What is your highest level of completed education": "degree", "Have you been employed by Gemini": "prevEmployee" },
  "gh-intercom": {
    "Are you authorised to work in the country in which this role is located": "workAuth",
    "Current Location": "state", // options are regions; the persona's is "US - Texas"
    "If you are not located in the city listed on this job, are you willing to relocate": "relocate",
  },
  "gh-twitch": { "Are you currently a Twitch employee": "prevEmployee", "What is your expected total base pay compensation": "salary" },
  "gh-scaleai": { "Who is your current or most recent employer": "company" },
  "lv-binance": { "LinkedIn account or any other links URL": "anyLink", "Where do you currently live": "country" },
  "lv-nium": { "What are your compensation expectations": "salary", "Do you have the legal right to work in the country this role is based": "workAuth" },
  "lv-pointclickcare": { "Are you legally authorized to work in Canada": "none", "Would you require future sponsorship in order to work for our company in Canada": "skip" },
  "lv-coupa": { "Do you have any relatives, household members": "none", "What is your highest level of education completed": "degree" },
  "ab-openai": { "Where are you currently located": "location" },
  "ab-attio": { "GitHub URL or Personal Website": "anyLink", "Contact number": "phone", "Do you currently have right to work": "workAuth" },
  "ab-hex": { "City and state that you are based out of": "location" },
});

const dump = JSON.parse(fs.readFileSync(path.join(HERE, "fields-dump.json"), "utf8"));
const truth = {};
for (const [id, fields] of Object.entries(dump)) {
  truth[id] = fields.map((f) => {
    let category = "none";
    let why = "";
    if (f.kind === "file") category = "file";
    else {
      const q = f.question.toLowerCase();
      const hit = RULES.find(([re]) => re.test(q));
      if (hit) category = hit[1];
      // A listed choice with no option the persona could truthfully pick is
      // unanswerable: the right outcome is leaving it alone.
      if (ORACLE[category] && f.kind !== "text" && f.options.length && !f.options.some((o) => ORACLE[category](o))) {
        why = "no matching option";
        category = "none";
      }
      for (const [prefix, cat] of Object.entries(OVERRIDES[id] || {})) {
        if (f.question.startsWith(prefix)) {
          category = cat;
          why = "";
        }
      }
    }
    return { key: f.key, kind: f.kind, question: f.question, options: f.options, category, ...(why && { why }) };
  });
}
fs.writeFileSync(path.join(HERE, "truth.json"), JSON.stringify(truth, null, 1));
const counts = {};
for (const fs_ of Object.values(truth)) for (const f of fs_) counts[f.category] = (counts[f.category] || 0) + 1;
console.log(counts);
