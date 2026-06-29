---
date: 2026-06-29
topic: ai-qualitative-answers
---

# AI Qualitative Answers for QuickFill

## Summary

An opt-in AI module that generates answers to qualitative application questions in place at the
field, grounded in a user context library built from links, pasted material, and an AI interview.
Target context is auto-scraped (with optional JD paste); drafts flag untraceable claims; nothing is
auto-inserted or auto-submitted. BYOK to start.

---

## Problem Frame

QuickFill already removes the retyping of factual fields. But modern applications increasingly ask
qualitative questions — "why are you a good fit", "why us", "tell us about a project you're proud
of" — and these are the slowest, most repeated part of applying. Today people leave the tab, paste
their background into ChatGPT, retype the question, get a generic answer, edit it so it doesn't read
as AI, and paste it back, every single application. The context is re-supplied each time, tone
drifts, and there's no memory. A probe (2026-06-29) confirmed that with rich grounding, generated
answers clear the "submit with light edits, and true" bar for experience-heavy questions; the
binding constraint is per-application target context, and ungrounded generation invents credentials.

---

## Actors

- A1. Applicant (user): builds their context library, triggers generation at a field, reviews/edits/inserts the answer.
- A2. AI interviewer: a conversational agent during setup that elicits motivations, project impact, and the user's voice — capturing what a CV does not.
- A3. LLM provider (via BYOK): generates drafts using the user's own API key, called directly from the browser.
- A4. Application page / ATS: source of the qualitative question and the scraped company/role/JD.

---

## Key Flows

- F1. Build the context library (onboarding)
  - **Trigger:** user opens the AI setup for the first time (or returns to enrich it)
  - **Actors:** A1, A2
  - **Steps:** add links to past work; paste materials (CV/case studies); the AI interviewer asks questions that draw out motivations, project impact, and phrasing → the answers and samples become an editable context library
  - **Outcome:** a structured, user-reviewable context library plus captured voice samples
  - **Covered by:** R1, R2, R3, R11

- F2. Generate an answer at the field
  - **Trigger:** user lands on an application form containing a qualitative question
  - **Actors:** A1, A3, A4
  - **Steps:** QuickFill detects the qual field and shows an inline Generate affordance → user clicks → it gathers context library + auto-scraped company/role/JD (or pasted JD) → a draft is produced, with untraceable sentences flagged → user reviews, edits, regenerates or adjusts tone/length → user inserts → edited answer is offered as a reusable snippet
  - **Outcome:** a grounded, reviewed answer sits in the form field; user submits manually
  - **Covered by:** R4, R5, R6, R7, R8, R9, R10

---

## Requirements

**Context library**
- R1. Build context from multiple sources: links to past work, pasted materials, and an AI interview that elicits motivations, project impact, and voice.
- R2. The resulting context is stored locally and is reviewable/editable by the user before and after generation.
- R3. Capture the user's voice — from interview responses and pasted samples — and improve voice fit by learning from the user's edits over time.

**Detection & target context**
- R4. Auto-detect qualitative (long-form) questions on a page and surface an inline Generate affordance at that field.
- R5. Distinguish qualitative questions from short factual fields; do not offer generation on fields better served by deterministic autofill (name, city, etc.).
- R6. Default to auto-scraping company/role and visible JD text from the page; allow the user to optionally paste the full JD for a sharper answer.

**Generation & trust**
- R7. Generate grounded strictly in the user's context library; highlight any sentence not traceable to that context so the user can verify or cut it (flag & warn).
- R8. Never auto-insert generated prose and never auto-submit; insertion is an explicit user action using the existing field-fill mechanism, and generated text is visually distinguishable from deterministic fills.
- R9. The review step offers regenerate plus tone and length controls.
- R10. Save an edited answer as a reusable snippet and offer reuse before spending another generation.

**Access & gating**
- R11. BYOK: the user supplies their own LLM API key, stored locally, used to call the provider directly; the AI module is opt-in and gated behind a key.
- R12. Users without a key keep today's deterministic local autofill entirely unchanged.
- R13. Show a per-generation usage/cost signal so the user understands what each generation costs.

---

## Acceptance Examples

- AE1. **Covers R4, R5.** Given an application form, when it contains a "Why us?" textarea, a Generate affordance appears at that field; a short "City" input shows no affordance.
- AE2. **Covers R7.** Given a context library with no leadership claim, when a draft asserts "led a team of 10," that sentence is highlighted as not traceable to the user's context.
- AE3. **Covers R6.** Given a job page with company and role visible, when the user generates, those are used automatically; when the JD is thin, the user pastes the JD and the regenerated answer is more specific.
- AE4. **Covers R8.** Given a reviewed draft, when the user clicks Insert, the text fills the field for review and nothing is submitted.
- AE5. **Covers R11, R12.** Given no API key set, when the user opens a form, AI affordances are absent/disabled and deterministic autofill works exactly as today.

---

## Success Criteria

- Generated answers are submitted with only light edits a meaningful share of the time (submit rate up, edit distance low).
- No fabricated credential reaches a submitted answer that the user didn't knowingly keep.
- Qualitative questions are detected at the field reliably enough that the user rarely has to act manually.
- Keyless users see zero change to the existing autofill experience.
- Clean handoff: `ce-plan` can sequence implementation without re-deciding product behavior, scope, or trust rules.

---

## Scope Boundaries

- File-upload parsing (PDF/docx) is deferred to a later cut; v1 uses links + pasted text + the interview.
- Hosted/proxy model access is deferred; v1 is BYOK only.
- Auto-insertion of generated prose and auto-submission are never in scope.
- Multiple profiles/personas are a separate track, not part of this feature.
- No change to the deterministic autofill core.
- Defeating employer AI-detection is not a goal; the aim is true, voice-matched answers the user reviews.

---

## Key Decisions

- v1 cut = interview + links/paste context, auto-scrape target, generate→flag→review→insert, BYOK: proves the quality bet with zero backend before investing in uploads or a hosted tier.
- Opt-in, key-gated module: keeps the privacy/local-first identity intact for the core tool and isolates AI risk to users who opt in.
- Flag & warn over strict-omit: produces fuller drafts while keeping the user as the verifier; consistent with the review-first, never-auto-insert identity.
- Convenience is the wedge: in-context detect + auto-scraped target + one click is the differentiator vs incumbents that already generate answers.
- BYOK called directly from the browser: no QuickFill server, preserving the no-data-to-our-infrastructure claim.

---

## Dependencies / Assumptions

- Requires the user to obtain and paste an LLM API key — the main v1 adoption dependency (mass reach waits for the hosted tier).
- Page-scraping reliability for company/role/JD varies across ATS platforms; quality of "why us" degrades gracefully to the JD-paste path.
- Voice quality depends on the depth of the interview and the samples the user provides.

---

## Outstanding Questions

### Deferred to Planning

- [Affects R1][Needs research] How to ingest links and pasted material (client-side text extraction vs sending raw text to the model), and the later path for file uploads.
- [Affects R11][Technical] Which providers/models to support and the default; how the key is stored and protected in extension storage.
- [Affects R4, R5][Technical] Heuristics for detecting qualitative vs short-text fields and how aggressively to surface the affordance.
- [Affects R7][Needs research] Mechanism for traceability/flagging (how "untraceable" is determined) that is reliable enough to trust.
- [Affects R13][Technical] How to estimate and display per-generation cost accurately across providers.
- [Affects R3][Needs research] How "learn from edits" improves voice without storing more than necessary.
