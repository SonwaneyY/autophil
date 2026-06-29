---
date: 2026-06-26
topic: job-form-autofill-extension
focus: critique and strengthen the proposed form-filler Chrome extension plan
mode: elsewhere-software
---

# Ideation: Job-Application Form Autofill Chrome Extension

## Grounding Context

**Topic shape:** Manifest V3 Chrome extension that stores personal answers (first name, last
name, email, phone, location, LinkedIn URL, portfolio URL) and fills job-application form
fields on click. Core feature is user-editable label/alias matching — recognizing that
"name", "first name", "full name" etc. map to the same stored value across ATS platforms.
No AI in v1; deterministic matching; local storage; no auto-submit.

**Prior art (web research):**
- **Simplify Copilot** (500K users, 4.9/5) — dominant. Profile-once + button overlay, claims
  100+ ATS. Fails silently on custom portals, misparses resume data. Mechanism undocumented
  (likely DOM heuristics + backend AI for custom questions).
- **LazyApply** (2.4/5, LinkedIn-blacklisted) — cautionary tale; auto-submit at scale submits
  wrong/incomplete data.
- **Teal** (200K downloads) — no auto-submit, field-assist + tracking; safer reputation,
  narrower fill.
- **job_app_filler** (GitHub berellevy) — most transparent OSS. Dual-script model (content
  script "server" + injected page-context "client" via DOM events) to reach React internals.
  XPath field discovery; answers stored page→section→field hierarchy; Workday needs `onBlur`.
- **Autofill-workday** (GitHub polya20) — vanilla JS, hand-coded per-ATS files (brittle).

**ATS difficulty:** Workday hardest (full React SPA, controlled inputs, same-origin iframe,
~70% fill rate; needs onChange + onBlur). iCIMS/Taleo ~40-50% (old, inconsistent naming).
Greenhouse/Lever/Ashby moderate (Greenhouse same-origin iframe → `all_frames: true`).
SmartRecruiters/LinkedIn Easy Apply/Indeed easiest.

**Convergent user complaints across tools:** custom dropdowns (role=listbox `<div>` trees, not
`<select>`) unfilled; multi-step wizards with late-rendering steps; file uploads never handled;
work-auth + disability/veteran custom widgets resist filling.

**Key technical findings:**
- React controlled inputs ignore `el.value = x`. Use native setter
  `Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,val)` then
  `el.dispatchEvent(new Event('input',{bubbles:true}))`. `<select>` → HTMLSelectElement +
  `change`; checkbox → `.checked` + `click`; Workday validated → also `blur`. Must run from
  injected page-context script.
- Field-ID priority: `autocomplete` token → `<label for>` → `aria-label` → `name`/`id` fuzzy →
  `placeholder` (weak) → DOM proximity.
- Storage: `chrome.storage.local` (10MB) for profile; `sync` only later (8KB/item, 100KB total).
  MV3 service worker has no global state — round-trip through storage.
- `activeTab` permission suffices for click-to-fill (low Web Store friction). Proactive
  auto-detect needs declared host perms / `<all_urls>`.

## Ranked Ideas

### 1. Page-context injection + native value setter
**Description:** Fill via injected page-context script using the prototype value setter +
dispatched `input`/`change` (and `blur` for Workday) events — not content-script `el.value`.
Adopt the dual-script (content↔page via DOM events) pattern.
**Warrant:** `direct:` Research — React controlled inputs ignore programmatic value-set;
content script can't reach React fiber. job_app_filler proves the dual-script architecture.
**Rationale:** Without this, fields visually fill then clear on submit. Decides whether the
extension works at all on modern ATS (Workday/Greenhouse/Ashby).
**Downsides:** More architecture than naive filler; per-framework event quirks.
**Confidence:** 95% **Complexity:** Medium **Status:** Unexplored

### 2. Scored field-ID cascade (not first-substring-wins)
**Description:** Match by priority `autocomplete` token → `<label for>` → `aria-label` →
`name`/`id` fuzzy → `placeholder` (weak) → proximity. Score + confidence threshold;
word-boundary matching, not substring.
**Warrant:** `direct:` Research (MDN autocomplete spec + autofill heuristics). Naive substring
"name" also hits "username", "company name", "filename".
**Rationale:** Precision separates correct fills from corrupted forms; autocomplete-token-first
gets many fields free.
**Downsides:** Scoring needs tuning; requires a confidence floor.
**Confidence:** 90% **Complexity:** Medium **Status:** Unexplored

### 3. DNS-style canonical key + alias table
**Description:** Store flat canonical values (`firstName`, `email`...) + separate
alias→canonical table. Resolve aliases at lookup, not storage. Full-name→first/last derive here.
**Warrant:** `external:`/`reasoned:` Research analogy — same shape as DNS CNAME (many names,
one record). Adding an alias = one row, no duplication.
**Rationale:** This is the core feature done right; users add label variants infinitely without
combinatorial blowup.
**Downsides:** Needs a clean alias-editing UI.
**Confidence:** 88% **Complexity:** Low **Status:** Unexplored

### 4. Fill-preview + per-field highlight + undo, no auto-submit
**Description:** Highlight filled fields by match confidence; show what was filled where;
one-click undo. Never auto-submit.
**Warrant:** `external:` Research — Teal's safer reputation = no-auto-submit + review; LazyApply
(2.4/5, blacklisted) is the auto-submit cautionary tale.
**Rationale:** Trust is the product; user-reviews-before-submit is the edge over the crowded
auto-apply tier.
**Downsides:** Extra overlay UI.
**Confidence:** 85% **Complexity:** Medium **Status:** Unexplored

### 5. "Teach a field" — per-site selector memory
**Description:** When a field isn't recognized, user maps it once; extension remembers the
selector scoped to that ATS/domain and reuses it.
**Warrant:** `external:` Research — job_app_filler stores answers in page→section→field
hierarchy; per-ATS handling is how transparent tools beat generic ones.
**Rationale:** Every manual fix makes the tool permanently smarter on that platform — compounds
over a job search. Generic matchers (Simplify) can't do this per-user.
**Downsides:** Selector stability across ATS updates; more storage schema.
**Confidence:** 80% **Complexity:** Medium-High (likely v2) **Status:** Unexplored

### 6. activeTab + click-to-fill permission posture
**Description:** Click icon → fill current tab. Use `activeTab`, not `<all_urls>`. Declare
`all_frames: true` for same-origin iframes (Greenhouse/Lever).
**Warrant:** `direct:` Research — activeTab suffices for click-to-fill, cuts Web Store friction
+ distrust; proactive auto-detect needs broad host perms (defer).
**Rationale:** Lower trust barrier, faster approval, matches the one-click model.
**Downsides:** No proactive auto-detect in v1 (acceptable).
**Confidence:** 88% **Complexity:** Low **Status:** Unexplored

### Bonus (safety, unranked). Deliberate no-fill list
Never auto-fill sensitive/legal fields (SSN, disability/veteran status, work authorization).
`external:` Research — these custom widgets are common complaints; leaving them manual is a
feature, not a gap.

## Rejection Summary

| # | Idea | Reason Rejected |
|---|------|-----------------|
| 1 | AI/LLM matching for custom questions | Defer — tier (b) auto-apply; v1 deterministic. Brainstorm candidate. |
| 2 | Resume/file upload auto-attach | Universally unsolved by autofill tools; out of scope, acknowledge as manual. |
| 3 | Auto-detect job form on page load | Needs broad host perms; conflicts with #6 trust posture. Defer. |
| 4 | Cross-device cloud sync | Out of scope per synthesis; export/import JSON covers portability cheaper. |
| 5 | Custom dropdown (role=listbox div trees) filling | Biggest complaint but high effort; v2 after text fields solid. |
| 6 | MutationObserver multi-step wizard tracking | Real but premature; single-page fill first. |
| 7 | Per-ATS hardcoded adapters (workday.js style) | Brittle, doesn't scale; #2 + #5 generalize better. |
