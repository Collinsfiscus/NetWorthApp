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

/* ---------- growth breakdown ---------- */

check('no contribution recorded',        Calc.contributionFor('2024'), null);
check('hasContribution is false',        Calc.hasContribution('2024'), false);
check('no split without a contribution', Calc.marketAndOther('2024'), null);
check('growth periods empty',            Calc.growthPeriods().length, 0);
check('market share undefined',          Calc.marketShareOfGrowth(), null);

// 2024 net worth rose 6,000. If 4,000 was money added, 2,000 is market.
Store.setContribution('2024', $(4000));
check('contribution reads back', Calc.contributionFor('2024'), $(4000));
check('market is the residual',  Calc.marketAndOther('2024'), $(2000));
check('period now counted',      Calc.growthPeriods().length, 1);
checkClose('market share of growth', Calc.marketShareOfGrowth(), 2 / 6, 0.0001);

// A recorded zero means "I saved nothing", NOT "untracked"
Store.setContribution('2025Q1', 0);
check('a recorded zero is tracked',      Calc.hasContribution('2025Q1'), true);
check('zero contribution reads as 0',    Calc.contributionFor('2025Q1'), 0);
check('all growth attributed to market', Calc.marketAndOther('2025Q1'), $(6000));

// Contributing more than the gain means the market lost money
Store.setContribution('2023', $(20000));
check('market can be negative', Calc.marketAndOther('2023'), $(12000 - 20000));

// Removing it returns the period to untracked
Store.setContribution('2023', null);
check('null removes tracking', Calc.hasContribution('2023'), false);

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
Store.setContribution('2024', $(4000));
Store.setContribution('2025Q1', 0);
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

// Contributions were added in schema 2; a recorded zero must survive as zero
check('round trip keeps a contribution',      restored.contributions['2024'], $(4000));
check('round trip keeps a zero contribution', restored.contributions['2025Q1'], 0);
check('round trip does not invent a contribution',
  restored.contributions['2022'], undefined);

// Re-running the whole calculation on the restored data must agree
Store.replaceAll(JSON.parse(JSON.stringify(restored)));
check('net worth survives a round trip', Calc.netWorth('2025Q1'), $(25000));
check('assets survive a round trip',     Calc.totalAssets('2025Q1'), $(43000));
check('growth survives a round trip',    Calc.marketAndOther('2024'), $(2000));
reload();

/* ---------- backward compatibility ---------- */

/*
 * Older backups must keep working. A version 1 file has no CONTRIBUTION rows
 * and no `archived` column; both must read as absent rather than failing.
 */
const v1 = exported
  .split('\r\n')
  .filter((line) => !line.startsWith('CONTRIBUTION,'))
  .join('\r\n');
const fromV1 = CSV.toState(v1);
check('an older file still imports', fromV1.accounts.length, FIXTURE.accounts.length);
check('an older file has no contributions', Object.keys(fromV1.contributions).length, 0);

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
check('seed ships no contributions',Object.keys(SEED.contributions).length, 0);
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
