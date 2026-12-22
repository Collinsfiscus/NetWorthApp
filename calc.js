/*
 * All net worth and compensation math lives here, and ONLY here.
 *
 * Nothing in this file touches the screen. Every function takes numbers and
 * returns numbers. That separation is what makes the math testable (see
 * tests.html) and keeps formulas from getting scattered through UI code where
 * they quietly drift apart.
 *
 * Every function returns money as INTEGER CENTS, or null where the answer is
 * undefined (dividing by zero, no previous period, etc). null renders as an
 * em dash -- never as NaN, Infinity, or #N/A.
 */

const Calc = (() => {

  /* ---------- small helpers ---------- */

  /*
   * Parse a "YYYY-MM-DD" string as a LOCAL date.
   *
   * This exists because `new Date('2026-12-31')` does NOT do what it looks
   * like. JavaScript treats a bare date string as UTC midnight, then displays
   * it in local time -- so anywhere west of Greenwich it renders as Dec 30.
   * Every date in this app is a calendar date, not a moment in time, so we
   * build it from its parts and sidestep time zones entirely.
   */
  function parseDate(str) {
    if (str instanceof Date) return str;
    const [y, m, d] = String(str).split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  const categoryKind = (categoryId) =>
    CATEGORIES.find((c) => c.id === categoryId)?.kind;

  /*
   * Every account in a category, archived ones included.
   *
   * Archived accounts must still count here: a car you sold was genuinely part
   * of your net worth in 2024, and leaving it out would silently rewrite
   * history and bend the chart. Archiving only affects what you are ASKED to
   * fill in — see activeAccountsIn.
   */
  const accountsIn = (categoryId) =>
    ACCOUNTS.filter((a) => a.category === categoryId);

  // Accounts you still hold: what the entry form offers.
  const activeAccountsIn = (categoryId) =>
    ACCOUNTS.filter((a) => a.category === categoryId && !a.archived);

  const isArchived = (accountId) =>
    !!ACCOUNTS.find((a) => a.id === accountId)?.archived;

  // An archived account is only worth showing in the ledger if it ever held
  // anything. One archived before a single balance was recorded is just noise.
  const everRecorded = (accountId) =>
    PERIODS.some((p) => BALANCES[p.id]?.[accountId] !== undefined);

  // Balance for one account in one period. Absent means 0.
  const balanceOf = (periodId, accountId) =>
    BALANCES[periodId]?.[accountId] ?? 0;

  // True only if a number was actually entered -- used to render blank vs $0.
  const hasBalance = (periodId, accountId) =>
    BALANCES[periodId]?.[accountId] !== undefined;

  const periodIndex = (periodId) => PERIODS.findIndex((p) => p.id === periodId);

  const previousPeriod = (periodId) => {
    const i = periodIndex(periodId);
    return i > 0 ? PERIODS[i - 1] : null;
  };

  const latestPeriod = () => PERIODS[PERIODS.length - 1];

  /* ---------- balance sheet ---------- */

  // Sum of every account in one category for one period.
  function categoryTotal(periodId, categoryId) {
    return accountsIn(categoryId)
      .reduce((sum, a) => sum + balanceOf(periodId, a.id), 0);
  }

  function totalAssets(periodId) {
    return CATEGORIES
      .filter((c) => c.kind === 'asset')
      .reduce((sum, c) => sum + categoryTotal(periodId, c.id), 0);
  }

  function totalLiabilities(periodId) {
    return CATEGORIES
      .filter((c) => c.kind === 'liability')
      .reduce((sum, c) => sum + categoryTotal(periodId, c.id), 0);
  }

  function netWorth(periodId) {
    return totalAssets(periodId) - totalLiabilities(periodId);
  }

  /*
   * Liquid assets: the part you could actually spend without selling a car or
   * paying an early-withdrawal penalty. Worth watching separately, because a
   * vehicle can be a large share of "net worth" while being unspendable.
   */
  function liquidAssets(periodId) {
    return ACCOUNTS
      .filter((a) => a.isLiquid && categoryKind(a.category) === 'asset')
      .reduce((sum, a) => sum + balanceOf(periodId, a.id), 0);
  }

  /* ---------- period-over-period change ---------- */

  function periodChange(periodId) {
    const prev = previousPeriod(periodId);
    if (!prev) return null;                       // nothing to compare against
    return netWorth(periodId) - netWorth(prev.id);
  }

  function periodChangePct(periodId) {
    const prev = previousPeriod(periodId);
    if (!prev) return null;
    const base = netWorth(prev.id);
    if (base === 0) return null;                  // percent change from zero is undefined
    return (netWorth(periodId) - base) / base;
  }

  function debtToAssetRatio(periodId) {
    const assets = totalAssets(periodId);
    if (assets === 0) return null;
    return totalLiabilities(periodId) / assets;
  }

  // Each category's share of total assets, for the breakdown table and donut.
  function categoryBreakdown(periodId) {
    const assets = totalAssets(periodId);
    return CATEGORIES.map((c) => {
      const total = categoryTotal(periodId, c.id);
      return {
        id: c.id,
        label: c.label,
        kind: c.kind,
        total,
        pctOfAssets: assets === 0 ? null : total / assets,
      };
    });
  }

  /* ---------- growth breakdown ---------- */

  /*
   * Splitting a period's change into "money you added" and "everything else"
   * is the most useful thing this app does with its data. A quarter where net
   * worth rose $8,000 means something very different if you contributed
   * $7,500 of it than if you contributed $500.
   *
   * Returns null when contributions weren't recorded for that period --
   * undefined, not zero. An unrecorded quarter is excluded from the charts
   * rather than being drawn as a quarter where you saved nothing.
   */
  function contributionFor(periodId) {
    const v = CONTRIBUTIONS[periodId];
    return v === undefined ? null : v;
  }

  const hasContribution = (periodId) => CONTRIBUTIONS[periodId] !== undefined;

  /*
   * The residual: change in net worth that your own deposits don't explain.
   *
   * Deliberately called "market & other", not "market growth". It also picks
   * up asset revaluations -- marking a car down as it depreciates, or up when
   * you re-estimate it. Calling it pure investment return would overstate
   * what this number actually knows.
   */
  function marketAndOther(periodId) {
    const change = periodChange(periodId);
    const added = contributionFor(periodId);
    if (change === null || added === null) return null;
    return change - added;
  }

  // Every period that has both a change and a recorded contribution.
  function growthPeriods() {
    return PERIODS.filter((p) =>
      periodChange(p.id) !== null && hasContribution(p.id));
  }

  function cumulativeContributions() {
    return growthPeriods().reduce((sum, p) => sum + contributionFor(p.id), 0);
  }

  function cumulativeMarketAndOther() {
    return growthPeriods().reduce((sum, p) => sum + marketAndOther(p.id), 0);
  }

  /*
   * Of all the growth you've tracked, what share came from the market rather
   * than from your own saving? Null until there is something to divide by.
   */
  function marketShareOfGrowth() {
    const added = cumulativeContributions();
    const market = cumulativeMarketAndOther();
    const total = added + market;
    if (total === 0) return null;
    return market / total;
  }

  /* ---------- compensation ---------- */

  // The compensation record in force on a given date (latest one at or before).
  function currentCompensation(onDate = new Date()) {
    const target = parseDate(onDate);
    const eligible = COMPENSATION
      .filter((c) => parseDate(c.effectiveDate) <= target)
      .sort((a, b) => parseDate(a.effectiveDate) - parseDate(b.effectiveDate));
    return eligible[eligible.length - 1] ?? null;
  }

  // Non-elective employer money: paid regardless of what you contribute.
  function employerAuto(comp) {
    if (!comp) return null;
    return Math.round(comp.baseSalary * comp.employerAutoPct);
  }

  /*
   * Employer match: they match your contributions, but only up to a cap.
   * Contributing above the cap earns no additional match -- hence the min().
   */
  function employerMatch(comp) {
    if (!comp) return null;
    const matchedPct = Math.min(comp.employeeContribPct, comp.employerMatchCapPct);
    return Math.round(comp.baseSalary * matchedPct * comp.employerMatchRate);
  }

  function totalEmployerRetirement(comp) {
    if (!comp) return null;
    return employerAuto(comp) + employerMatch(comp);
  }

  /*
   * Free money being left on the table. Zero when you contribute at or above
   * the cap. Anything above zero should be shown loudly -- it is the one
   * number in this app that is directly, immediately actionable.
   */
  function unclaimedMatch(comp) {
    if (!comp) return null;
    const missedPct = Math.max(0, comp.employerMatchCapPct - comp.employeeContribPct);
    return Math.round(comp.baseSalary * missedPct * comp.employerMatchRate);
  }

  // What you can count on: salary plus employer retirement money. No bonuses.
  function baseAnnualComp(comp) {
    if (!comp) return null;
    return comp.baseSalary + totalEmployerRetirement(comp);
  }

  // Your own 401(k) contribution, for contribution-limit tracking later.
  function employeeContribution(comp) {
    if (!comp) return null;
    return Math.round(comp.baseSalary * comp.employeeContribPct);
  }

  /* ---------- income actually received ---------- */

  function incomeEventsBetween(startDate, endDate) {
    const start = parseDate(startDate);
    const end = parseDate(endDate);
    return INCOME_EVENTS.filter((e) => {
      const d = parseDate(e.date);
      return d > start && d <= end;
    });
  }

  function bonusesInLast12Months(asOf = new Date()) {
    const end = parseDate(asOf);
    const start = new Date(end);
    start.setFullYear(start.getFullYear() - 1);
    return incomeEventsBetween(start, end)
      .reduce((sum, e) => sum + e.amount, 0);
  }

  /*
   * What you actually earned over the last year: predictable pay plus the
   * bonuses that genuinely landed. This -- not target comp -- is the honest
   * denominator for the net-worth-to-income ratio.
   */
  function trailing12MonthIncome(asOf = new Date()) {
    const comp = currentCompensation(asOf);
    if (!comp) return null;
    return baseAnnualComp(comp) + bonusesInLast12Months(asOf);
  }

  function netWorthToIncomeRatio(periodId, asOf = new Date()) {
    const income = trailing12MonthIncome(asOf);
    if (income === null || income === 0) return null;
    return netWorth(periodId) / income;
  }

  /* ---------- lifetime ---------- */

  // Every bonus ever recorded, newest first. Feeds the bonus history chart.
  function allIncomeEvents() {
    return [...INCOME_EVENTS].sort((a, b) => parseDate(b.date) - parseDate(a.date));
  }

  return {
    parseDate,
    categoryKind, accountsIn, activeAccountsIn, isArchived, everRecorded,
    balanceOf, hasBalance,
    previousPeriod, latestPeriod,
    categoryTotal, totalAssets, totalLiabilities, netWorth, liquidAssets,
    periodChange, periodChangePct, debtToAssetRatio, categoryBreakdown,
    contributionFor, hasContribution, marketAndOther, growthPeriods,
    cumulativeContributions, cumulativeMarketAndOther, marketShareOfGrowth,
    currentCompensation, employerAuto, employerMatch, totalEmployerRetirement,
    unclaimedMatch, baseAnnualComp, employeeContribution,
    bonusesInLast12Months, trailing12MonthIncome, netWorthToIncomeRatio,
    allIncomeEvents,
  };
})();
