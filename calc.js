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

  // Midnight on the same calendar day, for comparing dates without times.
  const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

  const DAY_MS = 24 * 60 * 60 * 1000;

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

  /* ---------- compensation ---------- */

  /*
   * Weeks used to annualise hourly pay.
   *
   * 52 flat, not 52.18. Hourly jobs are paid for hours actually worked, so a
   * more precise number of weeks would be false precision on top of an
   * estimated hours-per-week figure.
   */
  const WEEKS_PER_YEAR = 52;

  /*
   * What a record is worth over a year, however it is paid.
   *
   * Everything downstream -- the match, the unclaimed match, base comp, the
   * income ratio -- is a percentage of annual pay, so they all go through
   * here rather than reading baseSalary directly. An hourly record has no
   * baseSalary to read.
   */
  function annualSalary(comp) {
    if (!comp) return null;
    if (comp.payType === 'hourly') {
      return Math.round(comp.hourlyRate * (comp.hoursPerWeek || 0) * WEEKS_PER_YEAR);
    }
    return comp.baseSalary;
  }

  /*
   * Whether a record is still in force on a date.
   *
   * An ended record (an internship, a job left) stays in the history and
   * keeps its figures, but stops being "what I earn now". A null endDate
   * means current, which is the normal case.
   */
  function isCurrentOn(comp, onDate = new Date()) {
    /*
     * Compare whole days, not instants.
     *
     * parseDate turns '2023-08-31' into local midnight, but leaves a real
     * Date (such as `new Date()`, carrying the current time) alone. Compared
     * directly, a job whose last day is today looks already ended from one
     * second past midnight onwards.
     */
    const target = dayStart(parseDate(onDate));
    if (dayStart(parseDate(comp.effectiveDate)) > target) return false;
    if (!comp.endDate) return true;
    return dayStart(parseDate(comp.endDate)) >= target;
  }

  /*
   * The compensation record in force on a given date.
   *
   * Returns null when nothing is in force -- between an internship ending and
   * a job starting, that is the honest answer, and the Career tab says so
   * rather than quietly showing stale pay as though it were current.
   */
  function currentCompensation(onDate = new Date()) {
    const eligible = COMPENSATION
      .filter((c) => isCurrentOn(c, onDate))
      .sort((a, b) => parseDate(a.effectiveDate) - parseDate(b.effectiveDate));
    return eligible[eligible.length - 1] ?? null;
  }

  // Every record, newest first, for the history list.
  function compensationHistory() {
    return [...COMPENSATION]
      .sort((a, b) => parseDate(b.effectiveDate) - parseDate(a.effectiveDate));
  }

  // Non-elective employer money: paid regardless of what you contribute.
  function employerAuto(comp) {
    if (!comp) return null;
    return Math.round(annualSalary(comp) * comp.employerAutoPct);
  }

  /*
   * Employer match: they match your contributions, but only up to a cap.
   * Contributing above the cap earns no additional match -- hence the min().
   */
  function employerMatch(comp) {
    if (!comp) return null;
    const matchedPct = Math.min(comp.employeeContribPct, comp.employerMatchCapPct);
    return Math.round(annualSalary(comp) * matchedPct * comp.employerMatchRate);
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
    return Math.round(annualSalary(comp) * missedPct * comp.employerMatchRate);
  }

  // What you can count on: salary plus employer retirement money. No bonuses.
  function baseAnnualComp(comp) {
    if (!comp) return null;
    return annualSalary(comp) + totalEmployerRetirement(comp);
  }

  // Your own 401(k) contribution, for contribution-limit tracking later.
  function employeeContribution(comp) {
    if (!comp) return null;
    return Math.round(annualSalary(comp) * comp.employeeContribPct);
  }

  /* ---------- income by calendar year ---------- */

  const daysInYear = (year) =>
    ((year % 4 === 0 && year % 100 !== 0) || year % 400 === 0) ? 366 : 365;

  /*
   * How many days of a calendar year a pay record was in force.
   *
   * Both ends are inclusive: a job running 1 Jan to 31 Dec covers the whole
   * year, not one day short of it. A record with no end date runs to the end
   * of the year asked about.
   */
  function daysActiveInYear(comp, year) {
    const jan1 = new Date(year, 0, 1);
    const dec31 = new Date(year, 11, 31);

    const start = dayStart(parseDate(comp.effectiveDate));
    const end = comp.endDate ? dayStart(parseDate(comp.endDate)) : dec31;

    const from = start > jan1 ? start : jan1;
    const to = end < dec31 ? end : dec31;
    if (to < from) return 0;

    return Math.round((to - from) / DAY_MS) + 1;
  }

  /*
   * Base pay earned during a calendar year, prorated across every record
   * that was in force during it.
   *
   * This is an ESTIMATE, and deliberately a simple one. It assumes pay
   * arrived evenly across the days each record was active, which is what
   * salaried and regular hourly work look like. It cannot know about unpaid
   * leave, overtime, or a week between jobs that was not recorded. Treat it
   * as "what this job pays, for the part of the year you held it".
   */
  function basePayInYear(year) {
    return COMPENSATION.reduce((sum, c) => {
      const days = daysActiveInYear(c, year);
      if (!days) return sum;
      return sum + Math.round(annualSalary(c) * days / daysInYear(year));
    }, 0);
  }

  // Employer retirement money over the same prorated basis.
  function employerRetirementInYear(year) {
    return COMPENSATION.reduce((sum, c) => {
      const days = daysActiveInYear(c, year);
      if (!days) return sum;
      return sum + Math.round(totalEmployerRetirement(c) * days / daysInYear(year));
    }, 0);
  }

  // Bonuses are dated events, so these are exact rather than estimated.
  function bonusesInYear(year) {
    return INCOME_EVENTS
      .filter((e) => parseDate(e.date).getFullYear() === year)
      .reduce((sum, e) => sum + e.amount, 0);
  }

  /*
   * One row per calendar year, oldest first, from the first thing recorded
   * to the latest -- including future-dated records, so a bonus booked for
   * next year still appears rather than vanishing.
   */
  function incomeByYear({ asOf = new Date() } = {}) {
    const years = [];
    COMPENSATION.forEach((c) => {
      years.push(parseDate(c.effectiveDate).getFullYear());
      if (c.endDate) years.push(parseDate(c.endDate).getFullYear());
    });
    INCOME_EVENTS.forEach((e) => years.push(parseDate(e.date).getFullYear()));
    if (!years.length) return [];

    const thisYear = asOf.getFullYear();
    const first = Math.min(...years);
    const last = Math.max(...years, thisYear);

    const rows = [];
    for (let year = first; year <= last; year += 1) {
      const basePay = basePayInYear(year);
      const bonuses = bonusesInYear(year);
      const employer = employerRetirementInYear(year);

      // A year with nothing at all is a gap, not a zero-income year worth a bar
      if (!basePay && !bonuses && !employer) continue;

      rows.push({
        year,
        basePay,
        bonuses,
        employer,
        total: basePay + bonuses + employer,
        /*
         * The current year is still running, so its figure is not comparable
         * to a finished one. Flagged rather than hidden -- seeing the year so
         * far is useful, mistaking it for a pay cut is not.
         */
        inProgress: year === thisYear,
      });
    }
    return rows;
  }

  /*
   * Growth in what the job pays, from the earliest record to the one in
   * force now. Compares annualised figures, so an hourly job and a salaried
   * one sit on the same scale.
   */
  function payGrowth(asOf = new Date()) {
    const history = [...COMPENSATION]
      .sort((a, b) => parseDate(a.effectiveDate) - parseDate(b.effectiveDate));
    if (history.length < 2) return null;

    const first = history[0];
    const latest = currentCompensation(asOf) || history[history.length - 1];
    if (first.id === latest.id) return null;

    const from = annualSalary(first);
    const to = annualSalary(latest);
    if (!from) return null;

    const years =
      (parseDate(latest.effectiveDate) - parseDate(first.effectiveDate)) / (DAY_MS * 365.25);

    return {
      from, to, first, latest, years,
      changePct: (to - from) / from,
      /*
       * Compound annual growth rate. Averaging the yearly changes would
       * overstate it; pay compounds, since each raise is applied to the
       * previous figure.
       */
      annualizedPct: years >= 1 ? Math.pow(to / from, 1 / years) - 1 : null,
    };
  }

  /* ---------- what you kept ---------- */

  /*
   * How far from a year's end a period may sit and still stand for it.
   *
   * Balances are recorded on whatever date suits, not on 31 December. A
   * snapshot in mid-December is fairly called year-end; one from August is
   * not, and using it would compare a partial year against a full year's
   * income and report a savings rate that never happened.
   */
  const YEAR_END_TOLERANCE_DAYS = 45;

  function periodAtYearEnd(year) {
    const dec31 = new Date(year, 11, 31);
    const candidates = PERIODS
      .filter((p) => dayStart(parseDate(p.date)) <= dec31)
      .sort((a, b) => parseDate(a.date) - parseDate(b.date));

    const nearest = candidates[candidates.length - 1];
    if (!nearest) return null;

    const gap = (dec31 - dayStart(parseDate(nearest.date))) / DAY_MS;
    return gap <= YEAR_END_TOLERANCE_DAYS ? nearest : null;
  }

  /*
   * What a year's income turned into.
   *
   * NOT a savings rate in the budgeting sense. It is the change in net worth
   * over the year divided by everything earned that year, so it includes
   * investment gains and losses, and it is reduced by tax and by everything
   * spent. A market crash can make it negative in a year you saved hard.
   * The UI says so; the number is only honest alongside that.
   */
  function keptByYear() {
    return incomeByYear()
      .filter((row) => !row.inProgress)   // a part year has no year-end to measure to
      .map((row) => {
        const endPeriod = periodAtYearEnd(row.year);
        const startPeriod = periodAtYearEnd(row.year - 1);
        if (!endPeriod || !startPeriod) return null;

        const change = netWorth(endPeriod.id) - netWorth(startPeriod.id);
        return {
          year: row.year,
          income: row.total,
          change,
          from: startPeriod,
          to: endPeriod,
          keptPct: row.total > 0 ? change / row.total : null,
        };
      })
      .filter(Boolean);
  }

  /*
   * The same question across everything recorded: of all the money that came
   * in, how much is still here.
   */
  function keptLifetime() {
    const years = keptByYear();
    if (!years.length) return null;

    const income = years.reduce((sum, y) => sum + y.income, 0);
    const change = years.reduce((sum, y) => sum + y.change, 0);

    return {
      income,
      change,
      keptPct: income > 0 ? change / income : null,
      firstYear: years[0].year,
      lastYear: years[years.length - 1].year,
    };
  }

  /* ---------- milestones ---------- */

  /*
   * Thresholds worth noticing, in cents. Dense early, where each one is a
   * real milestone, then every 100k.
   */
  const MILESTONE_DOLLARS = [
    1000, 5000, 10000, 25000, 50000, 75000, 100000,
    150000, 200000, 250000, 300000, 400000, 500000,
    600000, 700000, 800000, 900000, 1000000,
  ];

  /*
   * Milestones already crossed, with the period that first showed each one.
   *
   * Deliberately backward-looking: no projected dates. A handful of periods
   * cannot support a credible forecast, and a wrong date presented
   * confidently is worse than no date.
   */
  function milestonesReached() {
    const ordered = [...PERIODS].sort((a, b) => parseDate(a.date) - parseDate(b.date));
    const reached = [];

    MILESTONE_DOLLARS.forEach((dollars) => {
      const amount = dollars * 100;
      // The first period at or above it, scanning forward through history
      const period = ordered.find((p) => netWorth(p.id) >= amount);
      if (period) reached.push({ amount, period });
    });

    return reached;
  }

  /*
   * The next threshold up, and the gap to it as things stand today. A
   * distance, not a date.
   */
  function nextMilestone() {
    const latest = latestPeriod();
    if (!latest) return null;

    const now = netWorth(latest.id);
    const dollars = MILESTONE_DOLLARS.find((d) => d * 100 > now);
    if (dollars === undefined) return null;

    const amount = dollars * 100;
    return { amount, remaining: amount - now, progress: amount > 0 ? now / amount : 0 };
  }

  /* ---------- age ---------- */

  /*
   * Age during a period, from the birth year alone.
   *
   * Year minus year, which is exact for the year-end snapshots this app is
   * built around and at most a year out otherwise. Asking for a full date of
   * birth would buy precision the feature does not need, for more personal
   * data than it is worth storing.
   */
  function ageAt(period) {
    if (!META.birthYear) return null;
    return parseDate(period.date).getFullYear() - META.birthYear;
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
    const bonuses = bonusesInLast12Months(asOf);

    /*
     * Between jobs there is no salary to annualise, but bonuses already
     * received are still income. Only when there is neither is the answer
     * genuinely unknown.
     */
    if (!comp) return bonuses > 0 ? bonuses : null;
    return baseAnnualComp(comp) + bonuses;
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
    currentCompensation, compensationHistory, annualSalary, isCurrentOn,
    daysInYear, daysActiveInYear, basePayInYear, employerRetirementInYear,
    bonusesInYear, incomeByYear, payGrowth,
    periodAtYearEnd, keptByYear, keptLifetime,
    milestonesReached, nextMilestone, ageAt,
    employerAuto, employerMatch, totalEmployerRetirement,
    unclaimedMatch, baseAnnualComp, employeeContribution,
    bonusesInLast12Months, trailing12MonthIncome, netWorthToIncomeRatio,
    allIncomeEvents,
  };
})();
