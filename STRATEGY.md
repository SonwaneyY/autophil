# QuickFill — Product Strategy

_Last updated: 2026-06-29_

## What it is
A Chrome (Manifest V3) extension that fills repetitive job-application fields in one click,
from a local, user-managed set of answers. Local-first, no account, no auto-submit — the user
reviews and submits. Deterministic alias matching recognizes the same answer across different
ATS label variants.

## Target problem
Job seekers retype the same information into every application — first/last name, email, phone,
location, LinkedIn, portfolio — and, increasingly, write the same qualitative answers ("why us",
"why you're a good fit") over and over. The work is repetitive, slow, and spread across many
ATS platforms that ask for the same data in different shapes.

## Users
Active job seekers filling many applications across many ATS platforms. Broadened (per strategy
session) to **everyone**, not just power users — though see the access tension below: the BYOK v1
of AI answers reaches power users first; the hosted tier is what delivers "everyone."

## Approach / identity
- **Local-first, private:** answers live in `chrome.storage.local`; nothing leaves the device
  for the core autofill. This is the wedge vs account-based incumbents (Simplify, etc.).
- **Trust-first:** never auto-submit; highlight filled fields; undo. Review is the product.
- **Transparent control:** user-editable canonical answers + aliases (vs black-box matching).

## Competitive landscape
- **Simplify** (500k+ users, free) owns the mainstream autofill + AI answers. Do not compete
  head-on on coverage/polish.
- **Teal** owns application tracking. **LazyApply** (auto-submit) is the cautionary tale.
- Defensible ground for QuickFill = privacy/local-first + transparency + (for AI) convenience
  and grounded, truthful answers.

## Key metrics
- **Fill rate** per form (% of fields correctly filled) — north star for the core tool.
- Forms filled / week per user.
- Undo rate (proxy for wrong fills; lower = more trust).
- For AI answers: **submit rate** of generated answers, **edit distance**, % qual questions
  auto-detected, BYOK key-paste conversion.

---

## Tracks of work

### Track 1 — Core fill quality (foundation)
Raise fill rate on hard ATS widgets: custom `role=listbox` dropdowns, Workday quirks,
multi-step wizards. Fill rate is the product's core value.

### Track 2 — Teach-field memory (the moat)
Let users map an unrecognized field once; remember the selector per ATS/domain and reuse it.
Every manual fix makes the tool smarter on the sites that user actually uses — something a
central model can't personalize. Highest-leverage differentiator for the core tool.

### Track 3 — AI qualitative answers (active bet)
Generate application essay answers ("why us", "why you're a good fit", portfolio rationale)
**in place, at the field**.

**Strategy-session decisions (2026-06-29):**
- **Sequence:** build now (not deferred behind Tracks 1–2).
- **Audience:** everyone (with the access caveat below).
- **Core problem:** trust + quality. The product is a **grounding + voice engine** — answers
  must be submittable with light edits and **true**. Beating the user's own ChatGPT habit is
  the bar.
- **Access model:** phased — **BYOK now** (user's own API key, called direct, no backend,
  preserves serverless/private) to prove quality; **hosted free tier later** to reach everyone
  and monetize.
- **Differentiation:** **convenience** — auto-detect the qual question, pull company/role from
  the page, generate in place, one click. No tab-switch, no repaste.

**Tensions held knowingly:**
1. "Everyone" vs BYOK-first — v1 (BYOK) really reaches power users; "everyone" arrives with the
   hosted tier. Treat BYOK v1 as the quality-proving release.
2. Convenience is copyable (Simplify could add in-context generation). Convenience wins the
   click; grounding + voice + trust is what stops churn. Don't ship the quality thin.

**Non-negotiable:** no fabrication. Ground strictly in the user's context library, flag claims
not traceable to it, never auto-insert generated prose.

**Architecture sketch:** BYOK key + context library (profile, projects, motivations, voice
samples, saved snippets) in `chrome.storage.local`; content script gathers question + scraped
company/role + context → direct HTTPS to the user's LLM provider → streamed draft in an inline
panel at the field → user reviews/edits → React-safe insert → save edited answer as a reusable
snippet. No QuickFill server in v1.

**Next steps:** (1) cheap quality probe — generate ~10 answers from a real profile against real
questions; does it clear the submit-with-light-edits + true bar? (2) `/ce-brainstorm` to lock
requirements (context-library model, in-context detect→generate→review→insert UX, BYOK setup,
anti-fabrication rules) → `/ce-plan` → `/ce-work`.

### Deferred / later
- Snippet library for long answers (reusable across forms) — overlaps Track 3.
- Multiple profiles (different resumes/roles).
- Export/import JSON (portability without cloud sync).
- Hosted AI tier (Track 3 phase 2).
