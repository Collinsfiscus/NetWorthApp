# Roadmap

Candidate features. Nothing here is committed. Graded by **input cost** — the
"not needy" principle means features that derive from data already entered beat
features that demand new recurring input.

## v1 — done

- [x] Balance sheet table: accounts × periods, annual history then quarterly
- [x] Net worth trajectory chart, plotted against real dates
- [x] Category breakdown + asset allocation donut
- [x] KPI tiles: net worth, assets, liabilities, period change $ / %, debt-to-asset
- [x] Liquid vs. illiquid split
- [x] Compensation records with the 3-part 401(k) model + unclaimed-match alert
- [x] Bonuses as individual dated records
- [x] Data entry, with carry-forward prefill from the previous period
- [x] Account management
- [x] CSV export / import, with a round-trip test
- [x] Staleness indicator + 90-day backup nudge
- [x] Installable to the home screen, works offline

## v2 — done

- [x] Bottom tab bar: Overview / Balances / Growth / Career / Settings
- [x] Contributions vs. market growth, with a per-period bar chart and
      cumulative split
- [x] Editable income events, so a wrong date can be corrected in the app

## v3 — done

- [x] Archive accounts you no longer hold, keeping their history
- [x] Granularity inferred from the label and date instead of asked for
- [x] Bottom-pinned sheet actions, grab handle, drag-to-dismiss, floating
      entry button — everything reachable one-handed on a large phone
- [x] Pay records and bonuses editable and deletable from the Career tab
- [x] Clearer wording for contributions and the Growth tab's empty state

## v4 — built, then removed in v5

Per-account contributions, a Modified Dietz rate of return, and an S&P
comparison from an imported index CSV. Removed because six periods (five of
them annual) is not enough history for a return to mean anything, and it cost
a second number per account every quarter. Recoverable from git at `e8210dc`.

Worth revisiting only after several years of genuinely quarterly entries.

## v6 — done

- [x] Hourly pay as well as salaried, annualised at 52 weeks
- [x] Employment type as a list: full-time, part-time, internship, contract,
      seasonal, self-employed
- [x] Start date plus "current position" switch or an end date, so internships
      and past roles can be recorded
- [x] A toggle for jobs with no retirement plan, so they stop inheriting one
- [x] All positions listed on the Career tab, each one tappable
- [x] Versioned assets, so an update can never load half-old files

## v7 — done

- [x] Status bar inset, so headings stop sitting under the Dynamic Island
- [x] Tab bar lowered, and pinned consistently across every tab
- [x] Income by calendar year, prorated across positions, with bonuses exact
- [x] Pay growth: total and compounded per year, hourly and salaried alike

## Free — derive entirely from data already entered

**Liquid vs. illiquid net worth.** A vehicle can easily be 40%+ of total
assets — a large share of "net worth" that can't be spent. Splitting liquid
(cash + taxable investments) from total is the single most clarifying view
available from existing data.

**Milestone tracker.** Next $25k increment, first $100k, with a projected hit
date from the trailing growth rate. Satisfying and zero-input.

**Projection curve.** At the trailing 12-month growth rate, net worth at 1 / 5 /
10 years. Show as a range, not a point — and label it clearly as extrapolation,
not a forecast.

**Unclaimed 401(k) match.** Already in the calc spec. If contribution % drops
below the match cap, show the dollars being forfeited annually.

**Debt payoff view.** Car loan balance over time, implied payoff date from the
observed paydown rate. Flags if payoff is slower than expected.

**Allocation drift.** Stacked area chart of category mix over time — shows the
portfolio shifting from cash-heavy toward retirement/investments.

**Bonus history.** Now possible since IncomeEvents are individual records.
Bar chart by year, with trailing-12-month total.

**Lifetime earnings vs. net worth kept.** Cumulative income from compensation
history against current net worth — "earned $X, kept Y%". Blunt and useful.

**Period annotations.** A free-text note per period ("changed jobs", "bought a
car"). Renders on the net worth chart. Turns a line graph into a story, costs
one optional text field.

**Data completeness indicator.** Which periods are missing which accounts.

## Cheap — one new optional field

**401(k) contribution pace vs. IRS limit.** Needs YTD contributed; tells you
whether you're on track to max by December. Limit changes annually, so the
figure must be editable, not hardcoded.

**FI number.** 25× annual expenses, with progress bar. Needs an expenses
estimate; a single editable annual number is enough.

**Inflation-adjusted net worth.** Real vs. nominal. Needs a CPI figure per year,
entered once annually.

## Deferred — needs infrastructure

**Push notification reminders.** iOS supports web push for home-screen PWAs, so
this is possible and free, but needs a push service wired up. Interim solution:
a repeating iOS Calendar event, four times a year, zero code. Revisit once the
app has proven itself.

**Email reminders.** Requires a server and an email service. Strictly worse than
push for this use case.

**Hosted sync + web login.** See the data sensitivity section in CLAUDE.md.
Cloudflare Pages + D1 on the free tier, Google sign-in. Enables laptop access
with the same data. Interim solution: export CSV to an iCloud Drive folder,
open on the laptop. Build local-first; keep the data layer swappable so this
stays a bolt-on rather than a rewrite.

## Explicitly rejected

- Transaction logging / expense tracking — different app, enormous input cost
- Bank API integration (Plaid et al.) — costs money, needs a backend
- Multi-currency — owner holds USD only
- Budgeting features — not the point of this app
