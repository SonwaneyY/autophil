# AutoPhil — Job Application Autofill

A Manifest V3 Chrome extension that fills the repetitive parts of job
applications — contact details, links, work authorization, "how did you hear
about us", voluntary self-identification — from answers you save once.

- **Local-only** — answers live in `chrome.storage.local`, never sent anywhere.
- **No auto-submit** — it fills, lists what it filled, and offers Undo. You review and submit.
- **Alias matching** — one saved answer covers many label wordings. Edit aliases in the options page.
- **Real form widgets** — text inputs, native selects, radio and checkbox groups, Yes/No toggle
  buttons, and searchable dropdowns (react-select, Ashby and Lever typeaheads). Fills run in the
  page's MAIN world with the native setters and real events, so React-controlled forms keep the values.
- **Knows when to stay out** — essays, consent boxes, "if other, please specify" follow-ups and
  ambiguous choices are left for you.
- **Templates** — several answer sets, remembered per site.

## How it works

| Piece | Role |
|-------|------|
| `manifest.json` | MV3 config. Permissions: `storage`, `activeTab`, `scripting`, plus `<all_urls>` host access so the fill can reach forms embedded in cross-origin iframes. No background or content scripts. |
| `src/storage.js` | Default answer set, alias / exclude model, templates, migrations. Persisted to `chrome.storage.local`. |
| `src/match.js` | Pure matcher: label → saved answer, saved answer → option. Tested in node. |
| `src/fill.js` | `fillForms` / `restoreForms` — injected into the page. Field detection, per-widget drivers, undo. Carries an inline copy of the matcher (parity-tested). |
| `src/popup.*` | Toolbar popup. Opening it on an application form fills it; shows results, Undo, template switch. |
| `src/options.*` | Edit answers, aliases, templates, and the sensitive (never-fill) flag. |

### Matching in brief

Each control's question text is read from its label (or nearest preceding text) and scored against
every saved answer's aliases: label 85, `aria-label` 75, `name` / `id` / data attributes 60,
placeholder 40, a unique `autocomplete` token 100. Longer aliases win ties.

Free-text boxes need a tight label ("Current location") or a multi-word alias; a lone word inside a
long question does not count. Choice controls accept the alias anywhere, because the option list is
the second gate: the saved value has to match one of the offered options.

## Install (development)

1. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, select this folder.
2. Click the AutoPhil icon → **Manage answers**, fill in your details, **Save changes**.
3. Open a job application and click the icon.

## Tests

```
npm install
npm test                 # matcher, parity, storage, gate unit tests
npm run bench            # fill 30 saved real application forms offline and score them
node tests/real-forms/bench.mjs --all --verbose   # all 57 saved forms, with every miss listed
node tests/real-forms/e2e.mjs                     # the real unpacked extension, end to end
```

The saved forms live in `tests/real-forms/archive/` (not committed — they are copies of other
companies' pages). `node tests/real-forms/record.mjs` re-records the list in
`tests/real-forms/forms.json`. Method and results: `docs/verification/2026-12-27-real-form-benchmark.md`.

## Packaging

`powershell -File scripts\package.ps1` → `dist/autophil-<version>.zip`. Listing text and the
submission checklist are in `docs/store-listing.md`.

## Not handled

Résumé and other file uploads, essay answers, multi-page wizards that re-render between steps, and
Workday's signed-in application pages (untested — they sit behind an account).
