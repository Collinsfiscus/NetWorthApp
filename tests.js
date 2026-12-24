/*
 * Tests for calc.js, csv.js and the input parsing in ui.js.
 * Open tests.html in a browser to run them.
 *
 * No testing framework -- just a function that compares two values and records
 * the result. A framework would mean installing things, and for a hundred
 * assertions it would not buy anything.
 *
 * Expected values are derived by hand from tests-fixture.js, which uses round
 * invented numbers so the arithmetic is checkable by eye.
 */

Store.setPersistence(false);   // never let a test write over real saved data
Store.replaceAll(JSON.parse(JSON.stringify(FIXTURE)));

const results = [];

function check(name, actual, expected) {
  const pass = actual === expected;
  results.push({ name, pass, actual, expected });
}

// For ratios, where floating point makes exact equality the wrong test
function checkClose(name, actual, expected, tolerance = 0.0005) {
  const pass = actual !== null && Math.abs(actual - expected) <= tolerance;
  results.push({ name, pass, actual, expected });
}

// For code that must reject bad input rather than limp on with it
function checkThrows(name, fn) {
  let threw = false;
  try { fn(); } catch (e) { threw = true; }
  results.push({ name, pass: threw, actual: threw, expected: true });
}

const $ = (dollars) => Math.round(dollars * 100);

// Restore the fixture between groups that mutate it
const reload = () => Store.replaceAll(JSON.parse(JSON.stringify(FIXTURE)));

/* ---------- balance sheet totals ---------- */

check('2022 total assets',        Calc.totalAssets('2022'),        $(1000));
check('2023 total assets',        Calc.totalAssets('2023'),        $(13000));
check('2024 total assets',        Calc.totalAssets('2024'),        $(19000));
check('2025Q1 total assets',      Calc.totalAssets('2025Q1'),      $(43000));
check('2025Q1 total liabilities', Calc.totalLiabilities('2025Q1'), $(18000));
check('2025Q1 net worth',         Calc.netWorth('2025Q1'),         $(25000));
check('2023 net worth',           Calc.netWorth('2023'),           $(13000));

/* ---------- category totals ---------- */

check('2025Q1 cash',         Calc.categoryTotal('2025Q1', 'cash'),         $(10000));
check('2025Q1 retirement',   Calc.categoryTotal('2025Q1', 'retirement'),   $(8000));
check('2025Q1 investments',  Calc.categoryTotal('2025Q1', 'investments'),  $(5000));
check('2025Q1 other assets', Calc.categoryTotal('2025Q1', 'other_assets'), $(20000));
check('2025Q1 debt',         Calc.categoryTotal('2025Q1', 'debt'),         $(18000));

/* ---------- period-over-period ---------- */

check('2023 change ($)',   Calc.periodChange('2023'),   $(12000));   // 1,000 -> 13,000
check('2024 change ($)',   Calc.periodChange('2024'),   $(6000));    // 13,000 -> 19,000
check('2025Q1 change ($)', Calc.periodChange('2025Q1'), $(6000));    // 19,000 -> 25,000
checkClose('2023 change (%)', Calc.periodChangePct('2023'), 12.0, 0.0001);
checkClose('2024 change (%)', Calc.periodChangePct('2024'), 6 / 13, 0.0001);
checkClose('2025Q1 debt-to-asset', Calc.debtToAssetRatio('2025Q1'), 18 / 43, 0.0001);
check('no debt means zero ratio', Calc.debtToAssetRatio('2023'), 0);

/* ---------- edge cases: these are the ones that bite ---------- */

check('first period has no change',     Calc.periodChange('2022'),    null);
check('first period has no change %',   Calc.periodChangePct('2022'), null);
check('missing balance counts as zero', Calc.balanceOf('2022', 'checking'), 0);
check('missing balance is not recorded',Calc.hasBalance('2022', 'checking'), false);
check('recorded zero IS recorded',      Calc.hasBalance('2023', 'savings'), true);
check('recorded zero reads as zero',    Calc.balanceOf('2023', 'savings'),  0);
check('liabilities stored positive',    Calc.balanceOf('2025Q1', 'auto_loan') > 0, true);

/* ---------- liquidity ---------- */

// checking + savings + brokerage. Excludes the 401(k), the Roth and the car.
check('2025Q1 liquid assets', Calc.liquidAssets('2025Q1'), $(15000));
check('vehicle is not liquid',
  ACCOUNTS.find((a) => a.id === 'vehicle').isLiquid, false);
check('401k is not liquid',
  ACCOUNTS.find((a) => a.id === 'k401').isLiquid, false);
check('liquid excludes liabilities entirely',
  Calc.liquidAssets('2023'), $(8000));   // 5,000 checking + 0 savings + 3,000 brokerage

/* ---------- archiving ---------- */

/*
 * Archiving must never rewrite history. A car sold in 2025 was genuinely part
 * of net worth in 2024, so the totals for every past period have to be
 * identical before and after archiving it.
 */
const assetsBefore = Calc.totalAssets('2024');
const worthBefore  = Calc.netWorth('2025Q1');

Store.setAccountArchived('vehicle', true);

check('archiving leaves past assets untouched',  Calc.totalAssets('2024'), assetsBefore);
check('archiving leaves net worth untouched',    Calc.netWorth('2025Q1'), worthBefore);
check('archived account still counts in totals',
  Calc.categoryTotal('2025Q1', 'other_assets'), $(20000));

check('archived flag is readable',   Calc.isArchived('vehicle'), true);
check('archived is out of the entry form',
  Calc.activeAccountsIn('other_assets').length, 0);
check('archived is still in the ledger',
  Calc.accountsIn('other_assets').length, 1);
check('archived account has history worth showing',
  Calc.everRecorded('vehicle'), true);

Store.setAccountArchived('vehicle', false);
check('restoring brings it back to the form',
  Calc.activeAccountsIn('other_assets').length, 1);

// An account archived before it ever held anything is just clutter
Store.addAccount({ name: 'Never used', category: 'cash', isLiquid: true });
const unused = ACCOUNTS[ACCOUNTS.length - 1];
check('a brand-new account has no history', Calc.everRecorded(unused.id), false);
check('new accounts start unarchived', unused.archived, false);
reload();

/* ---------- granularity is inferred, not asked for ---------- */

// A label naming a quarter settles it on its own
check('quarter in the label',  Store.inferGranularity('Apr 2027 (Q2)', '2027-04-01'), 'quarterly');
check('bare quarter label',    Store.inferGranularity('Q3 2027', '2027-07-01'), 'quarterly');

// Otherwise the gap to the previous period decides
check('a year after the last period is annual',
  Store.inferGranularity('2026', '2026-12-31'), 'annual');
check('three months after is quarterly',
  Store.inferGranularity('Spring', '2025-04-01'), 'quarterly');
check('the very first period defaults to annual',
  Store.inferGranularity('2015', '2015-12-31'), 'annual');

// Adding a period without stating granularity still records one
const inferred = Store.addPeriod({ label: 'Apr 2025 (Q2)', date: '2025-04-01' });
check('addPeriod fills granularity in', inferred.granularity, 'quarterly');
check('the new period lands in date order',
  PERIODS[PERIODS.length - 1].id, inferred.id);

// Re-dating a period re-derives it
Store.updatePeriod(inferred.id, { label: '2025', date: '2025-12-31' });
check('re-dating re-derives granularity',
  PERIODS.find((p) => p.id === inferred.id).granularity, 'annual');
reload();

/* ---------- compensation ---------- */

const comp = Calc.currentCompensation(new Date(2024, 11, 1));

check('current comp is the Acme record', comp.id, 'acme_2024');
check('employer automatic 3%', Calc.employerAuto(comp),  $(3000));
check('employer match 4%',     Calc.employerMatch(comp), $(4000));
check('total employer 401(k)', Calc.totalEmployerRetirement(comp), $(7000));
check('base annual comp',      Calc.baseAnnualComp(comp), $(107000));
check('employee contribution 8%', Calc.employeeContribution(comp), $(8000));

// Contributing 8% against a 4% cap leaves nothing unclaimed
check('no unclaimed match when over the cap', Calc.unclaimedMatch(comp), 0);

// Drop below the cap and the shortfall must show
check('unclaimed match when under the cap',
  Calc.unclaimedMatch({ ...comp, employeeContribPct: 0.01 }), $(3000));

// The match is capped no matter how much you contribute
check('match is capped, not unlimited',
  Calc.employerMatch({ ...comp, employeeContribPct: 0.50 }), $(4000));

// A half-rate match: 50 cents on the dollar, up to the cap
check('fractional match rate',
  Calc.employerMatch({ ...comp, employerMatchRate: 0.5 }), $(2000));

/* ---------- compensation before any record existed ---------- */

check('no comp record before the start date',
  Calc.currentCompensation(new Date(2020, 0, 1)), null);
check('no base comp without a record', Calc.baseAnnualComp(null), null);
check('no match without a record',     Calc.employerMatch(null), null);

/* ---------- formatting an hourly rate ---------- */

// Rounding $24.50 to $25 would be the wrong rate, so rates keep their cents
check('an hourly rate keeps its cents', moneyExact($(24.5)), '$24.50');
check('a whole rate stays clean',       moneyExact($(25)), '$25');
check('cents below ten are padded',     moneyExact($(24.05)), '$24.05');
check('thousands are still grouped',    moneyExact($(1234.5)), '$1,234.50');
check('negatives keep their sign',      moneyExact($(-24.5)), '-$24.50');

/* ---------- hourly pay ---------- */

/*
 * $50/hr at 40 hrs/wk is $104,000 a year at 52 weeks. Every percentage below
 * must work off that figure, exactly as it would off a salary.
 */
Store.addCompensation({
  effectiveDate: '2025-02-01', endDate: null,
  company: 'Hourly Co', jobTitle: 'Contractor', employmentType: 'Contract',
  payType: 'hourly', hourlyRate: $(50), hoursPerWeek: 40, baseSalary: 0,
  employeeContribPct: 0.05, employerAutoPct: 0.02,
  employerMatchCapPct: 0.04, employerMatchRate: 0.5, notes: '',
});

const hourlyComp = Calc.currentCompensation(new Date('2025-06-01T12:00:00'));
check('the hourly record is the one in force', hourlyComp.company, 'Hourly Co');
check('hourly annualises at 52 weeks', Calc.annualSalary(hourlyComp), $(104000));
check('employer auto works off annualised pay',
  Calc.employerAuto(hourlyComp), $(2080));            // 104,000 x 2%
check('employer match works off annualised pay',
  Calc.employerMatch(hourlyComp), $(2080));           // 104,000 x 4% x 0.5
check('unclaimed match works off annualised pay',
  Calc.unclaimedMatch(hourlyComp), 0);                // contributing 5% > 4% cap
check('base annual comp for an hourly job',
  Calc.baseAnnualComp(hourlyComp), $(108160));        // 104,000 + 2,080 + 2,080

// A salaried record still reads its salary, not an hourly rate of zero
check('a salaried record is unaffected',
  Calc.annualSalary(FIXTURE.compensation[0]), $(100000));

// Hours left blank must not produce NaN
Store.updateCompensation(hourlyComp.id, { hoursPerWeek: 0 });
check('no hours recorded gives zero, not NaN',
  Calc.annualSalary(Calc.currentCompensation(new Date('2025-06-01T12:00:00'))), 0);
reload();

/* ---------- past positions ---------- */

/*
 * An internship that ended. It must stay in the history with its own
 * figures, but stop being treated as current pay.
 */
Store.addCompensation({
  effectiveDate: '2023-06-01', endDate: '2023-08-31',
  company: 'Intern Inc', jobTitle: 'Intern', employmentType: 'Internship',
  payType: 'hourly', hourlyRate: $(20), hoursPerWeek: 40, baseSalary: 0,
  employeeContribPct: 0, employerAutoPct: 0,
  employerMatchCapPct: 0, employerMatchRate: 0, notes: '',
});
const intern = COMPENSATION.find((c) => c.company === 'Intern Inc');

check('current during the internship',
  Calc.isCurrentOn(intern, new Date('2023-07-01T12:00:00')), true);
check('current on its last day',
  Calc.isCurrentOn(intern, new Date('2023-08-31T12:00:00')), true);
check('not current the day after it ended',
  Calc.isCurrentOn(intern, new Date('2023-09-01T12:00:00')), false);
check('not current before it started',
  Calc.isCurrentOn(intern, new Date('2023-05-31T12:00:00')), false);

/*
 * Whole days, not instants. Late on the last day the job is still current;
 * comparing a calendar date against a timestamp would end it at midnight.
 */
check('still current late on the final day',
  Calc.isCurrentOn(intern, new Date('2023-08-31T23:30:00')), true);
check('still current early on the first day',
  Calc.isCurrentOn(intern, new Date('2023-06-01T00:05:00')), true);

// Acme starts 2024-06-01, so look after that
check('an ended record is not picked as current pay',
  Calc.currentCompensation(new Date('2024-07-01T12:00:00')).company, 'Acme');
check('between the internship ending and Acme starting, nothing is in force',
  Calc.currentCompensation(new Date('2024-01-01T12:00:00')), null);
check('but it is the one in force while it ran',
  Calc.currentCompensation(new Date('2023-07-01T12:00:00')).company, 'Intern Inc');
check('and it stays in the history',
  Calc.compensationHistory().length, 2);
check('history is newest first',
  Calc.compensationHistory()[0].company, 'Acme');
reload();

/*
 * Every record ended: genuinely between jobs. The app must say so rather
 * than showing stale pay as though it were current.
 */
Store.updateCompensation(FIXTURE.compensation[0].id, { endDate: '2024-12-31' });
check('no record in force means no current pay',
  Calc.currentCompensation(new Date('2026-01-01T12:00:00')), null);
check('and employer figures are null, not zero',
  Calc.totalEmployerRetirement(Calc.currentCompensation(new Date('2026-01-01T12:00:00'))), null);
reload();

/* ---------- income by calendar year ---------- */

check('a normal year has 365 days', Calc.daysInYear(2023), 365);
check('a leap year has 366',        Calc.daysInYear(2024), 366);
check('1900 was not a leap year',   Calc.daysInYear(1900), 365);
check('2000 was',                   Calc.daysInYear(2000), 366);

/*
 * Acme runs from 2024-06-01 with no end date. June 1 to Dec 31 inclusive is
 * 214 days of a 366-day year, so 2024 earns 100,000 x 214/366 = 58,469.95.
 */
check('days active in the starting year', Calc.daysActiveInYear(FIXTURE.compensation[0], 2024), 214);
check('a full later year counts every day', Calc.daysActiveInYear(FIXTURE.compensation[0], 2025), 365);
check('nothing before it started', Calc.daysActiveInYear(FIXTURE.compensation[0], 2023), 0);

checkClose('base pay is prorated across the part-year',
  Calc.basePayInYear(2024), Math.round($(100000) * 214 / 366), 100);
check('a full year earns the full salary', Calc.basePayInYear(2025), $(100000));
check('a year before any job earns nothing', Calc.basePayInYear(2023), 0);

// Employer retirement money prorates the same way
check('employer money over a full year', Calc.employerRetirementInYear(2025), $(7000));

/*
 * An internship: hourly, three months, in a year with no other work. It must
 * contribute its own months and nothing more.
 */
Store.addCompensation({
  effectiveDate: '2023-06-01', endDate: '2023-08-31',
  company: 'Intern Inc', jobTitle: 'Intern', employmentType: 'Internship',
  payType: 'hourly', hourlyRate: $(20), hoursPerWeek: 40, baseSalary: 0,
  employeeContribPct: 0, employerAutoPct: 0,
  employerMatchCapPct: 0, employerMatchRate: 0, notes: '',
});
const internRec = COMPENSATION.find((c) => c.company === 'Intern Inc');

check('June 1 to Aug 31 inclusive is 92 days',
  Calc.daysActiveInYear(internRec, 2023), 92);
checkClose('the internship year earns only its months',
  Calc.basePayInYear(2023), Math.round($(41600) * 92 / 365), 100);   // $20/hr x 40 x 52
check('and nothing leaks into the following year',
  Calc.daysActiveInYear(internRec, 2024), 0);
check('an internship with no plan adds no employer money',
  Calc.employerRetirementInYear(2023), 0);

/* ---------- the yearly rows ---------- */

const years = Calc.incomeByYear({ asOf: new Date('2025-07-01T12:00:00') });
const yearOf = (y) => years.find((r) => r.year === y);

check('years with no income at all are skipped', yearOf(2022), undefined);
check('the internship year is listed', !!yearOf(2023), true);
check('its total is pay plus nothing else', yearOf(2023).total, yearOf(2023).basePay);
check('a finished year is not flagged in progress', yearOf(2024).inProgress, false);
check('the current year is', yearOf(2025).inProgress, true);
check('rows run oldest first', years[0].year < years[years.length - 1].year, true);

// The fixture's only bonus is dated 2024-03-01, so it belongs to 2024
check('bonuses land in the year received', yearOf(2024).bonuses, $(10000));
check('and not in a neighbouring year',    yearOf(2025).bonuses, 0);
check('a year total is its parts added up',
  yearOf(2024).total, yearOf(2024).basePay + yearOf(2024).bonuses + yearOf(2024).employer);
reload();

check('no records at all gives no rows',
  (Store.replaceAll({ ...JSON.parse(JSON.stringify(FIXTURE)), compensation: [], incomeEvents: [] }),
   Calc.incomeByYear().length), 0);
reload();

/* ---------- pay growth ---------- */

check('one record alone has no growth to show', Calc.payGrowth(), null);

// A raise from 100,000 to 125,000 exactly two years later
Store.addCompensation({
  effectiveDate: '2026-06-01', endDate: null,
  company: 'Acme', jobTitle: 'Senior Engineer', employmentType: 'Full-time',
  payType: 'salary', baseSalary: $(125000), hourlyRate: 0, hoursPerWeek: 0,
  employeeContribPct: 0.08, employerAutoPct: 0.03,
  employerMatchCapPct: 0.04, employerMatchRate: 1, notes: '',
});

const g = Calc.payGrowth(new Date('2026-07-01T12:00:00'));
check('it compares the first record with the one in force', g.from, $(100000));
check('and the latest', g.to, $(125000));
checkClose('total growth', g.changePct, 0.25);
checkClose('measured across two years', g.years, 2, 0.01);

/*
 * Compounded, not averaged: 25% over two years is 11.8% a year, not 12.5%.
 * Averaging would overstate every raise.
 */
checkClose('growth per year compounds', g.annualizedPct, Math.pow(1.25, 1 / 2) - 1);
check('which is less than halving the total', g.annualizedPct < 0.125, true);
reload();

/* ---------- what you kept ---------- */

/*
 * Fixture periods are 2022-12-31, 2023-12-31, 2024-12-31 and 2025Q1
 * (2025-01-01), so 2023 and 2024 both have a year-end at each end.
 */
check('a year-end period is found', Calc.periodAtYearEnd(2024).id, '2024');
check('and for the year before',    Calc.periodAtYearEnd(2023).id, '2023');
check('a year with nothing near its end has none', Calc.periodAtYearEnd(2019), null);

/*
 * 2025Q1 is dated 1 January, which is 364 days from the end of 2025 -- far
 * outside the tolerance. Using it as a year-end would compare a single day
 * of balances against a full year of income.
 */
check('a period far from the year end is refused', Calc.periodAtYearEnd(2025), null);

const kept = Calc.keptByYear();
const keptIn = (y) => kept.find((k) => k.year === y);

// 2024: net worth 13,000 -> 19,000, so 6,000 kept
check('the change is measured year-end to year-end', keptIn(2024).change, $(6000));
check('against that year\'s income', keptIn(2024).income, Calc.incomeByYear().find((r) => r.year === 2024).total);
checkClose('and the share kept follows',
  keptIn(2024).keptPct, $(6000) / keptIn(2024).income);
check('the year in progress is left out', kept.some((k) => k.year === 2025), false);

const lifetime = Calc.keptLifetime();
check('lifetime income adds up the years',
  lifetime.income, kept.reduce((s2, k) => s2 + k.income, 0));
check('as does the change',
  lifetime.change, kept.reduce((s2, k) => s2 + k.change, 0));
reload();

// With no pay recorded there is no income to compare against
Store.replaceAll({ ...JSON.parse(JSON.stringify(FIXTURE)), compensation: [], incomeEvents: [] });
check('no income means nothing to report', Calc.keptByYear().length, 0);
check('and no lifetime figure either', Calc.keptLifetime(), null);
reload();

/* ---------- milestones ---------- */

/*
 * Fixture net worth: 2022 = 1,000, 2023 = 13,000, 2024 = 19,000,
 * 2025Q1 = 25,000. So 1,000 / 5,000 / 10,000 / 25,000 are crossed.
 */
const miles = Calc.milestonesReached();
const mile = (dollars) => miles.find((m) => m.amount === $(dollars));

check('the $1k milestone is credited to the first period', mile(1000).period.id, '2022');
check('$5k to the period that first showed it',            mile(5000).period.id, '2023');
check('$10k likewise',                                     mile(10000).period.id, '2023');
check('$25k to the latest',                                mile(25000).period.id, '2025Q1');
check('a milestone never reached is absent',               mile(50000), undefined);
check('milestones come back smallest first',
  miles[0].amount < miles[miles.length - 1].amount, true);

/*
 * Crossing is credited to the FIRST period at or above the figure, even
 * though later periods are above it too.
 */
check('the crossing period is the earliest qualifying one', mile(1000).period.id, '2022');

const next = Calc.nextMilestone();
check('the next milestone is the first one above today', next.amount, $(50000));
check('with the gap to it', next.remaining, $(25000));
checkClose('and progress toward it', next.progress, 0.5);

/* ---------- age ---------- */

check('no birth year means no age', Calc.ageAt(PERIODS[0]), null);

Store.setMeta('birthYear', 1990);
check('age at the 2022 period', Calc.ageAt(PERIODS[0]), 32);
check('age at the 2024 period', Calc.ageAt(PERIODS[2]), 34);
check('milestones can be labelled with it', Calc.ageAt(mile(1000).period), 32);
reload();

check('birth year survives a CSV round trip',
  (Store.setMeta('birthYear', 1990), CSV.toState(CSV.build()).meta.birthYear), 1990);
check('and no birth year stays absent',
  (Store.setMeta('birthYear', null), CSV.toState(CSV.build()).meta.birthYear), null);
reload();

/* ---------- income actually received ---------- */

// As of Dec 2024, the March 2024 bonus is inside the trailing year
check('bonus counted in trailing 12 months',
  Calc.bonusesInLast12Months(new Date(2024, 11, 1)), $(10000));
check('trailing 12-month income',
  Calc.trailing12MonthIncome(new Date(2024, 11, 1)), $(117000));

// By mid-2025 that bonus has aged out
check('old bonus drops out of the window',
  Calc.bonusesInLast12Months(new Date(2025, 5, 1)), 0);

checkClose('net worth to income',
  Calc.netWorthToIncomeRatio('2025Q1', new Date(2024, 11, 1)), 25 / 117, 0.0005);

/* ---------- date parsing ---------- */

// Regression test. `new Date('2024-12-31')` is UTC midnight, which renders as
// Dec 30 anywhere behind Greenwich. These are calendar dates, not moments, so
// they must survive the round trip unchanged.
const parsed = Calc.parseDate('2024-12-31');
check('parsed year',  parsed.getFullYear(), 2024);
check('parsed month', parsed.getMonth(), 11);     // 0-indexed: 11 = December
check('parsed day does not shift', parsed.getDate(), 31);
check('date renders as entered',
  parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), 'Dec 31');

/* ---------- CSV round trip ---------- */

/*
 * The most important tests in the file. The CSV is the only backup that
 * survives the app being deleted, so "export then import" has to reproduce
 * the data exactly. A silent loss here would only be discovered at the worst
 * possible moment.
 */
reload();
Store.setAccountArchived('checking', true);

const exported = CSV.build();
const restored = CSV.toState(exported);

check('round trip keeps account count', restored.accounts.length, ACCOUNTS.length);
check('round trip keeps period count',  restored.periods.length,  PERIODS.length);
check('round trip keeps comp count',    restored.compensation.length, COMPENSATION.length);
check('round trip keeps income count',  restored.incomeEvents.length, INCOME_EVENTS.length);
check('round trip keeps a balance exactly', restored.balances['2025Q1'].roth, $(6000));
check('round trip keeps salary exactly',    restored.compensation[0].baseSalary, $(100000));
check('round trip keeps a percentage',      restored.compensation[0].employerMatchCapPct, 0.04);
check('round trip keeps the match rate',    restored.compensation[0].employerMatchRate, 1);
check('round trip keeps the liquid flag',
  restored.accounts.find((a) => a.id === 'vehicle').isLiquid, false);
check('round trip keeps the archived flag',
  restored.accounts.find((a) => a.id === 'checking').archived, true);
check('round trip keeps unarchived accounts unarchived',
  restored.accounts.find((a) => a.id === 'savings').archived, false);

check('round trip keeps period notes', restored.periodNotes['2025Q1'], 'Bought a car');

// A recorded zero must stay recorded, not vanish into "never entered"
check('round trip preserves a recorded zero', restored.balances['2023'].savings, 0);
check('round trip does not invent a missing balance',
  restored.balances['2022'].checking, undefined);

// Re-running the whole calculation on the restored data must agree
Store.replaceAll(JSON.parse(JSON.stringify(restored)));
check('net worth survives a round trip', Calc.netWorth('2025Q1'), $(25000));
check('assets survive a round trip',     Calc.totalAssets('2025Q1'), $(43000));
check('liabilities survive a round trip', Calc.totalLiabilities('2025Q1'), $(18000));
reload();

/* ---------- backward compatibility ---------- */

/*
 * Older backups must keep working, including the ones holding data this
 * version no longer uses. A schema 2-4 file carries CONTRIBUTION,
 * ACCOUNT_CONTRIBUTION and BENCHMARK rows; those must be skipped quietly
 * while everything else restores intact.
 */
const withDropped = exported.split('\r\n');
const header = withDropped[0];
const idx = (name) => header.split(',').indexOf(name);
const pad = (cells) => {
  const row = new Array(header.split(',').length).fill('');
  Object.entries(cells).forEach(([k, v]) => { row[idx(k)] = v; });
  return row.map(CSV.escapeField).join(',');
};

const v4 = [
  ...withDropped,
  pad({ record_type: 'CONTRIBUTION', period_id: '2024', amount: '4000.00' }),
  pad({ record_type: 'ACCOUNT_CONTRIBUTION', period_id: '2024', account_id: 'brokerage', amount: '2500.00' }),
  pad({ record_type: 'BENCHMARK', id: 'sp', name: 'S&P 500' }),
  pad({ record_type: 'BENCHMARK_POINT', id: 'sp', date: '2024-12-31' }),
].join('\r\n');

const fromV4 = CSV.toState(v4);
check('a version 4 backup still imports', fromV4.accounts.length, FIXTURE.accounts.length);
check('and keeps every period', fromV4.periods.length, FIXTURE.periods.length);
check('and keeps every balance', fromV4.balances['2025Q1'].checking, $(7000));
check('and keeps pay records', fromV4.compensation.length, FIXTURE.compensation.length);
check('contributions are dropped, not carried', fromV4.contributions, undefined);
check('benchmarks are dropped, not carried', fromV4.benchmarks, undefined);

// And the figures still come out right after such an import
Store.replaceAll(JSON.parse(JSON.stringify(fromV4)));
check('a version 4 import still totals correctly',
  Calc.netWorth('2025Q1'), $(25000));
reload();

const v1 = exported;
const fromV1 = CSV.toState(v1);
check('an older file still imports', fromV1.accounts.length, FIXTURE.accounts.length);

// Strip the archived column entirely, as a schema-1 export would have
const headerCells = exported.split('\r\n')[0].split(',');
const archIdx = headerCells.indexOf('archived');
const noArchived = exported.split('\r\n')
  .map((line) => CSV.parse(line)[0])
  .filter(Boolean)
  .map((cells) => cells.filter((_, i) => i !== archIdx).map(CSV.escapeField).join(','))
  .join('\r\n');
const fromNoArch = CSV.toState(noArchived);
check('a file without the archived column imports',
  fromNoArch.accounts.length, FIXTURE.accounts.length);
check('missing archived column reads as not archived',
  fromNoArch.accounts.every((a) => a.archived === false), true);

// A file from a FUTURE version must be refused, not misread.
// Derived from whatever the current version is, so bumping the schema does
// not quietly turn this test into a no-op.
const metaLine = exported.split('\r\n').find((l) => l.startsWith('META,'));
const newerFile = exported.replace(metaLine, metaLine.replace(`,${SCHEMA_VERSION},`, ',99,'));
check('the test actually changed the version', newerFile === exported, false);

let refusedNewer = false;
try {
  CSV.toState(newerFile);
} catch (e) {
  refusedNewer = /newer version/.test(e.message);
}
check('a newer file is refused', refusedNewer, true);

// Junk must be rejected rather than importing an empty app over real data
let rejectedJunk = false;
try { CSV.toState('hello,world\n1,2'); } catch (e) { rejectedJunk = true; }
check('a non-backup file is rejected', rejectedJunk, true);

let rejectedEmpty = false;
try { CSV.toState(''); } catch (e) { rejectedEmpty = true; }
check('an empty file is rejected', rejectedEmpty, true);

/* ---------- CSV escaping ---------- */

// An account named "Savings, joint" would split into two columns unquoted.
check('comma is quoted',      CSV.escapeField('Savings, joint'), '"Savings, joint"');
check('quote is doubled',     CSV.escapeField('He said "hi"'),   '"He said ""hi"""');
check('newline is quoted',    CSV.escapeField('a\nb'),           '"a\nb"');
check('plain text untouched', CSV.escapeField('Roth IRA'),       'Roth IRA');

const tricky = CSV.parse('a,b\n"x, y","he said ""no"""\n');
check('parser splits quoted comma correctly', tricky[1][0], 'x, y');
check('parser unescapes doubled quotes',      tricky[1][1], 'he said "no"');

// Round-trip an account name that would break a naive parser
Store.addAccount({ name: 'Savings, "joint", #2', category: 'cash', isLiquid: true });
const awkward = CSV.toState(CSV.build()).accounts.find((a) => a.name.includes('joint'));
check('an awkward account name survives', awkward.name, 'Savings, "joint", #2');
reload();

/* ---------- money input parsing ---------- */

check('plain number',        UI.parseMoney('1234.56'), 123456);
check('currency formatting', UI.parseMoney('$1,234.56'), 123456);
check('blank is not zero',   UI.parseMoney(''), null);
check('whitespace is blank', UI.parseMoney('   '), null);
check('garbage is blank',    UI.parseMoney('abc'), null);
check('zero is zero',        UI.parseMoney('0'), 0);
check('negative is kept',    UI.parseMoney('-50'), -5000);

check('percent as whole number', UI.parsePercent('8'), 0.08);
check('percent with sign',       UI.parsePercent('8%'), 0.08);
check('percent as decimal',      UI.parsePercent('0.08'), 0.08);
check('blank percent is zero',   UI.parsePercent(''), 0);

/* ---------- the shipped seed carries no personal data ---------- */

/*
 * The app is published to a public site, so seed.js must never contain real
 * balances, pay or employer details. These tests fail loudly if any get
 * committed by accident.
 */
check('seed ships no periods',      SEED.periods.length, 0);
check('seed ships no balances',     Object.keys(SEED.balances).length, 0);
check('seed ships no compensation', SEED.compensation.length, 0);
check('seed ships no income events',SEED.incomeEvents.length, 0);
check('the seed carries no removed buckets',
  SEED.contributions === undefined && SEED.benchmarks === undefined, true);
check('seed ships no period notes', Object.keys(SEED.periodNotes).length, 0);

/* ---------- render ---------- */

const passed = results.filter((r) => r.pass).length;
const failed = results.length - passed;

document.getElementById('summary').innerHTML =
  `<strong class="${failed ? 'fail' : 'pass'}">${passed} passed, ${failed} failed</strong>`;

document.getElementById('results').innerHTML = results.map((r) => `
  <tr class="${r.pass ? 'pass' : 'fail'}">
    <td>${r.pass ? '✓' : '✗'}</td>
    <td>${r.name}</td>
    <td>${r.pass ? '' : `got <code>${r.actual}</code>, expected <code>${r.expected}</code>`}</td>
  </tr>`).join('');
