# AutoPhil — Chrome Web Store listing

Everything to paste into the Web Store Developer Dashboard, in the order the
dashboard asks for it. Upload file: `dist/autophil-1.0.0.zip` (rebuild with
`powershell -File scripts\package.ps1`).

---

## Store listing tab

**Name** (comes from the manifest)
AutoPhil — Job Application Autofill

**Summary** (comes from the manifest description, 121 / 132 characters)
> Fill repetitive job-application fields in one click. Your answers stay on your device, and nothing is submitted for you.

**Category**
Productivity → Workflow & Planning

**Language**
English

**Description** (paste as-is)

```
Applying to jobs means typing the same details into the same fields, over and over. Chrome's built-in autofill doesn't help much: it offers the wrong saved profile, drops your info into the wrong box, and can't touch the custom dropdowns that application forms are full of.

AutoPhil is built for exactly these forms. You save your answers once, open a job application, and click the AutoPhil icon. It fills what it recognises and leaves the rest for you.

WHAT IT FILLS
• Contact details: name, preferred name, email, phone, location, country, state, ZIP
• Links: LinkedIn, GitHub, portfolio or website, X / Twitter
• Work details: current company and title, school, degree, field of study, salary expectation
• Standard questions: work authorisation, visa sponsorship, relocation, "how did you hear about us"
• Voluntary self-identification (gender, race/ethnicity, veteran and disability status, pronouns), only if you choose to save an answer for it

It works with text boxes, native dropdowns, radio buttons, checkbox groups, Yes/No buttons, and the searchable dropdowns used by Greenhouse, Lever and Ashby.

WHY IT'S DIFFERENT
• You own the wording. Every answer has a list of aliases, so "mobile", "phone" and "contact number" all map to the same answer. Add your own.
• Local and private. Your answers are stored only in your browser on your device. No account, no server, no analytics.
• You stay in control. AutoPhil never submits a form. It fills, shows you a list of what it filled, and gives you an Undo button.
• It knows when to stay out. Essay questions, consent boxes, "if other, please specify" boxes and questions it isn't sure about are left empty for you. Work-authorisation answers are not applied to a question about a different country than yours.
• Templates. Keep separate sets of answers (for example, one per kind of role) and switch between them; AutoPhil remembers which one you used on each site.
• Open source. Read exactly what it does before you trust it with a field.

HOW IT WORKS
1. Click the AutoPhil icon, choose "Manage answers", and save your details.
2. Open a job application and click the AutoPhil icon. If the page looks like an application form, it fills straight away.
3. Check the filled fields, answer the questions it left for you, and submit yourself.

WHAT IT DOESN'T DO
It doesn't upload your résumé, write cover letters or essay answers, or submit anything. It has not been tested on Workday's signed-in application pages.
```

**Graphic assets** (all in `docs/store-assets/`, regenerate with `node scripts/screenshots.mjs`)

| Dashboard slot | File | Size |
|---|---|---|
| Store icon | `src/icons/icon-128.png` | 128×128 |
| Screenshot 1 | `docs/store-assets/screenshot-2-filled-form.png` | 1280×800 |
| Screenshot 2 | `docs/store-assets/screenshot-1-answers.png` | 1280×800 |
| Screenshot 3 | `docs/store-assets/screenshot-3-more-answers.png` | 1280×800 |
| Small promo tile | `docs/store-assets/promo-small-440x280.png` | 440×280 |
| Marquee promo tile | — (optional, not made) | 1400×560 |

The screenshots use a made-up applicant ("Jordan Rivera") and a demo form
written for this purpose (`docs/store-assets/demo-form.html`). No real
employer's page or logo appears in them.

**Additional fields**
- Official URL: leave empty
- Homepage URL: `https://github.com/SonwaneyY/autophil`
- Support URL: `https://github.com/SonwaneyY/autophil/issues`
- Mature content: No

---

## Privacy practices tab

**Single purpose**

> AutoPhil fills job-application form fields with answers the user has saved locally, so they don't retype the same information on every application.

**Permission justifications**

- **storage**
  > Saves the user's own answers (name, contact details, links, standard application answers) in chrome.storage.local so they persist between sessions. Nothing is transmitted.

- **activeTab**
  > Lets the extension act on the tab the user is looking at, only when they click the AutoPhil toolbar icon.

- **scripting**
  > Injects the fill routine into the current tab when the user clicks the toolbar icon, to read the form's field labels and write the user's saved answers into matching fields. It runs only on that click.

- **Host permission (`<all_urls>`)**
  > Job-application forms are very often embedded in a cross-origin iframe: a company's careers page hosts the form from its applicant-tracking provider (Greenhouse, Lever, Ashby and others). activeTab only grants access to the tab's top-level origin, so without host access the fill routine cannot reach the form inside that iframe. There is no fixed list of hosts because any company site can embed a form. The extension has no background script and no content scripts; it injects code only into the active tab, only when the user clicks the toolbar icon, and makes no network requests.

- **Remote code**
  > No, I am not using remote code. All JavaScript is included in the package.

**Data usage** — tick these and nothing else:

- ☑ **Personally identifiable information** (name, address, email, phone number)
- ☑ **Health information** — only because the user may choose to save an answer to the voluntary disability self-identification question. Tick it to be safe; it is stored the same way as every other answer.

Everything the user saves stays in `chrome.storage.local` on their device. The
extension never sends it anywhere. The dashboard still counts locally handled
data, so declare it rather than leaving the section blank.

Leave unticked: authentication information, personal communications, location,
financial and payment information, web history, user activity, website content.

**Certifications** — tick all three:
- ☑ I do not sell or transfer user data to third parties, outside of the approved use cases
- ☑ I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- ☑ I do not use or transfer user data to determine creditworthiness or for lending purposes

**Privacy policy URL**
`https://github.com/SonwaneyY/autophil/blob/main/PRIVACY.md`

The copy at that URL must match `PRIVACY.md` in this folder before you submit —
see the checklist.

---

## Distribution tab

- Payments: Free of charge
- Visibility: Public
- Regions: All regions

---

## Notes for the reviewer (optional "Test instructions" box)

```
No login is needed.
1. Click the toolbar icon, then "Manage answers". Enter a first name, last name, email and phone, and click "Save changes".
2. Open any job application form, for example a posting on job-boards.greenhouse.io or jobs.lever.co.
3. Click the toolbar icon. Matching fields are filled and listed in the popup. "Undo" restores them. Nothing is submitted.
The <all_urls> host permission exists because these forms are commonly embedded as cross-origin iframes on company career sites; code is injected only into the active tab on the toolbar click.
```

---

## Before you press "Submit for review"

Already done in this folder:

- [x] Package built and checked: `dist/autophil-1.0.0.zip` (17 files, manifest at the root, forward-slash paths).
- [x] The packaged copy loads and runs: options page, save, popup fill and undo pass `node tests/real-forms/e2e.mjs --dist`.
- [x] Fill accuracy measured on saved real forms — see `docs/verification/2026-12-27-real-form-benchmark.md`.
- [x] Screenshots and promo tile generated.
- [x] Listing text, permission justifications and data disclosures written (this file).
- [x] `PRIVACY.md` corrected to match the manifest.

Only you can do these:

- [x] Corrected `PRIVACY.md` published to the public repo (`main`, 2026-12-28).
- [ ] Register a Chrome Web Store developer account if you haven't (one-time US$5 fee), at https://chrome.google.com/webstore/devconsole.
- [ ] New item → upload `dist/autophil-1.0.0.zip`.
- [ ] Paste the sections above into the matching tabs and upload the images.
- [ ] Submit for review. Expect a longer review than usual: broad host permissions get a manual look.
