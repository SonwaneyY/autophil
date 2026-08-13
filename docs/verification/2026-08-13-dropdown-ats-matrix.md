# Dropdown driver — ATS behavior matrix (2026-08-13)

> **Update (same day):** both gaps below are FIXED — typeahead driver + unlabeled-widget
> label fallback landed in src/fill.js. Re-smoke results:
> - **Ashby (Ambrook) Location: PASS** — "Location" resolved via preceding-sibling
>   fallback (85), typed query "New York" rendered options, committed
>   "New York, United States", 4.4s, verified live.
> - **Lever location:** engine writes the value; when Lever's geocoder rejects and
>   clears it (behavior observed to vary between visits), the recovery pass re-drives
>   it as a typeahead — verified against the fixture geocoder clone; on the live
>   re-smoke Lever accepted the plain write outright (value persisted through a real
>   click+Tab blur), so the recovery path stayed idle by design.
> - Fixture gained three widgets covering all new paths (search-driven combobox,
>   unlabeled combobox, rejecting geocoder); all pass, full regression intact
>   (13 filled / 6 skipped, guards hold). All 5 node suites green.
> - Note for throttled/background tabs: synthetic typing is dispatched as one burst
>   (per-char timers get clamped to ~1s in background tabs and would blow the budget).

Scope: dropdown function only (native `<select>`, ARIA combobox driver, dropdown-like
widgets). Engine injected verbatim from `src/fill.js` @ f265b2d into live pages in
Chrome, invoked exactly as `src/popup.js` does. Nothing submitted on any page.

## Matrix

| ATS | Page | Dropdown widgets present | Detection | Open / options | Match | Commit | Verdict |
|---|---|---|---|---|---|---|---|
| Ashby (Sierra posting) | jobs.ashbyhq.com/Sierra/…/application | **None** — 0 `<select>`, 0 ARIA combobox, 0 listbox popups; all 8 choice questions render as radio groups | n/a | n/a | n/a | n/a | N/A — no dropdowns to drive; choice questions belong to the radio driver |
| Ashby (Ambrook posting) | jobs.ashbyhq.com/ambrook/…/application | 1 searchable-select (`input[role=combobox][aria-haspopup=listbox]`, "Start typing...") — the Location question | ✅ classified combobox | ❌ open events alone render **zero** options (search-driven) | ✅ once typed: "New York, NY, United States" → "New York, United States" (100) over 4 near-misses | ✅ synthetic click commits (`value` set, menu closes) | **GAP ×2** — (A) no label wiring: question "Location" is only a preceding sibling, so the field matcher scores 0 and the driver never runs; (B) options need typed query, which the driver doesn't do |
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

- Sierra posting: every single-select question renders as a visible radio group —
  no dropdown machinery at all. Radio driver's territory.
- Ambrook posting: the Location question is Ashby's searchable-select — a
  textbook ARIA combobox (`role=combobox`, `aria-haspopup=listbox`,
  `aria-autocomplete=list`) that our classifier detects correctly. Two gaps stop
  the driver:
  - **Gap A — label discovery.** The input has no id, no `label[for]`, no
    wrapping label, no `aria-label(ledby)`, no name; placeholder is
    "Start typing...". The question text ("Location") sits in a preceding
    sibling, exactly where `groupQuestionText` looks for radio groups — but
    `labelTextFor` (used for text/select/combobox) has no such fallback. Field
    match scores 0 → driver skips before opening.
  - **Gap B — search-driven options.** Open events + ArrowDown render zero
    options; the listbox populates only after a typed query. Verified per-char
    synthetic typing ("New York") renders 5 real `[role=option]` nodes.
  - Once typed, the rest of the pipeline works verbatim: matcher ranks
    "New York, United States" 100 vs near-misses (New York City 87, New York
    Mills 87, metro area 80), synthetic pointer/click commits, input `value`
    updates, menu closes. No trusted events needed.
- Both gaps fold into the typeahead-driver follow-up (same recipe as Lever's
  geocoder, plus a preceding-sibling label fallback for combobox field matching).
