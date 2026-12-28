# AutoPhil — Privacy Policy

_Effective date: 2026-12-27_

AutoPhil is a Chrome extension that fills repetitive job-application fields
from a set of answers you enter yourself. This policy explains exactly what
happens to your data. The short version: **it never leaves your device.**

## What data AutoPhil handles

Only the information you choose to enter into the extension's options page:
your name, email address, phone number, location, links such as LinkedIn or a
portfolio, work details such as your current company and school, and your
answers to standard application questions (work authorization, visa
sponsorship, relocation, how you heard about a job, salary expectation).

The options page also has places for voluntary self-identification answers —
pronouns, gender, race or ethnicity, veteran status and disability status.
These start empty and stay empty unless you fill them in. AutoPhil does not
ask for anything you do not type in yourself.

When you click the AutoPhil icon on a page, the extension reads that page's
form field labels and options in order to decide which of your answers goes
where. That reading happens inside your browser and nothing about the page is
kept or sent anywhere.

## Where your data is stored

Your answers are stored locally in your browser using Chrome's
`chrome.storage.local` API. They live on your own computer, inside your Chrome
profile. AutoPhil has **no server**, **no account system**, and **no database**.

## What AutoPhil does not do

- It does **not** transmit your data anywhere. AutoPhil makes no network
  requests of its own and contains no code for contacting any server.
- It does **not** sell, share, or disclose your data to any third party.
- It does **not** use analytics, tracking, telemetry, or advertising.
- It does **not** submit forms for you. AutoPhil fills fields and lists what
  it filled; you review and submit yourself.
- It does **not** run in the background. It has no background script and no
  script that loads with pages; it acts only when you click its icon.

## Permissions and why they are needed

- **storage** — to save your answers locally so you don't re-enter them.
- **activeTab** and **scripting** — to fill the form on the tab you are looking
  at, at the moment you click the AutoPhil icon.
- **Access to all sites** — application forms are often embedded inside a
  company's careers page from a separate applicant-tracking provider. Chrome
  only lets an extension reach such an embedded form if it has permission for
  that provider's address as well, and there is no fixed list of them.
  AutoPhil uses this access for one thing: filling the form in the tab you
  clicked it on. It does not read or run on any page you have not clicked it
  on.

Filling a form puts your answers into that web page, as if you had typed
them. From that point the website you are applying on can see them, exactly
as it would if you had typed them yourself — some application forms save your
entries to their own servers as you go, before you press submit. That is the
website's behavior, not AutoPhil's, but it means you should only click
AutoPhil on forms you intend to fill in.

## Deleting your data

Your data is removed when you:

- Click **Reset to defaults** in the options page, which clears your answers, or
- Uninstall the extension, which removes its local storage.

## Open source

AutoPhil is open source. You can read exactly what it does in the source code
at the project repository.

## Contact

Questions about this policy: sonwaneyy@gmail.com

## Changes

If this policy changes, the updated version will be posted at this URL with a
new effective date.
