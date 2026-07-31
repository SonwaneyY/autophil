---
title: "Input-Type Coverage, Instant Fill, and Preset Templates - Plan"
type: feat
date: 2026-07-29
artifact_contract: ce-unified-plan/v1
artifact_readiness: implementation-ready
product_contract_source: ce-plan-bootstrap
execution: code
---

# Input-Type Coverage, Instant Fill, and Preset Templates - Plan

## Goal Capsule

- **Objective:** AutoPhil fills dropdowns (native and custom), radio groups, and checkboxes with fuzzy option matching; fills automatically the moment the popup opens on form-like pages; and supports multiple preset answer templates with per-site memory and a visible switcher.
- **Authority:** this plan's Product Contract > STRATEGY.md > repo conventions. The AI qualitative-answers plan (`docs/plans/2026-06-29-001-feat-ai-qualitative-answers-plan.md`) is unrelated work; do not touch `src/ai/` concerns here.
- **Execution profile:** work units in dependency order U1 → U2/U3 (parallel) → U4 → U5 → U6/U7. Pure-logic units are test-first with node checks; DOM units verify against the fixture page plus real ATS smoke.
- **Stop conditions:** stop and surface if (a) custom-widget interaction requires new manifest permissions, (b) the storage migration cannot be made lossless, or (c) auto-fill-on-open conflicts with Chrome popup lifecycle in a way that requires a background service worker redesign.
- **Tail ownership:** implementer removes dead code from abandoned approaches before declaring done; plan file is not mutated at ship time.

---

## Product Contract

### Summary

Extend the deterministic fill engine beyond text inputs to selects, radios, checkboxes, and ARIA-pattern custom dropdowns using a shared local fuzzy option matcher; change the popup so opening it fills immediately (gated on the page actually looking like a form) and shows the filled-field list expanded; replace the single profile with named templates selected per site by remembered choice with last-used fallback and a prominent manual switcher.

### Problem Frame

Real job-application forms are mostly not plain text inputs. ATS platforms (Workday, Greenhouse, Lever) lean heavily on dropdowns — often custom click-to-open widgets rather than native `<select>` — plus radio groups and checkboxes. AutoPhil currently fills only text-like inputs and native selects with near-exact option matching, so on real forms most fields are left for the user, undercutting the product's north-star fill rate (STRATEGY.md Track 1). Separately, the current flow needs an extra "Fill this form" click after opening the popup, and a single answer set cannot serve users who apply with different resumes/roles — a form for a design role and a form for an engineering role want different answers.

### Requirements

**Input-type coverage**

- R1. Native `<select>` dropdowns fill with the best-matching option even when option text differs in spelling or form from the saved value (saved "New York, NY, United States" selects option "New York, New York, US").
- R2. Radio groups of any option count fill by matching the group's question text to a saved field and each option's label to the saved value.
- R3. Checkboxes fill: a lone checkbox is driven only by fields flagged as boolean-kind (yes/no/true/false answers — work authorization, sponsorship, relocation; new default fields added in U4), never by fuzzy matches against free-text fields; a same-name checkbox group checks every option whose label matches a comma-separated saved value.
- R4. Custom dropdown widgets (ARIA combobox/listbox pattern, react-select-style) fill by opening the widget, waiting for options to render, and selecting the closest match.
- R5. Option matching tolerates abbreviations (NY/New York, US/United States), punctuation, word order, and subset tokens; below a confidence threshold nothing is selected and the field counts as skipped.

**Instant-fill interaction**

- R6. Opening the popup runs the fill immediately — no button press — but only when the page passes the fill-worthiness gate (KTD8): the scan finds at least 2 accepted field matches including one non-generic field. Below the gate, the popup shows the manual "Fill this form" button as today, so opening the popup on a non-form page (search box, CRM, webmail) never writes to it. This gate is a deliberate trust trade-off: instant fill removes the review-before-write moment, so it fires only when the page unambiguously looks like an application form (preserves the "review is the product" identity in STRATEGY.md).
- R7. After auto-fill the popup shows the filled-field list expanded (label, value, confidence), with undo available.
- R8. With no saved answers, opening the popup shows the manage-answers prompt instead of attempting a fill.

**Preset templates**

- R9. Users can create, name, duplicate, and delete multiple templates, each a complete answer set.
- R10. On fill, the extension selects the template by precedence: per-site memory → last-used template → first template. The active template is always displayed prominently in the popup. (Score-based auto-selection is out for v1: role templates share identical field schemas and differ only in values, so field-match scoring cannot discriminate them — see KTD5.)
- R11. The popup shows the active template and offers a switcher; switching refills with the chosen template and remembers the choice for that site.
- R12. An existing single-profile install migrates losslessly to a "Default" template on first load after update.

**Preserved invariants**

- R13. `sensitive: true` fields are never auto-filled; nothing is ever submitted for the user; undo continues to work for every input type the engine writes (custom widgets best-effort, see KTD6).

### Scope Boundaries

- Date pickers, file uploads, and multi-select tag/token inputs are out.
- No AI or network calls in the matcher — matching stays local and deterministic (AI-assisted matching is a possible later layer, consistent with the strategy's local-first identity).
- No change to the AI qualitative-answers module scope.
- No auto-submit, ever.

#### Deferred to Follow-Up Work

- Teach-field memory (STRATEGY.md Track 2) — per-site selector learning; the `siteMemory` structure introduced here (KTD4) is a natural home for it later.
- Export/import JSON of templates.

---

## Planning Contract

### Key Technical Decisions

- KTD1 — **Shared pure matcher module (`src/match.js`), no AI.** One exported scoring function rates a saved value against a candidate option label: normalization (reuse `fill.js`'s lowercase/strip approach), token-set overlap, and a small equivalence table (US state abbreviations, common country forms, yes/no synonyms). Deterministic and offline preserves the local-first wedge; pure functions make it the most testable part of the plan. Used by select, radio, checkbox, combobox drivers, and template scoring.
- KTD2 — **`fillForms` becomes async with per-widget driver dispatch.** Element classification (text / native select / radio group / checkbox / custom combobox) routes to a driver. `chrome.scripting.executeScript` awaits a returned Promise, so the popup call site barely changes. The serialization constraint stands: everything injected stays self-contained inside the injected function. Matcher sharing is the data-passing variant: `src/match.js` exports the scoring function and the equivalence table; the injected function receives the table (and threshold) as a serialized arg, and a node parity gate asserts the injected scorer produces identical scores to the module on U1's acceptance pairs — drift between the tested code and the code that runs in pages is a test failure, not a silent divergence.
- KTD3 — **Custom-dropdown driver keys on ARIA patterns with a bounded wait.** Detection: `role="combobox"`, `aria-haspopup="listbox"`, or click-target adjacent to a `role="listbox"`; interaction: dispatch open (mouse/keyboard events), await option nodes via MutationObserver with a ~2s timeout, score visible options, click the winner, else dispatch close/Escape and count the field skipped. The observer watches `document.body`, not the widget subtree — Workday-style widgets portal their options to the body, where a widget-scoped observer sees nothing. Combobox interactions run **serially within a frame** (opening widget B while A is open dismisses A and corrupts A's wait); concurrency exists only across frames. A per-frame combobox budget (~10s total) bounds worst-case latency — widgets left when the budget expires count skipped. No per-ATS special cases in v1; heuristics stay generic ARIA.
- KTD4 — **Storage schema v2 with in-place migration.** `{ version: 2, templates: [{ id, name, fields, fillNonEmpty }], siteMemory: { [siteKey]: templateId }, lastTemplateId }`. `loadProfile` detects a v1 object (top-level `fields` array) and wraps it as the "Default" template. Save path always writes v2. **Site keys come from the top-level tab origin** (derived from `tab.url` in the popup — never frame origins, which diverge on cross-origin iframe embeds), plus the first path segment on known multi-tenant ATS hosts (`boards.greenhouse.io/<company>`, `jobs.lever.co/<company>`) so one company's template choice never leaks to every employer on a shared host; the host list is a small constant documented next to the key function.
- KTD5 — **Template selection = precedence chain, no scoring.** Site memory (by origin) → `lastTemplateId` → first template; manual popup choice writes both site memory and `lastTemplateId`. Score-based auto-selection was considered and dropped: scoring matches aliases/labels, never values, and role templates (design vs engineering) share identical field schemas — they score identically on virtually every page, so scoring degenerates to an arbitrary pick exactly where it matters. Revisit only if real usage shows last-used is frequently wrong; a page-content signal (e.g., job-title keywords) would be the follow-up, not field scoring.
- KTD6 — **Undo per input type is a typed snapshot in a first-seen map.** The page-side undo store is a per-element map that records only the first-seen prior state for the page session — subsequent fills never overwrite an element's existing snapshot, so undo always restores the user's original values even after repeated auto-fill runs (which are now the normal flow). Text/select: previous value. Radio/checkbox: previous checked-set of the group. Custom widget: previous visible selection text when readable; if the widget can't be reliably restored, the result row is marked non-undoable rather than pretending.
- KTD7 — **Instant fill lives in the popup, not a service worker.** The popup's load event triggers the same fill pipeline the button used. No new permissions, no background page. The "Fill" button becomes "Fill again" for re-runs after page changes.
- KTD8 — **Fill-worthiness gate before auto-fill.** Auto-fill on popup open fires only when the page scan finds ≥ 2 accepted matches (score ≥ threshold) including at least one non-generic field (not solely `fullName`/`email`-alias hits on generic labels like "name" or "search"). Below the gate, the popup renders the manual fill button and no write occurs. Rationale: popup opens are not always fill intent (status check, undo, template switch), and unconditioned auto-fill would write into search boxes, CRMs, and webmail — eroding the trust identity instant fill is supposed to serve.

### High-Level Technical Design

Fill pipeline with driver dispatch (U2/U3):

```mermaid
flowchart TB
  A[Popup opens] --> B{Any template<br>with values?}
  B -->|no| Z[Show manage prompt]
  B -->|yes| C[Inject page scan - all frames, MAIN world]
  C --> D2{Fill-worthy? KTD8:<br>2+ matches, 1 non-generic}
  D2 -->|no| Y[Show manual Fill button,<br>no write]
  D2 -->|yes| D[Pick template: site memory<br>else last-used else first]
  D --> E[For each candidate element]
  E --> F{Classify widget}
  F -->|text-like| G[setNativeValue]
  F -->|native select| H[Score options via matcher,<br>set + change event]
  F -->|radio group| I[Score option labels,<br>click best radio]
  F -->|checkbox| J[Boolean or per-option match,<br>set checked + events]
  F -->|custom combobox| K[Async driver - open, wait,<br>score, click option]
  G & H & I & J & K --> L[Record typed undo snapshot]
  L --> M[Popup renders expanded results<br>+ active template + switcher]
```

Custom-dropdown driver lifecycle (U3):

```mermaid
sequenceDiagram
  participant D as Driver
  participant W as Widget
  participant O as MutationObserver
  D->>W: focus + open events (click / ArrowDown)
  D->>O: observe for listbox option nodes
  alt options appear within timeout
    O-->>D: option elements
    D->>D: score each option label vs saved value
    alt best score >= threshold
      D->>W: click winning option
      W-->>D: selection committed (verify aria/value)
    else no confident match
      D->>W: Escape / close
      D-->>D: count skipped
    end
  else timeout (~2s)
    D->>W: Escape / close
    D-->>D: count skipped
  end
```

Directional guidance, not implementation specification — event choreography per widget library gets settled against the fixture page and real ATS forms during implementation.

### Assumptions

- Per-site memory plus last-used covers template relevance well enough for v1; no page-content semantic analysis (e.g., reading the job title) is needed.
- The real MV3 popup constraint is focus loss, not duration: the popup closes the instant the user clicks the page, while the injected fill keeps running in-page. The fill must therefore be idempotent and its results re-discoverable — the popup re-detects prior fill state on open (see U6) rather than assuming it observed the whole run.
- Generic ARIA heuristics cover enough of Greenhouse/Lever/Workday-style widgets to move fill rate without per-ATS branches; per-ATS special-casing is a follow-up if smoke tests show otherwise. The Workday smoke gate exists to disconfirm this cheaply before ship.

### Sequencing and phased delivery

Two independently shippable phases; U-IDs unchanged:

- **Phase A — fill quality + instant fill:** U1, U2, U3, and U6's instant-fill portion (auto-fill on open, gate, expanded results, undo) running against the existing single-profile storage via U4's compatibility wrapper. This is the quickest high-value win and doesn't wait on the template system.
- **Phase B — templates:** U4 (schema v2), U5 (selection precedence), U7 (options CRUD), and U6's switcher portion. Lands after Phase A verifies on real forms.

Rationale for including templates in this plan at all, given STRATEGY.md defers "multiple profiles" while naming Track 2 (teach-field memory) the highest-leverage differentiator: the schema-v2 and `siteMemory` structures built here are the shared storage foundations Track 2 needs, so this work clears Track 2's path rather than displacing it.

---

## Implementation Units

### U1. Fuzzy option matcher module

- **Goal:** pure scoring engine that rates saved value vs candidate option label, tolerant of abbreviations, punctuation, word order, subset tokens.
- **Requirements:** R1, R5 (engine also serves R2-R4, R10).
- **Dependencies:** none.
- **Files:** `src/match.js` (new), `tests/match.test.mjs` (new).
- **Approach:** export `scoreOption(savedValue, optionLabel) -> 0..100` and `bestOption(savedValue, labels) -> { index, score } | null`, plus the shared normalize. Token-set comparison after normalization; equivalence table maps tokens to canonical forms (state abbreviations both directions, `us`/`usa`/`united states`, yes/no synonyms). Threshold constant exported so drivers and template scoring share it.
- **Execution note:** test-first — the acceptance pairs below are the spec; write them as failing node assertions before the implementation.
- **Patterns to follow:** `normalize`/`wordMatch` in `src/fill.js`; node-check test style noted in the prior AI plan's research section.
- **Test scenarios:**
  - "New York, NY, United States" vs "New York, New York, US" scores above threshold and wins over "Newark, NJ, US".
  - "CA" matches "California"; "California" matches "CA, United States".
  - "Yes" matches "Yes, I am authorized to work"; "No" does not.
  - Word order: "United States of America" vs "America, United States".
  - Negative: "New York" vs "York, United Kingdom" stays below threshold.
  - Empty/whitespace value or label returns null/0, no throw.
  - `bestOption` tie-break is deterministic (first highest).
- **Verification:** `node tests/match.test.mjs` exits 0 with all assertions passing.

### U2. Fill drivers for native select, radio, checkbox

- **Goal:** `fillForms` classifies and fills the three synchronous non-text input types with matcher-based option choice and typed undo.
- **Requirements:** R1, R2, R3, R5, R13.
- **Dependencies:** U1.
- **Files:** `src/fill.js`, `tests/fixtures/form.html` (new), `tests/fill-logic.test.mjs` (new, for extractable pure parts like radio-group labeling).
- **Approach:** widen the candidate scan to include `input[type=radio]`, `input[type=checkbox]`; group radios/checkboxes by name within their root; group question text from `fieldset > legend`, shared `aria-labelledby`, or nearest preceding label/heading; field match via existing `scoreField` on the group text; option choice via matcher against each control's label. Radios fill via `.click()` (fires React-visible events); checkboxes via native checked setter + events. Replace `fillSelect`'s exact/substring logic with the matcher. Undo snapshots become typed first-seen entries (KTD6). Matcher receives the equivalence table as data per KTD2. Two guard changes: radio/checkbox are exempt from the existing value-based pre-fill skip (their `.value` is always truthy regardless of checked state — the current guard would skip every one); a group is skipped only when a member is already checked and `fillNonEmpty` is false. The lone-checkbox driver fills only boolean-kind fields (R3) — never fuzzy text-field matches.
- **Test scenarios:**
  - Fixture: work-authorization radio group (Yes/No) fills from saved "Yes".
  - Fixture: 4-option radio group picks the fuzzy-matched option, not first.
  - Lone consent-style checkbox: saved "yes" checks it; saved "no" leaves/unchecks; `sensitive` field never fills it.
  - Checkbox group with comma-separated saved value checks exactly the matching subset.
  - Native select with variant spelling fills per the U1 pairs; below-threshold select is left untouched and counted skipped.
  - Undo restores prior checked states and select value; undo after page mutation skips gone elements without throwing.
  - Radio group with no group-question match is skipped (no blind fill from option labels alone).
- **Verification:** fixture page filled correctly via load-unpacked smoke; node checks pass; existing text-fill behavior unchanged on the fixture.

### U3. Custom dropdown (ARIA combobox) driver

- **Goal:** fill click-to-open custom dropdowns per KTD3 lifecycle: open, await options, score, select, or skip cleanly.
- **Requirements:** R4, R5, R13.
- **Dependencies:** U1; lands on U2's async dispatch shape.
- **Files:** `src/fill.js`, `tests/fixtures/form.html` (add a minimal custom combobox), `src/popup.js` (await async executeScript results).
- **Approach:** detection and lifecycle per KTD3 and the sequence diagram. `fillForms` returns a Promise; drivers for U2 types stay synchronous inside it. Combobox interactions run serially within a frame under the ~10s per-frame budget (KTD3); the MutationObserver watches `document.body` for portaled options. Verify commit by re-reading the widget's displayed value/aria state; failed verify counts skipped.
- **Execution note:** build against the fixture combobox first, then smoke on at least one real react-select-style form before calling it done.
- **Test scenarios:**
  - Fixture combobox: opens, options render async (~100ms), best match clicked, widget shows selection.
  - Options never render: driver times out ~2s, closes widget, field counted skipped, rest of form still fills.
  - No option above threshold: widget closed unchanged, counted skipped.
  - Two comboboxes on one page fill without interfering (open/close isolation).
  - Non-combobox click targets (buttons, links) are never misclassified and clicked.
- **Verification:** fixture page passes; one real ATS or react-select demo page fills its dropdown in manual smoke; popup still renders results from all frames.

### U4. Storage schema v2: templates + migration

- **Goal:** multi-template storage model with lossless v1 migration.
- **Requirements:** R9, R12.
- **Dependencies:** none (parallel with U1-U3).
- **Files:** `src/storage.js`, `tests/storage-migrate.test.mjs` (new).
- **Approach:** schema per KTD4 (site keys: tab origin + multi-tenant path segment). `loadState` is the new primary API; a thin `loadProfile()` compatibility wrapper returns the active template projected to the v1 shape so `src/popup.js` and `src/options.js` keep working between U4 landing and U6/U7 replacing their call sites (wrapper deleted in U7). Default fields gain boolean-kind entries — work authorization, sponsorship required, relocation willingness — flagged `kind: "boolean"` for R3's lone-checkbox driver. Helpers: `createTemplate` (from defaults or duplicate), `renameTemplate`, `deleteTemplate` (guard: cannot delete last), `setSiteMemory(siteKey, templateId)`. Migration and site-key logic exported as pure functions so they're node-testable without chrome APIs.
- **Test scenarios:**
  - v1 object in, v2 out: Default template carries every field, alias, sensitive flag, and `fillNonEmpty` unchanged.
  - Fresh install produces v2 with one Default template.
  - v2 input passes through untouched (idempotent).
  - Delete-last-template is refused; duplicate copies values and aliases; siteMemory entries pointing at a deleted template are pruned.
- **Verification:** `node tests/storage-migrate.test.mjs` passes; manual: load extension over an existing v1 profile, answers intact in options UI.

### U5. Template selection precedence + site memory

- **Goal:** pick the template per page by precedence: site memory → last-used → first (KTD5); expose the fill-worthiness scan result (KTD8) to the popup.
- **Requirements:** R10.
- **Dependencies:** U1, U4.
- **Files:** `src/fill.js` (scan returns field descriptors for the KTD8 gate), `src/popup.js` (selection precedence logic), `tests/template-select.test.mjs` (new).
- **Approach:** selection is a pure function over `{ siteMemory, siteKey, lastTemplateId, templates }` — node-testable without chrome APIs. Selection happens popup-side in two injection rounds: round 1 injects a scan returning serializable field descriptors from all frames; the popup aggregates them, evaluates the KTD8 gate, and picks one template; round 2 injects the fill with that template. The injected code never picks a template in-page — with `allFrames: true` each frame runs independently, and per-frame decisions could diverge across a host page and its embed iframe. Manual switch writes site memory and `lastTemplateId`.
- **Test scenarios:**
  - Site memory for the tab's origin wins over last-used.
  - No site memory → last-used template; no last-used → first template.
  - Site memory pointing at a deleted template falls through to last-used (pruning per U4).
  - Single-template state short-circuits to that template.
  - Embedded-iframe form (cross-origin embed): site key derives from the top-level tab, and boards.greenhouse.io/companyA and /companyB resolve to different keys.
  - Gate logic: descriptors with 1 generic match → not fill-worthy; 2 matches incl. one non-generic → fill-worthy.
- **Verification:** node checks pass; manual: two saved templates, pick one on a site, revisit → same template chosen and shown in popup.

### U6. Popup instant fill + expanded results + switcher

- **Goal:** popup opens → fill runs → expanded results with active template and switcher.
- **Requirements:** R6, R7, R8, R11.
- **Dependencies:** U2, U3, U4, U5.
- **Files:** `src/popup.js`, `src/popup.html`, `src/popup.css`.
- **Approach:** run the fill flow on popup load (KTD7), gated by fill-worthiness (KTD8): scan first; below the gate, render the manual "Fill this form" button and write nothing. Before auto-filling, the popup queries the page for existing fill state (`__quickfillUndo`): if a fill already ran for this page load, skip the re-run, render its results, and re-enable undo — the popup dies on page focus, so it must recover state it didn't observe. Results list stays the existing dot/label/value rows, rendered expanded by default. Header row: active template name + `<select>` switcher (native select is fine in our own popup); the switcher and "Fill again" are disabled while a fill is in flight, re-enabled when results render — a mid-run switch is structurally impossible, not race-handled. Switching: undo current fill, refill with chosen template; for non-undoable custom widgets the refill overwrites by driving the widget to the new template's matched option (fill wins over undo — no mixed-template state), then write site memory. Empty state (R8): hide the Fill/Undo action row entirely, show "No saved answers yet," and surface the existing Manage-answers button as the primary call to action. Restricted pages (chrome://, Web Store) where injection throws show the existing friendly error instead of a broken auto-run.
- **Test scenarios:**
  - Open popup on fixture page: fields fill without clicks, results expanded, status shows counts.
  - Open popup on a page with only a single generic "name"/search input: gate fails, nothing written, manual Fill button shown (KTD8).
  - No saved values: no injection attempt, manage prompt shown.
  - Switcher change: previous fill undone, new template applied, site remembered — reopening popup on same site uses it.
  - Switcher change on the fixture page with the combobox: combobox ends up showing the new template's value (refill overwrites non-undoable state).
  - Open popup, click the page mid-fill (popup closes), reopen: results and undo restored from page state; fill not re-run.
  - Open popup twice on the same filled page: undo still restores the original pre-fill values (first-seen map, KTD6).
  - chrome:// page: graceful error, no console exception.
  - Undo after auto-fill clears fields and disables itself.
- **Verification:** manual smoke across the five scenarios; no regressions to undo.

### U7. Options page template management

- **Goal:** manage templates: create, rename, duplicate, delete, switch which one is being edited.
- **Requirements:** R9.
- **Dependencies:** U4.
- **Files:** `src/options.js`, `src/options.html`, `src/options.css`.
- **Approach:** template bar above the existing field editor: selector for current template, add / duplicate / rename / delete controls. Field editor below edits the selected template — reuse the existing row-template CRUD unchanged. Save writes the whole v2 state. Delete confirms and is blocked for the last template (matches U4 guard).
- **Test scenarios:**
  - Create from defaults, rename, values saved per template — switching templates swaps the editor contents without cross-bleed.
  - Duplicate copies values/aliases; edits to the copy don't touch the source.
  - Delete non-active and active templates both leave a consistent selected state; last-template delete refused with message.
  - Reset semantics: reset now resets the selected template only (confirm dialog says so).
- **Verification:** manual pass over the scenarios; migrated v1 data editable as Default.

---

## Verification Contract

| Gate | Command / action | Proves | Units |
|---|---|---|---|
| Matcher unit checks | `node tests/match.test.mjs` | R1, R5 acceptance pairs | U1 |
| Migration unit checks | `node tests/storage-migrate.test.mjs` | R12 lossless migration | U4 |
| Selection unit checks | `node tests/template-select.test.mjs` | R10 precedence chain + KTD8 gate logic | U5 |
| Fill-logic checks | `node tests/fill-logic.test.mjs` | pure grouping/labeling parts | U2 |
| Matcher parity gate | node check comparing injected scorer output to `src/match.js` on U1's acceptance pairs | tested code = code that runs in pages (KTD2) | U2, U3 |
| Fixture smoke | load unpacked, open `tests/fixtures/form.html`, open popup | R2, R3, R4, R6, R7, undo | U2, U3, U6 |
| Real-form smoke | one Greenhouse posting, one Lever posting, one Workday apply page, one react-select-style form | R4 on real widgets; Workday failure triggers the per-ATS follow-up, not silent shipment | U3, U6 |
| Fill-rate evidence | before/after filled-vs-total field counts on the three real-form smoke pages | the north-star metric actually moved (dropdown-heavy forms go from majority-skipped to majority-filled) | U2, U3 |
| Migration smoke | update over an install with v1 data | R12 in the real storage path | U4, U7 |

No test framework exists in the repo; node-run `.mjs` assertion files are the established pattern — keep them dependency-free.

---

## Definition of Done

- All R1-R13 satisfied; every Verification Contract gate passing, including the recorded before/after fill-rate counts on the real-form smoke pages.
- Undo works for text, select, radio, checkbox; custom-widget rows honestly marked when non-undoable.
- v1 → v2 migration verified on a real profile; no data loss.
- No new manifest permissions; no network calls added.
- Abandoned experimental code removed from the diff; injected functions remain self-contained (serialization constraint respected).
- Fixture page committed so future fill work has a stable local target.
