/*
 * The starting data for a fresh install.
 *
 * THIS FILE CONTAINS NO PERSONAL DATA, AND MUST NOT.
 *
 * The app is published to a public GitHub Pages site, which means everything
 * in this repository is readable by anyone. Balances, salary, employer and job
 * title must never be committed here. Your real data lives in two places only:
 * the browser storage on your own device, and the CSV backups you export.
 *
 * To load your real data on a new device: open the app, go to Settings ->
 * Backup & restore, and import your CSV.
 *
 * MONEY IS STORED AS INTEGER CENTS, never as a decimal. $1,234.56 is 123456.
 * Computers can't represent most decimals exactly: in JavaScript 0.1 + 0.2 is
 * 0.30000000000000004. Over enough additions that becomes real dollars of
 * error. Integers have no such problem. We divide by 100 only when printing.
 */

// Keeps money readable where it is written out: D(1000) -> 100000
const D = (dollars) => Math.round(dollars * 100);

// 2 added CONTRIBUTION records; 3 added the `archived` column on accounts;
// 4 added per-account contributions and benchmark price series.
// Older files still import cleanly -- they simply lack those fields.
const SCHEMA_VERSION = 4;

const SEED = {
  schemaVersion: SCHEMA_VERSION,

  /*
   * Which categories are assets, which are liabilities, and what order they
   * appear in. Part of the app rather than personal data.
   */
  categories: [
    { id: 'cash',         label: 'Cash',         kind: 'asset'     },
    { id: 'retirement',   label: 'Retirement',   kind: 'asset'     },
    { id: 'investments',  label: 'Investments',  kind: 'asset'     },
    { id: 'other_assets', label: 'Other Assets', kind: 'asset'     },
    { id: 'debt',         label: 'Debt',         kind: 'liability' },
  ],

  /*
   * A generic starting set, so a fresh install has something to type into
   * rather than an empty screen. Rename, add and delete them in Settings ->
   * Accounts. These are placeholders, not anybody's actual accounts.
   *
   * isLiquid: could this be spent without selling something or paying an
   * early-withdrawal penalty? Checking and taxable brokerage, yes. A car or a
   * 401(k), no.
   */
  accounts: [
    { id: 'checking',  name: 'Checking',          category: 'cash',         isLiquid: true,  archived: false },
    { id: 'savings',   name: 'Savings',           category: 'cash',         isLiquid: true,  archived: false },
    { id: 'k401',      name: '401(k)',            category: 'retirement',   isLiquid: false, archived: false },
    { id: 'roth',      name: 'Roth IRA',          category: 'retirement',   isLiquid: false, archived: false },
    { id: 'brokerage', name: 'Brokerage',         category: 'investments',  isLiquid: true,  archived: false },
    { id: 'vehicle',   name: 'Vehicle',           category: 'other_assets', isLiquid: false, archived: false },
    { id: 'auto_loan', name: 'Auto loan',         category: 'debt',         isLiquid: false, archived: false },
  ],

  /*
   * No periods, balances, pay or bonuses ship with the app. A fresh install
   * shows an empty state inviting the first entry; an existing install
   * restores from CSV.
   *
   * Periods deliberately support mixed granularity -- annual for backfilled
   * history, quarterly going forward. `date` is what the chart plots against,
   * so spacing on screen reflects real elapsed time.
   */
  periods: [],

  /*
   * periodId -> accountId -> cents.
   *
   * An account missing from a period contributes 0 and renders blank, not
   * "$0". Those say different things: "I didn't own this yet" versus "I owned
   * this and it held nothing."
   *
   * Liabilities are stored POSITIVE and subtracted during calculation. Never
   * store a negative balance -- mixed sign conventions are how net worth math
   * silently goes wrong.
   */
  balances: {},

  /*
   * Effective-dated records of predictable pay. A raise, promotion or job
   * change adds a NEW record rather than editing an old one, so history stays
   * intact.
   *
   * The 401(k) terms are three separate numbers because they behave
   * differently:
   *   employerAutoPct     -- paid regardless of what you contribute
   *   employerMatchCapPct -- employer matches your money up to this much
   *   employerMatchRate   -- 1.0 means dollar-for-dollar within that cap
   */
  compensation: [],

  /*
   * Single, dated, variable payments. Bonuses live here as individual records
   * rather than as an "annual bonus" salary field, because they vary year to
   * year. Individually they can be charted and summed over real date ranges.
   */
  incomeEvents: [],

  /*
   * periodId -> cents paid in during that period, across everything.
   *
   * Kept for backwards compatibility: this is what schema 2 and 3 recorded,
   * and old backups still carry it. New entries use accountContributions
   * below, and the whole-period figure is then just their sum.
   */
  contributions: {},

  /*
   * periodId -> accountId -> cents paid into THAT account during the period.
   *
   * This is what makes a real rate of return possible. If a Roth IRA goes
   * from $8,000 to $15,000, that is only a 88% gain if you added nothing; if
   * you paid in $6,000 of it, the actual return is nothing like that. Without
   * knowing the deposits, comparing an account to an index is meaningless.
   *
   * Optional per account and per period. Accounts without it fall back to
   * showing raw growth, clearly marked as not a return.
   */
  accountContributions: {},

  /*
   * Market index price series, for comparing an account's return against.
   *
   * benchmarkId -> { id, name, points: [{ date, level }] }
   *
   * Imported from a CSV you download yourself (Yahoo Finance, Stooq, etc).
   * Nothing is fetched at runtime: the app has no backend and must work
   * offline, and a baked-in table of returns would go stale silently.
   *
   * Levels are plain numbers, not money -- an index level has no currency and
   * only ratios between two of them are ever used.
   */
  benchmarks: {},

  // Optional free text per period, annotated onto the net worth chart.
  periodNotes: {},

  meta: {
    lastExport: null,        // ISO date of the last CSV export; drives the backup nudge
    perAccountContributions: true,  // show the "paid in" column on the entry form
  },
};
