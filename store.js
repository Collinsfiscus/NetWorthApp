/*
 * Persistence.
 *
 * The app's data lives in this browser's localStorage, on this device only.
 * Nothing is uploaded anywhere -- there is no server to upload it to.
 *
 * IMPORTANT, and the reason CSV export exists: this storage is tied to the
 * installed app. It survives restarts, reboots and app updates, but it is NOT
 * backed up to iCloud, and deleting the app from the home screen deletes it.
 * The CSV export is the real backup. The app nags about it on purpose.
 *
 * Every read and write below is wrapped in try/catch, because storage can be
 * unavailable or full (private browsing, blocked site data) and the app should
 * still render rather than showing a blank screen.
 */

const STORAGE_KEY = 'networth.state.v1';

/*
 * These are the live data the rest of the app reads. They are declared with
 * `let` here, and reassigned whenever state loads or changes, so calc.js and
 * render.js can keep referring to them by name without knowing where the data
 * came from.
 */
let CATEGORIES, ACCOUNTS, PERIODS, BALANCES, COMPENSATION, INCOME_EVENTS,
    PERIOD_NOTES, CONTRIBUTIONS, ACCOUNT_CONTRIBUTIONS, BENCHMARKS, META;

const Store = (() => {

  let state = null;

  /*
   * The test page turns this off. Without it, running the tests would write
   * their fixture data straight over whatever is really saved on the device --
   * checking the maths must never be able to destroy your actual records.
   */
  let persist = true;
  const setPersistence = (on) => { persist = !!on; };

  // Deep copy, so loading the seed twice can't share mutable objects
  const clone = (o) => JSON.parse(JSON.stringify(o));

  // Point the globals at the current state
  function bind() {
    CATEGORIES    = state.categories;
    ACCOUNTS      = state.accounts;
    PERIODS       = state.periods;
    BALANCES      = state.balances;
    COMPENSATION  = state.compensation;
    INCOME_EVENTS = state.incomeEvents;
    PERIOD_NOTES  = state.periodNotes;
    CONTRIBUTIONS = state.contributions;
    ACCOUNT_CONTRIBUTIONS = state.accountContributions;
    BENCHMARKS    = state.benchmarks;
    META          = state.meta;
  }

  /*
   * Periods must always be in chronological order, because "previous period"
   * and the trajectory chart both depend on it. Sorting on every change means
   * you can backfill an old quarter and it lands in the right place.
   */
  function sortPeriods() {
    state.periods.sort((a, b) => Calc.parseDate(a.date) - Calc.parseDate(b.date));
  }

  /*
   * Fill in anything a stored state is missing. This is what lets an older
   * saved state keep working after the app gains a new field, instead of
   * throwing on a property that isn't there.
   */
  function migrate(s) {
    s.schemaVersion = s.schemaVersion ?? SCHEMA_VERSION;
    s.categories    = s.categories    ?? clone(SEED.categories);
    s.accounts      = s.accounts      ?? [];
    s.periods       = s.periods       ?? [];
    s.balances      = s.balances      ?? {};
    s.compensation  = s.compensation  ?? [];
    s.incomeEvents  = s.incomeEvents  ?? [];
    s.periodNotes   = s.periodNotes   ?? {};
    s.contributions = s.contributions ?? {};   // added in schema 2
    s.accountContributions = s.accountContributions ?? {};   // added in schema 4
    s.benchmarks    = s.benchmarks    ?? {};                 // added in schema 4
    s.meta          = s.meta          ?? { lastExport: null };
    s.meta.perAccountContributions = s.meta.perAccountContributions ?? true;
    // Points must stay in date order; everything that reads them assumes it
    Object.values(s.benchmarks).forEach((b) => {
      b.points = (b.points || []).sort((x, y) => Calc.parseDate(x.date) - Calc.parseDate(y.date));
    });
    s.accounts.forEach((a) => {
      a.isLiquid = a.isLiquid ?? false;
      a.archived = a.archived ?? false;   // added in schema 3
    });
    return s;
  }

  function load() {
    let raw = null;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
    } catch (e) {
      // Storage blocked entirely. Fall through to the seed; the app still runs,
      // it just can't remember anything between visits.
      console.warn('Storage unavailable, running from seed data.', e);
    }

    if (raw) {
      try {
        state = migrate(JSON.parse(raw));
      } catch (e) {
        // Corrupt JSON. Better to start clean than to crash on every load --
        // and this is exactly the situation the CSV backup exists for.
        console.error('Saved data could not be read; falling back to seed.', e);
        state = migrate(clone(SEED));
      }
    } else {
      state = migrate(clone(SEED));
    }

    bind();
    sortPeriods();
    return state;
  }

  // Replace everything in memory with the seed, without saving.
  function loadSeed() {
    state = migrate(clone(SEED));
    bind();
    sortPeriods();
    return state;
  }

  function save() {
    sortPeriods();
    bind();
    if (!persist) return true;   // tests run entirely in memory
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      console.error('Could not save.', e);
      return false;
    }
  }

  // Swap in a whole state object, e.g. after a CSV import.
  function replaceAll(next) {
    state = migrate(next);
    save();
    return state;
  }

  function reset() {
    state = migrate(clone(SEED));
    save();
    return state;
  }

  /* ---------- mutations ---------- */

  // Readable, collision-proof ids derived from the name: "Roth IRA" -> "roth_ira"
  function makeId(name, existing) {
    const base = String(name).toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'item';
    let id = base, n = 2;
    while (existing.some((x) => x.id === id)) id = `${base}_${n++}`;
    return id;
  }

  function addAccount({ name, category, isLiquid }) {
    const account = {
      id: makeId(name, state.accounts), name, category,
      isLiquid: !!isLiquid, archived: false,
    };
    state.accounts.push(account);
    save();
    return account;
  }

  /*
   * Archiving, for an account you no longer hold -- a car you sold, a loan you
   * paid off, a bank you left.
   *
   * It is deliberately NOT a delete. The history stays: the account keeps
   * every balance it ever had, so past periods still add up and the chart
   * doesn't change shape. It simply stops appearing in the entry form, so
   * recording a new period isn't cluttered with accounts that no longer exist.
   */
  function setAccountArchived(id, archived) {
    const a = state.accounts.find((x) => x.id === id);
    if (a) a.archived = !!archived;
    save();
  }

  function updateAccount(id, patch) {
    const a = state.accounts.find((x) => x.id === id);
    if (a) Object.assign(a, patch);
    save();
  }

  /*
   * Deleting an account also removes its balances. Without that the balances
   * object keeps rows pointing at an account that no longer exists, which
   * would quietly inflate nothing but would corrupt a CSV round trip.
   */
  function deleteAccount(id) {
    state.accounts = state.accounts.filter((a) => a.id !== id);
    Object.keys(state.balances).forEach((pid) => { delete state.balances[pid][id]; });
    Object.keys(state.accountContributions).forEach((pid) => {
      delete state.accountContributions[pid][id];
    });
    save();
  }

  /*
   * Granularity is INFERRED, never asked for.
   *
   * The form already collects a name and a date, and between them they say
   * everything: a label containing "Q3" is quarterly, and otherwise the gap to
   * the previous period settles it. Asking as well was redundant — a third
   * field on every entry for something already stated twice.
   *
   * It is still stored, because the CSV format carries it and older backups
   * have it.
   */
  function inferGranularity(label, date) {
    if (/\bQ[1-4]\b/i.test(label)) return 'quarterly';

    const target = Calc.parseDate(date);
    const prior = [...state.periods]
      .filter((p) => Calc.parseDate(p.date) < target)
      .sort((a, b) => Calc.parseDate(a.date) - Calc.parseDate(b.date))
      .pop();
    if (!prior) return 'annual';

    const days = (target - Calc.parseDate(prior.date)) / 86400000;
    return days < 200 ? 'quarterly' : 'annual';
  }

  function addPeriod({ label, date, granularity }) {
    const period = {
      id: makeId(label, state.periods),
      label,
      date,
      granularity: granularity || inferGranularity(label, date),
    };
    state.periods.push(period);
    state.balances[period.id] = state.balances[period.id] ?? {};
    save();
    return period;
  }

  // Renaming or re-dating a period re-derives its granularity.
  function updatePeriod(id, patch) {
    const p = state.periods.find((x) => x.id === id);
    if (p) {
      Object.assign(p, patch);
      p.granularity = inferGranularity(p.label, p.date);
    }
    save();
  }

  function deletePeriod(id) {
    state.periods = state.periods.filter((p) => p.id !== id);
    delete state.balances[id];
    delete state.periodNotes[id];
    delete state.contributions[id];
    delete state.accountContributions[id];
    save();
  }

  /*
   * Write one period's balances. `entries` maps accountId -> cents, and only
   * the accounts present are recorded -- an account left blank in the form
   * stays unrecorded rather than becoming a zero.
   */
  function setBalances(periodId, entries) {
    state.balances[periodId] = {};
    Object.entries(entries).forEach(([accountId, cents]) => {
      if (cents !== null && cents !== undefined) state.balances[periodId][accountId] = cents;
    });
    save();
  }

  /*
   * Record new money added during a period. null removes it, which means
   * "not tracked" rather than "added nothing" -- a real zero is meaningful
   * (a quarter where you saved nothing) and must stay distinguishable.
   */
  function setContribution(periodId, cents) {
    if (cents === null || cents === undefined) delete state.contributions[periodId];
    else state.contributions[periodId] = cents;
    save();
  }

  /*
   * Money paid into one account during one period. null removes it, meaning
   * "not tracked" rather than "added nothing" -- a real zero is meaningful
   * (a quarter where you deposited nothing into a brokerage) and the two give
   * different answers when computing a return.
   */
  function setAccountContribution(periodId, accountId, cents) {
    const forPeriod = state.accountContributions[periodId] ?? {};
    if (cents === null || cents === undefined) delete forPeriod[accountId];
    else forPeriod[accountId] = cents;

    if (Object.keys(forPeriod).length) state.accountContributions[periodId] = forPeriod;
    else delete state.accountContributions[periodId];
    save();
  }

  // Replace a whole period's per-account contributions in one write.
  function setAccountContributions(periodId, entries) {
    const cleaned = {};
    Object.entries(entries).forEach(([accountId, cents]) => {
      if (cents !== null && cents !== undefined) cleaned[accountId] = cents;
    });
    if (Object.keys(cleaned).length) state.accountContributions[periodId] = cleaned;
    else delete state.accountContributions[periodId];
    save();
  }

  /* ---------- benchmarks ---------- */

  /*
   * Store an index price series. Replaces any series with the same id, so
   * re-importing a longer download simply updates it rather than duplicating.
   */
  function putBenchmark({ id, name, points }) {
    const clean = points
      .filter((p) => p.date && Number.isFinite(p.level))
      .sort((a, b) => Calc.parseDate(a.date) - Calc.parseDate(b.date));
    state.benchmarks[id] = { id, name, points: clean };
    save();
    return state.benchmarks[id];
  }

  function deleteBenchmark(id) {
    delete state.benchmarks[id];
    save();
  }

  function setPref(key, value) {
    state.meta[key] = value;
    save();
  }

  function setPeriodNote(periodId, note) {
    if (note && note.trim()) state.periodNotes[periodId] = note.trim();
    else delete state.periodNotes[periodId];
    save();
  }

  function addCompensation(record) {
    record.id = makeId(`${record.company}_${record.effectiveDate}`, state.compensation);
    state.compensation.push(record);
    save();
    return record;
  }

  function updateCompensation(id, patch) {
    const c = state.compensation.find((x) => x.id === id);
    if (c) Object.assign(c, patch);
    save();
  }

  function deleteCompensation(id) {
    state.compensation = state.compensation.filter((c) => c.id !== id);
    save();
  }

  function addIncomeEvent(event) {
    event.id = makeId(`${event.type}_${event.date}`, state.incomeEvents);
    state.incomeEvents.push(event);
    save();
    return event;
  }

  function updateIncomeEvent(id, patch) {
    const e = state.incomeEvents.find((x) => x.id === id);
    if (e) Object.assign(e, patch);
    save();
  }

  function deleteIncomeEvent(id) {
    state.incomeEvents = state.incomeEvents.filter((e) => e.id !== id);
    save();
  }

  function markExported() {
    const d = new Date();
    state.meta.lastExport =
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    save();
  }

  // Days since the last CSV export, or null if there has never been one.
  function daysSinceExport() {
    if (!state.meta.lastExport) return null;
    const then = Calc.parseDate(state.meta.lastExport);
    return Math.floor((new Date() - then) / 86400000);
  }

  return {
    get state() { return state; },
    load, loadSeed, save, replaceAll, reset, makeId, setPersistence,
    addAccount, updateAccount, deleteAccount, setAccountArchived,
    addPeriod, updatePeriod, deletePeriod, inferGranularity,
    setBalances, setPeriodNote, setContribution,
    setAccountContribution, setAccountContributions,
    putBenchmark, deleteBenchmark, setPref,
    addCompensation, updateCompensation, deleteCompensation,
    addIncomeEvent, updateIncomeEvent, deleteIncomeEvent,
    markExported, daysSinceExport,
  };
})();
