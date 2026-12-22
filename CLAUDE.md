# Net Worth Tracker

Personal net worth and career tracking app, for one user (the owner), replacing
an existing Google Sheet. **Never shipping to an app store. No other users ever.**

## Platform decision

Built as a **PWA (Progressive Web App)**, not a native iOS app, installed to the
iPhone home screen via Safari's "Add to Home Screen".

Reasons, so this isn't re-litigated:
- Dev machine is Windows 11. Xcode/native iOS builds require macOS.
- Native sideloading via free Apple ID expires every 7 days; removing that costs
  $99/yr. Project budget is $0.
- Owner is new to programming. Web stack is the gentler on-ramp and can be
  previewed live during development; Swift on Windows cannot.

Accepted tradeoffs: no Face ID lock, no home screen widgets, no push
notifications. All irrelevant for a quarterly-use personal tracker.

## Scope rules

- No accounts, auth, onboarding, multi-user, or cloud sync
- No backend and no server. Everything runs client-side.
- No bank/brokerage API integration — all balances entered manually
- No analytics, no telemetry, no third-party tracking
- USD only; no currency conversion
- No build toolchain unless it earns its place. Prefer plain HTML/CSS/JS that
  runs by opening a file. Do not introduce npm, bundlers, or frameworks without
  asking first.
- Optimize for: fast quarterly data entry, a clear net-worth-over-time chart,
  and bulletproof CSV backup

## Data sensitivity — hard rules

**The repository is public.** It is deployed via GitHub Pages on a free
account, which requires a public repo. Therefore:

- `seed.js` ships placeholder accounts and **nothing else** — no balances, no
  salary, no employer, no job title, no bonuses. Tests assert this and fail if
  personal data is ever committed into it.
- Tests use `tests-fixture.js`, which is entirely invented.
- Never write real figures into source files, including into code comments or
  Markdown. Use round invented numbers in examples.
- `*.csv` is gitignored. Personal backups live outside the project folder.

The app stores **balances and compensation only**. It must never store, prompt
for, or accept: account numbers, routing numbers, card numbers, login
credentials for any financial institution, SSNs, or government IDs. This is what
keeps the blast radius of any leak limited to "someone learns the owner's net
worth" rather than "someone can move money." Do not add a field that violates
this, even if asked casually — raise the tradeoff first.

If a hosted/sync version is built later: use a managed auth provider (Google
sign-in). Never hand-roll password authentication.

## iPhone reachability

The target is a large phone held one-handed. The top of the screen needs a
second hand, so:

- Every sheet puts its confirm/cancel bar **pinned at the bottom**, never
  inline in a scrolling form.
- Every sheet has three ways out: the bottom bar, the X, and dragging the grab
  handle down. Never ship a screen with no visible way to back out.
- The primary action is also a floating button above the tab bar, so it is
  reachable without scrolling to the top.

## The "not needy" principle

The owner enjoys tracking data but will abandon the app if it demands attention.
Design rule: **everything on the dashboard must derive from the quarterly
balance entry and the occasional career/bonus record.** Any feature requiring new
recurring input must be optional, degrade gracefully when empty, and never nag.

Quarterly entry should take under 5 minutes. Measure new features against that.

## Environment

- Dev machine: Windows 11, PowerShell. No Xcode, no Swift, no macOS.
- Target: Safari on iOS, installed to home screen. Design mobile-first
  (~390pt wide). Must be usable one-handed.
- Hosting: static host (GitHub Pages or Cloudflare Pages), free tier
- Storage: IndexedDB (or localStorage if data stays small). Treat local storage
  as **not guaranteed** — it is lost if the app is deleted and is not backed up
  to iCloud. CSV export is the real backup.

## Domain model

- **Account** — a named place money sits. Has a `category`, a derived `kind`
  (asset | liability), and an `isLiquid` flag.
  - Asset categories: `cash`, `retirement`, `investments`, `other_assets`
  - Liability category: `debt`
  - `isLiquid` is false for vehicles, property, and anything not spendable
    without selling it. Retirement accounts are **not** liquid.
  - `archived` marks something no longer held (a car sold, a loan paid off).
    Archiving is **not** deleting: archived accounts keep every balance they
    ever had and still count in every past total, so history and the chart are
    unchanged. They are only dropped from the entry form. Deleting, which does
    destroy history, stays available but warns.
- **Period** — a point in the history, with a `label` and a sort date.
  Granularity is **mixed by design**: early periods are annual (`2024`, `2025`,
  `2026`), later ones quarterly (`Jan 2027 (Q1)`, `Apr 2027 (Q2)`, ...). Never
  assume uniform spacing or a fixed cadence.
  - `granularity` is **inferred, never asked for** (`Store.inferGranularity`):
    a label naming a quarter settles it, otherwise the gap to the previous
    period does. The label and date already say it; a third field was
    redundant. It is still stored because the CSV carries it.
  - Chart axis labels come from the label text (`render.js: shortLabel`), not
    from `granularity`, so nothing has to be kept in sync.
- **Contribution** — new money added from income (401(k) including employer,
  savings, brokerage deposits, loan principal paid down). Excludes investment
  gains. Unrecorded is `null`, which is **not** the same as a recorded `0`.
  Stored two ways:
  - `accountContributions[periodId][accountId]` — the real record, entered
    beside each balance. Required for any rate of return.
  - `contributions[periodId]` — a single whole-period figure. Legacy (schema
    2–3) and still accepted. `Calc.contributionFor` prefers the per-account
    sum when any exist, so there is one answer, not two.
- **Benchmark** — an imported index price series: `{ id, name, points: [{date,
  level}] }`, kept sorted by date. Levels are plain numbers, not cents — only
  ratios between two of them are used. Imported from a CSV the owner
  downloads (Yahoo, Stooq, a broker). **Never fetched at runtime**: there is no
  backend, the app must work offline, and a baked-in return table would go
  stale silently.
- **Balance** — one amount for one Account in one Period. The core record.
  Balances are entered manually, never derived from transactions. **There are no
  transactions in this app.**
- **CompensationRecord** — an effective-dated record of *predictable* pay.
  Effective date, company, job title, employment type, base salary, and
  retirement plan terms (below). A new record is created on any raise, promotion,
  job change, or plan change. Current comp = the record with the latest effective
  date at or before today. Records are never edited to reflect a change — a new
  one is added, so history is preserved.
  - Retirement plan terms, stored as three separate fields because they behave
    differently:
    - `employeeContribPct` — what the owner elects to contribute
    - `employerAutoPct` — non-elective employer contribution, received
      regardless of what the employee contributes (currently 3%)
    - `employerMatchRate` + `employerMatchCapPct` — employer matches
      `matchRate` of employee contributions, up to `matchCapPct` of salary
- **IncomeEvent** — a single, dated, variable payment. Type (`bonus`,
  `spot_award`, `profit_sharing`, `rsu_vest`, `other`), date, gross amount,
  notes. **Bonuses are never stored as an annual salary field** — they are
  inconsistent and must be tracked individually so they can be charted and
  summed over real date ranges.

## Calculations

All of these must match the source spreadsheet exactly.

- `Total Assets(p)` = sum of balances in asset categories for period p
- `Total Liabilities(p)` = sum of balances in `debt` for period p
- `Net Worth(p)` = Total Assets(p) − Total Liabilities(p)
- `Period Change ($)` = Net Worth(p) − Net Worth(previous period)
- `Period Change (%)` = Period Change ($) ÷ Net Worth(previous period)
- `Debt-to-Asset Ratio(p)` = Total Liabilities(p) ÷ Total Assets(p)
- `Employer Auto Contribution $` = base salary × employerAutoPct
- `Employer Match $` = base salary × min(employeeContribPct, employerMatchCapPct)
  × employerMatchRate
- `Total Employer Retirement $` = Employer Auto + Employer Match
- `Unclaimed Match $` = base salary × max(0, employerMatchCapPct −
  employeeContribPct) × employerMatchRate. Surface this prominently whenever it
  is greater than zero — it is free money being left on the table.
- `Base Annual Compensation` = base salary + Total Employer Retirement $
  (predictable pay only; excludes bonuses by design)
- `Trailing 12-Month Income` = base salary + sum of IncomeEvents in the last
  365 days + Total Employer Retirement $
- `Net Worth-to-Income Ratio` = current Net Worth ÷ Trailing 12-Month Income.
  Uses actual income received, not target comp.
- Category `% of Assets` = category total ÷ Total Assets

Rate of return (`calc.js`), the only non-obvious maths in the app:

- `Account Return(a, p)` = (end − start − paidIn) ÷ (start + paidIn ÷ 2),
  the **Modified Dietz** method. The naive (end − start) ÷ start is wrong for
  any account you pay into, because deposits masquerade as gains. Halving
  `paidIn` in the denominator assumes money went in evenly across the period,
  which is what paycheck contributions look like.
- Returns across periods **compound**, never add: +10% then −10% is −1%.
  `Calc.chainLink` does this; so does `difference`, which is
  (1 + mine) ÷ (1 + theirs) − 1, not a subtraction of percentages.
- A benchmark is only ever compared over **the same periods** the account has
  a return for (`benchmarkCumulativeFor`). Comparing three tracked quarters
  against the index's full history would be meaningless.

Three guards exist because each produces a confidently wrong number otherwise:

- **No contribution recorded → no return.** Raw growth is shown instead and is
  explicitly not called a return.
- **Period shorter than 20 days → no return.** Granularity is mixed by design,
  so a year-end and a Q1 entry can sit one day apart; a paycheck landing in
  that gap reads as a several-hundred-percent return.
- **Both benchmark dates resolving to the same price → `null`, not 0%.**
  Happens when the downloaded file ends before the periods do. Returning 0
  would invent a flat market and make every account look like it beat or
  missed it. Index lookups also refuse to reach back more than 45 days.
- A return below **−100% is impossible** (you cannot lose more than you put
  in) and is flagged as contradictory data rather than displayed — it means a
  mistyped deposit or a stale balance.

Edge cases:
- An account with no balance entered for a period contributes **0**, and renders
  blank — not `$0` and never `#N/A`.
- Division by zero (no previous period, zero assets, zero income) renders as
  `—`, never `NaN`, `Infinity`, or `#N/A`.
- Liability balances are stored as **positive** numbers and subtracted in the
  calculation. Never store a negative balance.

## Money handling

- Never use floating-point for currency. Store money as **integer cents**.
- Format for display only at the render layer.
- Percentages are stored as decimals (0.07), displayed as percents (7.0%).

## CSV backup — treat as a core feature, not an extra

- Export produces a single file containing accounts, all balances, and all
  career entries, with a schema version column.
- Import of a previously exported file must fully reconstruct app state, with no
  data loss, and must be safe to run on a non-empty app (confirm before replace).
- Never change the CSV format without bumping the schema version and keeping the
  importer able to read older versions.
- Prompt the user to export if the last export was over 90 days ago.

## File layout

Plain scripts, no modules, no build step. Load order is set in `index.html`
and matters:

| File | Role |
|---|---|
| `seed.js` | Fresh-install starter: placeholder accounts only, no personal data. |
| `store.js` | localStorage persistence; owns the live data globals. |
| `calc.js` | Every formula. No DOM access. |
| `csv.js` | Backup export/import. |
| `render.js` | Draws the dashboard. No formulas. |
| `ui.js` | Data entry sheets and forms. |
| `app.js` | Startup and wiring. |
| `tests.html`, `tests.js`, `tests-fixture.js` | Open in a browser to run. Fixture data is invented. |
| `sw.js`, `manifest.json`, `icon-*.png` | PWA installability and offline. |

Run locally with `python -m http.server 8777`. Opening `index.html` directly
works too, minus the service worker.

## Conventions

- Calculation logic lives in `calc.js` and is the only place formulas appear.
  Never inline a formula in `render.js` or `ui.js`.
- Every calculation has a unit test, including the edge cases.
- Dates are calendar dates. Always parse them with `Calc.parseDate`, never
  `new Date('2026-12-31')` — the latter is UTC midnight and renders a day
  earlier in any timezone behind Greenwich.
- Tests must call `Store.setPersistence(false)` so they cannot overwrite real
  saved data.
- After any mutation, call `App.refresh()` rather than updating one view.
- Prefer adding to an existing file over creating a new one.
- Explain changes in plain language — the owner is learning to code and reads
  every diff. Comment the non-obvious *why*, not the obvious *what*.

## Source of truth

The original Google Sheet (`Net Worth Tracking`) defines expected behavior:
a Dashboard tab, a Net Worth Tracker tab (historical balance sheet) and a
Career & Income Tracker tab. When behavior is ambiguous, match the sheet.

The owner's transcribed data was verified against that sheet to the dollar and
now lives only in their own CSV backup, outside this repository. Do not copy
figures from it into source files.
