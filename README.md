# Net Worth

A personal net worth and career tracker. Plain HTML, CSS and JavaScript — no
build step, no dependencies, no backend.

Installs to an iPhone home screen as a Progressive Web App: full screen, its
own icon, works offline.

## Privacy

**This repository contains no personal data, and must not.** It is public.

Real balances, pay and employer details live in two places only:

1. Browser storage on the device running the app
2. CSV backups exported from the app and kept outside this folder

`seed.js` ships with placeholder accounts and nothing else. There are tests
that fail if personal data is ever committed into it.

The app itself never stores account numbers, credentials or government IDs —
only balances and compensation. That is what keeps the consequences of a leak
limited to privacy rather than money.

## Running it locally

```bash
python -m http.server 8777
```

Then open <http://localhost:8777>. Opening `index.html` directly also works,
minus the service worker.

Tests: <http://localhost:8777/tests.html>

## Installing on an iPhone

Open the deployed URL in Safari, then Share → **Add to Home Screen**.

## Backups

Browser storage survives restarts and app updates, but it is **not** backed up
to iCloud and is deleted along with the app. Export a CSV from Settings →
Backup & restore and keep it somewhere that syncs. The app prompts after 90
days.

The CSV restores the full app state, and there is a round-trip test to keep it
that way.

## Layout

| File | Role |
|---|---|
| `seed.js` | Starting data for a fresh install. No personal data. |
| `store.js` | localStorage persistence; owns the live data globals. |
| `calc.js` | Every formula. No DOM access. |
| `csv.js` | Backup export and import. |
| `render.js` | Draws the dashboard. No formulas. |
| `ui.js` | Data entry sheets and forms. |
| `app.js` | Startup, tabs, wiring. |
| `tests.html`, `tests.js`, `tests-fixture.js` | Test suite with invented data. |
| `sw.js`, `manifest.json`, `icon-*.png` | Installability and offline support. |

Scripts load in that order, set in `index.html`, and the order matters.
