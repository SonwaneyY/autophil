---
title: "feat: AI qualitative-answers module for QuickFill"
type: feat
status: active
date: 2026-06-29
origin: docs/brainstorms/2026-06-29-ai-qualitative-answers-requirements.md
---

# feat: AI qualitative-answers module for QuickFill

## Summary

Add an opt-in, key-gated AI module under `src/ai/` that detects qualitative application questions,
generates answers in place from a local context library, flags unsupported claims, and inserts on
explicit user action. The API key lives only in the content-script isolated world; the existing
deterministic autofill core is untouched.

---

## Problem Frame

Applications increasingly ask qualitative questions ("why us", "why you're a good fit"), and users
currently tab out to ChatGPT, re-supply context, edit, and paste back every time. See origin for
the full pain narrative and the probe that validated grounded generation
(see origin: docs/brainstorms/2026-06-29-ai-qualitative-answers-requirements.md).

---

## Requirements

- R1. Multi-source context library (links + paste + AI interview).
- R2. Locally stored, reviewable/editable context.
- R3. Voice capture from interview/samples; improve via user edits.
- R4. Auto-detect qualitative fields; surface an inline Generate affordance.
- R5. Distinguish qualitative from short factual fields.
- R6. Auto-scrape company/role/JD; optional JD paste.
- R7. Generate grounded strictly in context; flag untraceable sentences (flag & warn).
- R8. Never auto-insert or auto-submit; insertion is explicit; generated text visually distinct.
- R9. Review step offers regenerate + tone/length controls.
- R10. Save edited answers as reusable snippets; offer reuse before regenerating.
- R11. BYOK stored locally, called directly; AI module opt-in and key-gated.
- R12. Keyless users keep deterministic autofill unchanged.
- R13. Per-generation usage/cost signal.

**Origin actors:** A1 (applicant), A2 (AI interviewer), A3 (LLM provider via BYOK), A4 (application page/ATS)
**Origin flows:** F1 (build context library), F2 (generate at the field)
**Origin acceptance examples:** AE1 (R4,R5), AE2 (R7), AE3 (R6), AE4 (R8), AE5 (R11,R12)

---

## Scope Boundaries

- No change to the deterministic autofill core (`src/fill.js`, `src/storage.js`, popup fill/undo path).
- No auto-insertion of generated prose; no auto-submit.
- No multiple profiles/personas.
- Defeating AI-detection is not a goal.

### Deferred to Follow-Up Work

- File-upload (PDF/docx) parsing: later cut; v1 uses links + pasted text + interview.
- Hosted/proxy model access (the "everyone" mass tier): later; v1 is BYOK.
- OpenAI / non-Anthropic providers: provider interface is built v1, second provider lands later.
- Automated fetching of link content: v1 stores link URLs + user notes only.

---

## Context & Research

### Relevant Code and Patterns

- `src/fill.js` — React-safe native value setter + `input/change/blur` dispatch, run via
  `chrome.scripting.executeScript({ world: "MAIN", func })`. **Reuse this for insertion only**
  (final text in, no key).
- `src/storage.js` — `chrome.storage.local` profile + alias model; mirror its load/save shape for
  the new context library and key/settings.
- `src/options.js` / `src/options.html` — template-cloning CRUD UI + flash status; mirror for the
  context-library editor and the key/settings section.
- `src/popup.js` — `chrome.scripting.executeScript` invocation pattern and result aggregation.
- Existing matcher sanity test (run in this repo's session as a node `--mjs` check) — mirror for
  pure-logic test files.

### External References

- Anthropic Messages API (streaming via SSE over `fetch` `ReadableStream`); `usage` field for token
  counts. BYOK header auth.
- MV3: content scripts (isolated world) have `chrome.storage` + `fetch`; MAIN world does not have
  `chrome.*`. Declared `content_scripts` require host permissions for the matched origins.

---

## Key Technical Decisions

- **Key isolation:** all provider calls happen in the content-script isolated world (or popup),
  which has `chrome.storage` + `fetch`. The MAIN world is used *only* to insert final text via the
  existing native-setter path. The API key never crosses into page context. (Resolves origin
  R11 + the security risk.)
- **Provider abstraction:** a thin `provider` interface with an Anthropic implementation in v1;
  shape it so a second provider is additive. (Resolves origin "which providers" deferred question.)
- **Anti-fabrication = single structured generation:** the generation prompt instructs the model to
  return the answer plus an explicit list of claim spans it could not ground in the supplied
  context; the panel highlights those spans. No separate verifier pass in v1. (Resolves origin
  R7 traceability question; reliability caveat deferred below.)
- **Detection module is separate** from the deterministic matcher in `src/fill.js` — qualitative
  detection is its own concern and must not perturb factual autofill. (Resolves origin R4/R5
  heuristic question at module-boundary level.)
- **Links v1 = stored references, not fetched content** (CORS/parsing cost). (Resolves origin R1
  ingestion question for v1.)
- **Cost = API `usage` tokens × a local price map**, shown as an estimate. (Resolves origin R13.)
- **AI detection content script is gated at runtime:** it no-ops unless the AI module is enabled and
  a key is present, so keyless users are unaffected (R12) even though the script is declared.

---

## Open Questions

### Resolved During Planning

- Provider for v1: Anthropic Claude (Messages API), behind a provider interface.
- Where API calls run: content-script isolated world / popup, never MAIN world.
- Traceability mechanism: model-reported unsupported spans in structured output.
- Link ingestion: store URL + note in v1; no fetching.

### Deferred to Implementation

- Exact qualitative-detection thresholds (textarea vs long-answer input vs label heuristics): tune
  against real ATS pages during U5.
- Streaming parse details for the Anthropic SSE format: settle against the live API in U2.
- Key-at-rest protection within `chrome.storage.local` (storage is local but unencrypted): decide
  whether to add light obfuscation or just document the local-only trust model in U1.
- Reliability of model-reported unsupported spans; whether a verifier pass is needed later.
- How "learn from edits" feeds voice without over-storing (U4/U8): start by reusing edited answers
  as voice samples.

---

## High-Level Technical Design

> *Directional guidance for review, not implementation specification. Treat as context, not code to reproduce.*

Key-isolation data flow:

```
[options page]  user enters API key + builds context library
      │  chrome.storage.local  (key, provider, context library, snippets)
      ▼
[content script — ISOLATED world]  (has chrome.storage + fetch; holds key)
  detect qual field ──► inject ✦ Generate chip
  on click: gather context library + scraped company/role/JD (+ optional JD paste)
            │
            └─ fetch ──► Anthropic Messages API (BYOK)  ──stream──► draft + unsupported spans + usage
                         │
            render in inline panel: stream, highlight unsupported spans, tone/length, regenerate
                         │
            user clicks Insert
                         ▼
[MAIN world]  executeScript({world:"MAIN"}) sets ONLY the final text via native setter (no key)
                         ▼
            form field filled (review-first); user submits manually
            edited answer saved as snippet (chrome.storage.local)
```

---

## Implementation Units

- U1. **BYOK key + AI-module settings & gating**

**Goal:** Store the API key, provider, model, and an opt-in toggle locally; expose a settings UI;
ensure keyless = AI fully inert.

**Requirements:** R11, R12, R13 (price map seed)

**Dependencies:** None

**Files:**
- Create: `src/ai/settings.js` (load/save key+provider+model+enabled; price map)
- Modify: `src/options.html`, `src/options.js` (new "AI answers" settings section)
- Test: `test/ai-settings.test.mjs`

**Approach:**
- Mirror `src/storage.js` load/save shape; separate storage key from the autofill profile.
- `isAiEnabled()` = enabled flag AND non-empty key; everything AI checks this.
- Document local-only trust for the key (see deferred question on at-rest protection).

**Patterns to follow:** `src/storage.js`, `src/options.js` settings/flash pattern.

**Test scenarios:**
- Happy path: save key+provider+model → `loadAiSettings()` returns them.
- Edge: no key → `isAiEnabled()` false even if enabled flag true.
- Covers AE5. Edge: AI disabled/no key → gating helper reports inert.

**Verification:** Settings persist across reloads; `isAiEnabled()` correct for all key/flag combos.

---

- U2. **Provider client (Anthropic, streaming) in isolated world**

**Goal:** A provider-abstracted client that calls Anthropic Messages from the isolated world,
streams tokens, and returns text + token usage.

**Requirements:** R7 (generation transport), R11, R13

**Dependencies:** U1

**Files:**
- Create: `src/ai/provider.js` (provider interface + Anthropic impl)
- Test: `test/provider-parse.test.mjs` (SSE/usage parsing as pure functions)

**Approach:**
- Provider interface: `generate({ system, messages, signal, onToken }) -> { text, usage }`.
- Anthropic impl uses `fetch` with the BYOK key from U1; parse streamed events; never log the key.
- Keep the wire-format parsing in pure, testable functions; the network call is the thin shell.

**Execution note:** Settle the live SSE shape against the API during implementation; unit-test the
parser with captured event fixtures, not live calls.

**Patterns to follow:** isolated-world `fetch` (not MAIN world); `src/popup.js` async error surfacing.

**Test scenarios:**
- Happy path: fixture of streamed events → assembled text + usage tokens.
- Edge: empty/no-content stream → empty text, no throw.
- Error path: HTTP 401/429 → typed error surfaced (message for the panel), key never in the message.

**Verification:** Parser reconstructs text + usage from fixtures; abort signal cancels cleanly.

---

- U3. **Context library data model + storage**

**Goal:** Define and persist the context library: profile, projects (with impact), motivations,
links, voice samples, snippets.

**Requirements:** R1, R2, R3, R10 (storage side)

**Dependencies:** None

**Files:**
- Create: `src/ai/context.js` (model + load/save + snippet add/list)
- Test: `test/ai-context.test.mjs`

**Approach:**
- Plain structured records in `chrome.storage.local`, editable; mirror `src/storage.js`.
- Snippets carry the question text + saved answer for reuse.

**Patterns to follow:** `src/storage.js` (`loadProfile`/`saveProfile`, defaults).

**Test scenarios:**
- Happy path: save context → load returns identical structure.
- Happy path: add snippet → appears in `listSnippets()`.
- Edge: empty library loads as well-formed empty structure (no throw).

**Verification:** Round-trips losslessly; empty/first-run state is safe.

---

- U4. **Context intake: paste, links, and AI interview**

**Goal:** Let users paste materials, add links+notes, and run a conversational AI interview that
elicits motivations/project-impact/voice into editable entries.

**Requirements:** R1, R2, R3

**Dependencies:** U2, U3

**Files:**
- Create: `src/ai/interview.js` (interview turn logic + mapping answers→context records)
- Modify: `src/options.html`, `src/options.js` (intake UI: paste box, link list, interview panel, editor)
- Test: `test/interview-map.test.mjs`

**Approach:**
- Interview = scripted opening questions + provider-driven follow-ups (U2); each answer maps to a
  context record the user can edit. Interview answers double as voice samples (R3).
- Pure mapping (answer transcript → records) is the tested seam; the chat UI is manual-verified.

**Patterns to follow:** `src/options.js` template-clone CRUD; U2 provider client.

**Test scenarios:**
- Happy path: a transcript maps to expected project/motivation/voice records.
- Edge: skipped/empty answers → no malformed records.
- Integration: interview uses the provider client (U2) and persists via context (U3).

**Verification:** Running the interview yields editable, persisted context records including voice samples.

---

- U5. **Qualitative-question detection + inline affordance**

**Goal:** Detect qualitative fields on a page and inject a ✦ Generate chip; ignore short factual fields.

**Requirements:** R4, R5, R12

**Dependencies:** U1

**Files:**
- Create: `src/ai/detect.js` (pure classification: element/label → qualitative?)
- Create: `src/ai/content.js` (content-script entry: gate on `isAiEnabled`, scan, inject chip)
- Modify: `manifest.json` (declared content script + host permissions; web-accessible panel assets)
- Test: `test/detect.test.mjs`

**Approach:**
- Classifier signals: `<textarea>`, large `maxlength`/multiline, question-like label/word count;
  exclude short inputs (name, city, email) — keep entirely separate from `src/fill.js` matcher.
- Content script no-ops unless `isAiEnabled()` (R12). Re-scan on DOM mutation for late-rendered forms.

**Execution note:** Tune thresholds against real ATS pages during implementation.

**Patterns to follow:** `src/fill.js` label-resolution helpers (read, do not modify); normalize/word-boundary approach.

**Test scenarios:**
- Covers AE1. Happy path: a "Why us?" textarea classifies qualitative; a "City" input does not.
- Edge: textarea with tiny maxlength / non-question label → not qualitative.
- Edge: no qualitative fields → no chips injected.
- Covers AE5. Integration: AI disabled → content script injects nothing.

**Verification:** Chips appear only on qualitative fields and only when AI is enabled.

---

- U6. **Target capture (scrape company/role/JD + optional paste)**

**Goal:** Gather per-application target context from the page, with an optional JD-paste override.

**Requirements:** R6

**Dependencies:** U5

**Files:**
- Create: `src/ai/target.js` (scrape company/role/visible JD; merge optional pasted JD)
- Test: `test/target.test.mjs`

**Approach:**
- Heuristic scrape from page title/headings/meta + visible JD text; pasted JD takes precedence.
- Degrade gracefully: thin scrape still produces a usable (if weaker) target.

**Test scenarios:**
- Covers AE3. Happy path: company/role present in DOM → extracted; thin JD + pasted JD → paste wins.
- Edge: nothing scrapable → returns empty target without throwing (answer still generates, weaker).

**Verification:** Returns a target object from representative pages; paste overrides scrape.

---

- U7. **Generation: prompt assembly + grounded structured output**

**Goal:** Assemble context + target + question into a grounded prompt; parse a structured result
(answer + unsupported-claim spans); enforce strict grounding.

**Requirements:** R7

**Dependencies:** U2, U3, U6

**Files:**
- Create: `src/ai/generate.js` (prompt assembly, structured-output parse, grounding rules)
- Test: `test/generate.test.mjs`

**Approach:**
- System prompt: ground strictly in supplied context; do not invent; return answer + list of any
  spans not supported by context. Tone/length parameters injected.
- Parse the structured response into `{ answer, unsupportedSpans, usage }`.

**Test scenarios:**
- Covers AE2. Happy path: response with a flagged span → parsed into `unsupportedSpans`.
- Edge: response with no unsupported spans → empty list, full answer.
- Error path: malformed/partial structured response → safe fallback (treat as plain answer, no crash).

**Verification:** Prompt includes context+target+question+tone; parser yields answer + spans + usage.

---

- U8. **Inline panel: generate → review → insert (+ snippets, cost)**

**Goal:** The at-field panel that drives generate→stream→highlight→edit→regenerate/tone-length→insert,
saves snippets, shows cost, and never auto-inserts/submits.

**Requirements:** R7, R8, R9, R10, R13

**Dependencies:** U2, U5, U6, U7

**Files:**
- Create: `src/ai/panel.js`, `src/ai/panel.css` (inline UI, paper/Geist system)
- Modify: `src/ai/content.js` (chip → open panel; wire scrape + generate + insert)
- Test: `test/panel-insert.test.mjs` (pure helpers: span highlighting, cost calc, snippet reuse match)

**Approach:**
- Panel streams the draft (U2/U7), highlights unsupported spans, offers tone/length + regenerate.
- **Insert** is an explicit click → reuse `src/fill.js` native-setter via `world:"MAIN"` with the
  final text only (no key crosses worlds); inserted prose visually distinct from autofill highlight.
- Offer matching snippet reuse before generating (R10); save edited answer as a snippet on insert.
- Cost from `usage` × price map (U1).

**Patterns to follow:** `src/fill.js` MAIN-world insertion; `src/popup.css`/`src/options.css` tokens; `src/popup.js` executeScript.

**Test scenarios:**
- Covers AE4. Happy path: click Insert → field receives text; nothing submitted.
- Happy path: cost helper maps usage tokens → estimate string.
- Edge: existing snippet matches the question → reuse offered before any API call (R10).
- Error path: generation error → panel shows a recoverable message; no insert.
- Integration: regenerate with new tone re-calls provider and re-renders highlights.

**Verification:** Full F2 flow works end to end; no auto-insert/submit; snippets save and reuse; cost shows.

---

## System-Wide Impact

- **Interaction graph:** new declared content script runs on http/https pages; must no-op without AI
  enabled so it never affects the existing popup-driven autofill.
- **Error propagation:** provider/network/HTTP errors surface in the panel as recoverable messages;
  never block the page; never expose the key.
- **State lifecycle risks:** key + context in `chrome.storage.local`; snippets append-only; ensure no
  partial context write corrupts load (U3 empty-safe).
- **API surface parity:** popup has no AI controls in v1 (panel is the surface); only options gains
  AI settings + context intake.
- **Unchanged invariants:** `src/fill.js`, `src/storage.js`, and the popup fill/undo path are not
  modified except that U8 *reads/reuses* the MAIN-world insertion helper. Deterministic autofill
  behavior is identical for keyless users (R12, AE5).

---

## Risks & Dependencies

| Risk | Mitigation |
|------|------------|
| API key exposure to page/MAIN world | All provider calls in isolated world; MAIN world only receives final text (Key Technical Decisions). |
| Declared content script broadens host permissions vs activeTab-only core | Runtime-gate on `isAiEnabled`; document the added permission; only AI users opt in. |
| Model-reported unsupported spans may be unreliable | Flag-and-warn + review-first + never auto-insert; verifier pass deferred if needed. |
| Streaming/SSE format drift | Parser isolated and fixture-tested (U2); network shell thin. |
| Key stored unencrypted at rest | Local-only storage; document trust model; obfuscation decision deferred (U1). |
| Cost surprise for users | Per-generation cost estimate + snippet reuse before regenerating. |

---

## Documentation / Operational Notes

- Update `README.md`: AI module is opt-in + BYOK; how to add a key; privacy note (key/context local,
  answers go only to the user's chosen provider on their click).
- Note the new host permission in the store description when the AI content script ships.

---

## Sources & References

- **Origin document:** [docs/brainstorms/2026-06-29-ai-qualitative-answers-requirements.md](docs/brainstorms/2026-06-29-ai-qualitative-answers-requirements.md)
- Strategy: [STRATEGY.md](STRATEGY.md) (Track 3)
- Related code: `src/fill.js`, `src/storage.js`, `src/options.js`, `src/popup.js`
