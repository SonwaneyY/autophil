# QuickFill — Job Application Autofill

A Manifest V3 Chrome extension that fills repetitive job-application fields
(name, email, phone, location, LinkedIn, portfolio…) with one click.

- **Local-only** — your answers live in `chrome.storage.local`, never sent anywhere.
- **No auto-submit** — fields are filled and highlighted; you review and submit yourself.
- **Alias matching** — one stored value answers many label variants ("Name", "Given name",
  "First" all map to First name). Edit aliases in the options page.
- **Works on React/Vue forms** — fills run in the page's MAIN world using the native value
  setter + real input/change/blur events, so framework-controlled inputs (Workday, Greenhouse,
  Ashby) register the change instead of clearing it on submit.

## How it works

| Piece | Role |
|-------|------|
| `manifest.json` | MV3 config. Permissions: `storage`, `activeTab`, `scripting` (no broad host access). |
| `src/storage.js` | Canonical field + alias model, persisted to `chrome.storage.local`. |
| `src/fill.js` | `fillForms` / `restoreForms` — injected into the page MAIN world. Field detection (scored cascade) + React-safe fill + highlight + undo. |
| `src/popup.*` | Toolbar popup: Fill / Undo buttons, per-field result list. |
| `src/options.*` | Manage field values, aliases, and the sensitive (never-fill) flag. |

### Field matching (scored cascade)

For each visible input/textarea/select, the best-scoring profile field wins (min score 40):

1. `autocomplete` token, when exactly one field claims it — 100
2. associated `<label>` text — 85
3. `aria-label` — 75
4. `name` / `id` — 60
5. `placeholder` — 40

Matching is word-boundary, not substring, so "name" does not match "username" or "filename".
Full name is derived from first + last when the full-name value is empty.

## Install (development)

1. Open `chrome://extensions`
2. Enable **Developer mode** (top right)
3. Click **Load unpacked** and select this folder
4. Click the QuickFill icon → **Edit answers**, fill in your details, **Save**
5. On any job form, click the icon → **Fill this form**. Review the highlighted fields, then submit.

## Scope (v1)

Fills text/email/tel/url inputs, textareas, and `<select>` dropdowns where an option matches.

Not yet handled (deferred): custom `<div role="listbox">` dropdowns, file uploads, multi-step
wizard re-rendering, cross-origin iframes, and per-site "teach a field" memory.
