# AutoPhil — Chrome Web Store listing

Everything you paste into the Web Store Developer Dashboard. Fill the
placeholders marked `<<...>>` before submitting.

---

## Product details

**Name**
AutoPhil — Job Application Autofill

**Summary** (max 132 chars — shown under the name in search)
> One-click autofill for job applications. Your answers stay on your device, and nothing is submitted for you.

**Category**
Productivity (Workflow & Planning)

**Language**
English

**Detailed description** (paste into "Description")

> Applying to jobs means typing the same details into the same fields, over
> and over — and Chrome's built-in autofill makes it worse, not better. It
> offers the wrong saved profile, drops your info into the wrong box, and even
> jams text into dropdowns that were never meant to take it.
>
> AutoPhil fixes that. You set up your own answers once, and it fills them into
> job-application forms with a single click.
>
> WHY IT'S DIFFERENT
> • You own the taxonomy. Add aliases to any field, so "mobile," "phone," and
>   "contact" all map to the same answer. The form's wording stops being your
>   problem.
> • Local and private. Your answers are stored only on your device, in your
>   browser. No account, no server, nothing sent anywhere.
> • You stay in control. AutoPhil never auto-submits. It fills the fields,
>   highlights them, and leaves the final click to you. One-click undo, too.
> • Works on real forms. It fills framework-driven inputs (React/Vue) the way
>   the site expects, so your entries stick instead of clearing on submit.
> • Open source. Read exactly what it does before you trust it with a field.
>
> HOW IT WORKS
> 1. Click the AutoPhil icon and add your answers (name, email, phone, links…).
> 2. On any job form, click "Fill this form."
> 3. Review the highlighted fields and submit yourself.
>
> AutoPhil handles text, email, phone, and URL fields, textareas, and dropdowns
> where an option matches your answer.

---

## Single purpose (required field)

> AutoPhil fills job-application form fields with answers the user has saved
> locally, so users don't retype the same information on every application.

---

## Permission justifications (required — one per permission)

- **storage**
  > Used to save the user's own answers (name, email, phone, links) locally in
  > the browser so they persist between sessions. No data is transmitted.

- **activeTab**
  > Used to access the page in the tab the user is viewing only when they click
  > "Fill this form," so the extension can fill that page's form fields.

- **scripting**
  > Used to inject the fill routine into the current tab on the user's click, to
  > set values on the matching form fields. It runs only on explicit user action.

_(There are no host permissions. AutoPhil requests no broad site access.)_

---

## Data usage disclosures (the dashboard "Privacy practices" checkboxes)

Answer these in the dashboard as follows:

- **What user data do you collect?**
  Check **Personally identifiable information** (name, address, email, phone).
  This is the info the user enters; it is stored locally only.
- **Personal communications / location / financial / health / web history /
  user activity:** No.
- **How is the data used?** It is not sold, not transferred, and is used only
  for the single purpose above (filling the user's own forms on their device).

Certify all three required statements:
- ☑ I do not sell or transfer user data to third parties, outside of the
  approved use cases.
- ☑ I do not use or transfer user data for purposes unrelated to the item's
  single purpose.
- ☑ I do not use or transfer user data to determine creditworthiness or for
  lending purposes.

**Privacy policy URL:** `https://github.com/SonwaneyY/autophil/blob/main/PRIVACY.md`
(Live and public. Source repo: https://github.com/SonwaneyY/autophil)

---

## Graphic assets to upload

| Asset | Size | Required | Notes |
|-------|------|----------|-------|
| Store icon | 128×128 PNG | Yes | Use `src/icons/icon-128.png`. |
| Screenshot(s) | 1280×800 or 640×400 PNG/JPG | Yes (≥1, up to 5) | See shot list below. |
| Small promo tile | 440×280 PNG | Optional | Improves placement; nice to have. |
| Marquee promo | 1400×560 PNG | Optional | Only for featured slots. |

**Screenshot shot list (capture these at 1280×800):**
1. The options page with a few answers filled in, showing the aliases field.
2. A real job form after clicking Fill — fields highlighted.
3. The popup with the Fill / Undo buttons and the per-field result list.

---

## Hosting the privacy policy — DONE

Published as a clean public snapshot (no STRATEGY.md, no docs/):
https://github.com/SonwaneyY/autophil

- Privacy policy: https://github.com/SonwaneyY/autophil/blob/main/PRIVACY.md
- Raw (if a plain-text URL is ever needed):
  https://raw.githubusercontent.com/SonwaneyY/autophil/main/PRIVACY.md

---

## Pre-submit checklist

- [ ] Register Chrome Web Store developer account ($5 one-time).
- [ ] Merge `chore/rebrand-autophil` so the shipped build says AutoPhil.
- [ ] Run the packaging script → `dist/autophil-1.0.0.zip`.
- [ ] Load the zip unpacked once and smoke-test Fill + Undo on a real form.
- [ ] Host PRIVACY.md, paste the URL into the listing.
- [ ] Capture the 3 screenshots.
- [ ] Fill all fields above in the dashboard, upload the zip, submit for review.
