# Real-form smoke + fill-rate evidence

Verification Contract gates for `docs/plans/2026-07-29-001-feat-input-types-autofill-templates-plan.md`
(real-form smoke, fill-rate evidence, migration smoke, fixture smoke).

Method: Chrome for Testing 151 + puppeteer, extension loaded unpacked into a throwaway
profile; the real popup page drove each fill (scan → KTD8 gate → fill). Test data was
obviously fake ("Test Applicant" / test@example.com), nothing was ever submitted, and the
profile was discarded afterwards.

## Fill-rate: before / after (filled vs total candidate controls)

| Site | Page | Before | Popup result | Notes |
|---|---|---|---|---|
| Greenhouse | job-boards.greenhouse.io/gitlab/jobs/8503792002 (GitLab, Account Executive) | 0 / 20 | **Filled 8**, 12 left | first, last, email, phone, LinkedIn, full name + **2 custom dropdowns (country) via combobox driver**, marked no-undo |
| Lever | jobs.lever.co/palantir/…/apply (Palantir, Admin Business Partner) | 0 / 20 | **Filled 6**, 16 left | full name, email, phone, location, LinkedIn, website — all text drivers |
| Workday | nvidia.wd5.myworkdayjobs.com job page | 0 / 0 | Gate: "doesn't look like an application form", nothing written | Job-description page has no form; the actual Workday application sits behind account sign-in, which cannot be automated. **Workday interactive smoke not run — needs a user session; treat per plan as the per-ATS follow-up trigger, not silent shipment.** |

Dropdown evidence: both Greenhouse country dropdowns are ARIA-combobox widgets with portaled
options; the driver opened, scored, clicked, and verified them on the live page (R4).
KTD8 gate evidence: the Workday description page and a single-input search page both got
zero writes.

## Extension-level suite (same rig, 22/22 checks)

- Migration: raw v1 object seeded into `chrome.storage.local`, options page reload →
  v2 written by `loadState`, single "Default" template, every field/value/sensitive
  flag/`fillNonEmpty` intact, editable in the template bar (R12).
- Fixture (`tests/fixtures/form.html`) through the real popup: instant fill on open, expanded
  results, no-undo badges on combo rows, switcher visible; radio/checkbox/select/combobox all
  correct; sensitive + prefilled + unmatched controls untouched.
- Re-open popup → prior fill re-discovered, not re-run; template switch → undo + refill with
  the other template's values + site memory written; undo restores originals; after undo,
  re-open does not auto-fill; search-box page not written (KTD8); chrome:// page → graceful error.

Node suites (`tests/*.test.mjs`): match, parity (KTD2 gate), fill-logic, storage-migrate,
template-select — all passing.

Found during smoke and fixed: Greenhouse now serves boards from `job-boards.greenhouse.io`;
added to `MULTI_TENANT_HOSTS` so per-company site keys keep working there.
