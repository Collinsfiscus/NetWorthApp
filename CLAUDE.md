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
- **birthYear** — optional, on `meta`. Used only to label a milestone with the
  age the owner was. A year, not a full date of birth: that is all the feature
  needs, and it is less personal data to hold.
- **Balance** — one amount for one Account in one Period. The core record.
  Balances are entered manually, never derived from transactions. **There are no
  transactions in this app.**
- **CompensationRecord** — a dated record of *predictable* pay. Start date
  (`effectiveDate`), optional `endDate`, company, job title, employment type,
  pay, and retirement plan terms (below). A new record is created on any
  raise, promotion, job change, or plan change. Records are never edited to
  reflect a change — a new one is added, so history is preserved.
  - Pay is either salaried or hourly, per `payType`. Hourly records store
    `hourlyRate` + `hoursPerWeek`; salaried ones store `baseSalary`. Only the
    field for the chosen type is kept; the other is zeroed on save so stale
    values can't mislead. **Every formula goes through `Calc.annualSalary`**,
    never `baseSalary` directly — an hourly record has no salary to read.
  - `endDate` of `null` means current. An ended record (an internship, a job
    left) keeps all its figures and stays in the history, but stops counting
    as current pay. `Calc.currentCompensation` returns **null** when nothing
    is in force — being between jobs is a real state, and showing stale pay as
    current would be wrong.
  - Date comparisons use `Calc.isCurrentOn`, which compares **whole days**.
    `parseDate` leaves a real `Date` (carrying a time) alone but turns an ISO
    string into local midnight, so a direct comparison ends a job at midnight
    on its own last day.
  - A job may have no retirement plan at all. The form has an explicit toggle
    for this, because adding a record prefills from the current one and an
    internship would otherwise silently inherit a match it never had.
  - Retirement plan terms, stored as three separate fields because they behave
    differently:
    - `employeeContribPct` — what the owner elects to contribute
    - `employerAutoPct` — non-elective employer contribution, received
      regardless of what the employee contributes (currently 3%)
    - `employerMatchRate` + `employerMatchCapPct` — employer matches
      `matchRate` of employee contributions, up to `matchCapPct` of salary
- **Milestones** — fixed net worth thresholds (`Calc.MILESTONE_DOLLARS`). A
  milestone is credited to the **earliest** period at or above it. Strictly
  historical: the app shows thresholds crossed and the distance from today to
  the next one, and **never projects a date**. With a handful of periods any
  forecast would be noise, and a confident wrong date is worse than none.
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
- `Kept(year)` = (Net Worth at that year's end − Net Worth at the previous
  year's end) ÷ that year's total income. **Not a budgeting savings rate**:
  it is after tax and after spending, and it moves with the markets, so a bad
  year can push it negative even if the owner saved hard. The UI must keep
  saying so.
  - A period stands in for a year end only if it falls within
    `YEAR_END_TOLERANCE_DAYS` (45) of 31 December. Otherwise the year is
    skipped — comparing a partial year of balances against a full year of
    income would invent a figure.
  - The current year is excluded: it has no year end to measure to.

Career history (`calc.js`):
- `Base Pay(year)` = for each record, annual pay × days in force that year ÷
  days in year. An **estimate**: it assumes pay arrived evenly across the days
  each record was active. It cannot know about unpaid leave, overtime, or an
  unrecorded gap between jobs. Bonuses are exact — they are dated events.
- Day counts are **inclusive at both ends**: 1 Jan to 31 Dec is a whole year.
- Years with no pay and no bonuses are **skipped, not shown as $0**. A gap
  usually means "not recorded", and a zero bar would assert something
  stronger than the data supports.
- The current year is flagged `inProgress` and drawn as a hollow bar. A
  part-year total is not comparable to a finished one and would otherwise
  read as a pay cut.
- `payGrowth` compares the earliest record with the one in force, using
  annualised pay so hourly and salaried sit on the same scale. The per-year
  figure **compounds** (CAGR), it is not the total divided by the years.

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
- Money is displayed with `money()` (whole dollars). Use `moneyExact()` only
  where cents genuinely matter, such as an hourly rate — $24.50 rounded to
  $25 is the wrong rate.
- Dates are calendar dates. Always parse them with `Calc.parseDate`, never
  `new Date('2026-12-31')` — the latter is UTC midnight and renders a day
  earlier in any timezone behind Greenwich.
- Tests must call `Store.setPersistence(false)` so they cannot overwrite real
  saved data.
- After any mutation, call `App.refresh()` rather than updating one view.
- Prefer adding to an existing file over creating a new one.
- Explain changes in plain language — the owner is learning to code and reads
  every diff. Comment the non-obvious *why*, not the obvious *what*.

## Layout — the two things that are easy to get wrong

- `index.html` sets `viewport-fit=cover` and a black-translucent status bar,
  so the app draws **under** the clock and Dynamic Island. `#app` must keep
  `padding-top: max(20px, env(safe-area-inset-top))`, or every heading sits
  behind the status bar.
- `.view` carries `min-height: 100vh` so the page always overflows and can
  always be scrolled. This is not cosmetic: Safari collapses its bottom
  toolbar on a scrollable page and keeps it expanded on one that fits, and an
  expanded toolbar pushes the fixed tab bar up. Without this, switching to a
  short tab (Settings) makes the tab bar visibly jump.

## Releasing — the versioning step is not optional

Every asset in `index.html` carries `?v=N`, and `sw.js` sets `APP_VERSION` to
the same N. **Bump both together on any release that changes a JS or CSS
file.**

This is what stops a half-updated app. The service worker is network-first,
which caches each file separately — on a flaky phone connection you can get a
new `index.html` alongside a cached old `render.js`, which throws and leaves
a tab blank. Because the new page asks for `render.js?v=7`, a cached
`render.js?v=6` can never answer it: you get all-new or all-old, never a mix.

`sw.js` is registered with `updateViaCache: 'none'`, or the browser serves its
own cached copy of it for up to 24 hours and an update looks like it simply
did not happen.

Symptom of getting this wrong: a tab that renders blank or throws
`X is not defined`, while the same build works locally.

## No forecasting

The owner asked for this explicitly: the app analyses history and does not
predict. No projected net worth, no "on track for" dates, no payoff estimates,
no extrapolated growth curves. Milestones show what has been crossed and how
far today is from the next line, which are both facts about the present.

Prorating pay across the days a job was held is not a forecast — it describes
a year that has already happened — but it is still an estimate and is labelled
as one.

## Removed deliberately — do not re-add without asking

A v4 built per-account contributions, a Modified Dietz rate of return, and an
S&P comparison from an imported index CSV. It was removed in v5: with six
periods, five of them annual, there is not enough history for a return to say
anything, and it added a second number to type per account every quarter.

The CSV importer still reads `CONTRIBUTION`, `ACCOUNT_CONTRIBUTION`,
`BENCHMARK` and `BENCHMARK_POINT` rows and skips them, so schema 2–4 backups
restore without error. If it is ever wanted again, the whole implementation
(with its tests) is in git at `e8210dc`.

## Source of truth

The original Google Sheet (`Net Worth Tracking`) defines expected behavior:
a Dashboard tab, a Net Worth Tracker tab (historical balance sheet) and a
Career & Income Tracker tab. When behavior is ambiguous, match the sheet.

The owner's transcribed data was verified against that sheet to the dollar and
now lives only in their own CSV backup, outside this repository. Do not copy
figures from it into source files.
