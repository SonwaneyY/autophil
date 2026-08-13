# Dropdown driver — ATS behavior matrix (2026-08-13)

Scope: dropdown function only (native `<select>`, ARIA combobox driver, dropdown-like
widgets). Engine injected verbatim from `src/fill.js` @ f265b2d into live pages in
Chrome, invoked exactly as `src/popup.js` does. Nothing submitted on any page.

## Matrix

| ATS | Page | Dropdown widgets present | Detection | Open / options | Match | Commit | Verdict |
|---|---|---|---|---|---|---|---|
| Ashby | jobs.ashbyhq.com/Sierra/…/application | **None** — 0 `<select>`, 0 ARIA combobox, 0 listbox popups; all 8 choice questions render as radio groups | n/a | n/a | n/a | n/a | N/A — no dropdowns to drive; choice questions belong to the radio driver |
| Greenhouse | job-boards.greenhouse.io/fortrobotics/jobs/4721939005 | 12 react-select comboboxes (`input[role=combobox]`) + intl-tel-input country search | ✅ all 12 classified combobox | ✅ open events render portaled listbox (244 options on country, 2s wait not needed — options < 1.2s) | ✅ "United States" → "United States +1" (80); "No" → "No" (100) | ✅ sponsorship displays "No"; country widget committed US (+1 shown — widget displays dial code only) | **WORKS** |
| Lever | jobs.lever.co/zerohomes/…/apply | **None** — 0 `<select>`, 0 ARIA combobox; only dropdown-like control is the location geocoder typeahead (bare `input`, no ARIA) | typeahead classified as plain text (by design — no ARIA markers) | n/a | n/a | ❌ plain value-write rejected by widget | **GAP** — needs typeahead driver (fix path proven; task chip already filed) |

## Greenhouse detail (the one real dropdown workout)

- Targeted only non-demographic dropdowns: Country and visa sponsorship. The 10
  EEO/demographic comboboxes (gender, ethnicity, orientation, transgender,
  disability, veteran, EEOC set) matched no saved field and were left untouched —
  correct sensitive-adjacent behavior.
- Both fills committed on the first pass inside the 10s frame budget; untargeted
  widgets stayed at "Select...".
- Commit-verification nuance: react-select re-renders its single-value node
  slower than our 150 ms verify window, so the text signal read empty and the
  commit was confirmed by the scoped menu-closed / aria-expanded signals instead.
  Both commits proved genuinely correct on later DOM read-back, so the scoped
  signals did their job — but on react-select the text signal contributes nothing
  at 150 ms. If a future ATS ignores clicks AND closes its menu, that combination
  could still false-positive; a ~300–500 ms re-check of the value node would make
  verification airtight. Noted as hardening, not a defect.
- Page quirk: Greenhouse's `label[for="country"]` ("Country*") is attached to the
  phone dial-code react-select whose options read "United States +1"; the matcher
  scored the right option anyway.

## Lever detail

- The location field (`input#location-input`) is a Google-style geocoder
  typeahead with zero ARIA markers. `setNativeValue` + events is rejected
  ("No location found", value cleared on blur).
- Proven synthetic recipe (no trusted events needed): per-char keydown → native
  setter append → `InputEvent('input', {data, inputType:'insertText'})` → keyup
  (~50 ms apart), wait ~2 s for suggestions, score with the existing matcher
  ("New York, NY, United States" vs "New York, NY, USA" = 100), pointer/click
  sequence on the best suggestion commits it.
- Follow-up task filed: typeahead driver in `fillForms` reusing combobox driver
  patterns (bounded wait, threshold, verified-commit-then-snapshot, serial).

## Ashby detail

- This posting renders every single-select question as a visible radio group —
  no dropdown machinery at all on the apply form. Dropdown driver has no work
  here; radio driver coverage is what matters on Ashby (verified separately on
  fixtures; live radio fill not exercised in this dropdown-only pass).
- Caveat: other Ashby postings may use their searchable-select widget for long
  option lists; this URL doesn't, so that variant remains untested.
