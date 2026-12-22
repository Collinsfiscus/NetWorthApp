/*
 * CSV export and import.
 *
 * This is the backup system, not a convenience feature. Browser storage is
 * lost if the app is deleted from the home screen, and it isn't covered by
 * iCloud backup. The exported file is the only copy that survives that.
 *
 * FORMAT: one file, one header row, one row per record. A `record_type`
 * column says what each row is, and each row fills only the columns relevant
 * to it. That keeps everything in a single file you can open in Excel or
 * Sheets and still read, while round-tripping exactly.
 *
 * The first row is always a META record carrying the schema version. If the
 * format ever changes, bump SCHEMA_VERSION and teach the importer to read the
 * older number -- never silently reinterpret an old file.
 */

const CSV = (() => {

  // Column order of the exported file. Adding a column is safe; the importer
  // reads by header name, not by position.
  const COLUMNS = [
    'record_type', 'id', 'name', 'category', 'is_liquid', 'archived',
    'period_id', 'label', 'date', 'granularity',
    'account_id', 'amount',
    'type', 'notes',
    'company', 'job_title', 'employment_type', 'base_salary',
    'employee_contrib_pct', 'employer_auto_pct', 'employer_match_cap_pct', 'employer_match_rate',
    'schema_version', 'kind', 'level',
  ];

  /* ---------------- writing ---------------- */

  /*
   * Quote a value for CSV. A field needs quoting if it contains a comma, a
   * quote or a newline; embedded quotes are doubled. Getting this wrong is
   * how an account name like "Savings, joint" silently splits into two
   * columns and corrupts the whole file.
   */
  function escapeField(value) {
    if (value === null || value === undefined) return '';
    const s = String(value);
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  const row = (obj) => COLUMNS.map((c) => escapeField(obj[c])).join(',');

  function build() {
    const lines = [COLUMNS.join(',')];

    lines.push(row({ record_type: 'META', schema_version: SCHEMA_VERSION }));

    CATEGORIES.forEach((c) =>
      lines.push(row({ record_type: 'CATEGORY', id: c.id, label: c.label, kind: c.kind })));

    ACCOUNTS.forEach((a) =>
      lines.push(row({
        record_type: 'ACCOUNT', id: a.id, name: a.name,
        category: a.category, is_liquid: a.isLiquid ? 'true' : 'false',
        archived: a.archived ? 'true' : 'false',
      })));

    PERIODS.forEach((p) =>
      lines.push(row({
        record_type: 'PERIOD', id: p.id, label: p.label,
        date: p.date, granularity: p.granularity,
      })));

    /*
     * Balances export in DOLLARS, not cents, so the file is readable by a
     * human and by a spreadsheet. The importer multiplies back up. Only
     * recorded balances are written -- a blank stays blank on the round trip.
     */
    PERIODS.forEach((p) => {
      const forPeriod = BALANCES[p.id] || {};
      Object.entries(forPeriod).forEach(([accountId, cents]) =>
        lines.push(row({
          record_type: 'BALANCE', period_id: p.id,
          account_id: accountId, amount: (cents / 100).toFixed(2),
        })));
    });

    COMPENSATION.forEach((c) =>
      lines.push(row({
        record_type: 'COMPENSATION', id: c.id, date: c.effectiveDate,
        company: c.company, job_title: c.jobTitle, employment_type: c.employmentType,
        base_salary: (c.baseSalary / 100).toFixed(2),
        employee_contrib_pct: c.employeeContribPct,
        employer_auto_pct: c.employerAutoPct,
        employer_match_cap_pct: c.employerMatchCapPct,
        employer_match_rate: c.employerMatchRate,
        notes: c.notes,
      })));

    INCOME_EVENTS.forEach((e) =>
      lines.push(row({
        record_type: 'INCOME_EVENT', id: e.id, date: e.date, type: e.type,
        amount: (e.amount / 100).toFixed(2), notes: e.notes,
      })));

    Object.entries(PERIOD_NOTES).forEach(([periodId, note]) =>
      lines.push(row({ record_type: 'PERIOD_NOTE', period_id: periodId, notes: note })));

    // Added in schema 2. A version 1 file simply has none of these.
    Object.entries(CONTRIBUTIONS).forEach(([periodId, cents]) =>
      lines.push(row({
        record_type: 'CONTRIBUTION', period_id: periodId,
        amount: (cents / 100).toFixed(2),
      })));

    // Added in schema 4: what was paid into each account, period by period
    Object.entries(ACCOUNT_CONTRIBUTIONS).forEach(([periodId, forPeriod]) =>
      Object.entries(forPeriod).forEach(([accountId, cents]) =>
        lines.push(row({
          record_type: 'ACCOUNT_CONTRIBUTION', period_id: periodId,
          account_id: accountId, amount: (cents / 100).toFixed(2),
        }))));

    /*
     * Index price series. These can run to hundreds of rows, which is the
     * main reason a backup file is bigger than the rest of the data suggests.
     * They are included so a restore brings back a working comparison without
     * re-downloading anything.
     */
    Object.values(BENCHMARKS).forEach((b) => {
      lines.push(row({ record_type: 'BENCHMARK', id: b.id, name: b.name }));
      b.points.forEach((pt) =>
        lines.push(row({
          record_type: 'BENCHMARK_POINT', id: b.id, date: pt.date, level: pt.level,
        })));
    });

    // \r\n line endings, because Excel on Windows expects them
    return lines.join('\r\n');
  }

  /* ---------------- reading ---------------- */

  /*
   * A real CSV parser. A naive split(',') breaks the moment a field contains
   * a comma, which notes and account names certainly will. This walks the
   * text character by character, tracking whether it is inside quotes.
   */
  function parse(text) {
    const rows = [];
    let field = '';
    let record = [];
    let inQuotes = false;

    // Strip a UTF-8 byte order mark, which Excel likes to add
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];

      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }  // escaped quote
          else inQuotes = false;
        } else {
          field += ch;
        }
        continue;
      }

      if (ch === '"') { inQuotes = true; }
      else if (ch === ',') { record.push(field); field = ''; }
      else if (ch === '\r') { /* handled by the \n that follows */ }
      else if (ch === '\n') { record.push(field); rows.push(record); record = []; field = ''; }
      else { field += ch; }
    }

    // Whatever is left over after the final line, if the file lacks a trailing newline
    if (field.length || record.length) { record.push(field); rows.push(record); }

    return rows.filter((r) => r.some((c) => c !== ''));
  }

  const toCents = (s) => {
    const n = parseFloat(s);
    return Number.isFinite(n) ? Math.round(n * 100) : 0;
  };

  const toNum = (s, fallback = 0) => {
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : fallback;
  };

  /*
   * Turn CSV text into a complete state object.
   *
   * Throws on anything it can't make sense of, rather than importing a
   * half-built state. The caller catches and reports, leaving existing data
   * untouched -- a failed import must never be able to destroy what is there.
   */
  function toState(text) {
    const rows = parse(text);
    if (!rows.length) throw new Error('The file is empty.');

    const header = rows[0].map((h) => h.trim());
    if (!header.includes('record_type')) {
      throw new Error('This does not look like a Net Worth backup file (no record_type column).');
    }

    // Read by header NAME, so a file with reordered or extra columns still works
    const idx = {};
    header.forEach((h, i) => { idx[h] = i; });
    const get = (r, name) => (idx[name] === undefined ? '' : (r[idx[name]] ?? '').trim());

    const next = {
      schemaVersion: SCHEMA_VERSION,
      categories: [], accounts: [], periods: [], balances: {},
      compensation: [], incomeEvents: [], periodNotes: {}, contributions: {},
      accountContributions: {}, benchmarks: {},
      meta: { lastExport: null, perAccountContributions: true },
    };

    let sawVersion = null;

    rows.slice(1).forEach((r) => {
      switch (get(r, 'record_type')) {
        case 'META':
          sawVersion = parseInt(get(r, 'schema_version'), 10);
          break;

        case 'CATEGORY':
          next.categories.push({
            id: get(r, 'id'), label: get(r, 'label'), kind: get(r, 'kind'),
          });
          break;

        case 'ACCOUNT':
          next.accounts.push({
            id: get(r, 'id'),
            name: get(r, 'name'),
            category: get(r, 'category'),
            isLiquid: get(r, 'is_liquid').toLowerCase() === 'true',
            // Absent in schema 1 and 2 files, which is correctly read as false
            archived: get(r, 'archived').toLowerCase() === 'true',
          });
          break;

        case 'PERIOD':
          next.periods.push({
            id: get(r, 'id'), label: get(r, 'label'),
            date: get(r, 'date'), granularity: get(r, 'granularity') || 'annual',
          });
          break;

        case 'BALANCE': {
          const pid = get(r, 'period_id');
          next.balances[pid] = next.balances[pid] || {};
          next.balances[pid][get(r, 'account_id')] = toCents(get(r, 'amount'));
          break;
        }

        case 'COMPENSATION':
          next.compensation.push({
            id: get(r, 'id'),
            effectiveDate: get(r, 'date'),
            company: get(r, 'company'),
            jobTitle: get(r, 'job_title'),
            employmentType: get(r, 'employment_type'),
            baseSalary: toCents(get(r, 'base_salary')),
            employeeContribPct: toNum(get(r, 'employee_contrib_pct')),
            employerAutoPct: toNum(get(r, 'employer_auto_pct')),
            employerMatchCapPct: toNum(get(r, 'employer_match_cap_pct')),
            employerMatchRate: toNum(get(r, 'employer_match_rate'), 1),
            notes: get(r, 'notes'),
          });
          break;

        case 'INCOME_EVENT':
          next.incomeEvents.push({
            id: get(r, 'id'), date: get(r, 'date'),
            type: get(r, 'type') || 'bonus',
            amount: toCents(get(r, 'amount')), notes: get(r, 'notes'),
          });
          break;

        case 'PERIOD_NOTE':
          next.periodNotes[get(r, 'period_id')] = get(r, 'notes');
          break;

        case 'CONTRIBUTION':
          next.contributions[get(r, 'period_id')] = toCents(get(r, 'amount'));
          break;

        case 'ACCOUNT_CONTRIBUTION': {
          const pid = get(r, 'period_id');
          next.accountContributions[pid] = next.accountContributions[pid] || {};
          next.accountContributions[pid][get(r, 'account_id')] = toCents(get(r, 'amount'));
          break;
        }

        case 'BENCHMARK': {
          const id = get(r, 'id');
          next.benchmarks[id] = next.benchmarks[id] || { id, name: '', points: [] };
          next.benchmarks[id].name = get(r, 'name');
          break;
        }

        case 'BENCHMARK_POINT': {
          const id = get(r, 'id');
          next.benchmarks[id] = next.benchmarks[id] || { id, name: id, points: [] };
          const level = parseFloat(get(r, 'level'));
          if (Number.isFinite(level)) {
            next.benchmarks[id].points.push({ date: get(r, 'date'), level });
          }
          break;
        }

        default:
          // Unknown row types are ignored rather than fatal, so a newer file
          // opened by an older build loses only what it doesn't understand.
          break;
      }
    });

    if (sawVersion && sawVersion > SCHEMA_VERSION) {
      throw new Error(
        `This file was written by a newer version of the app (format ${sawVersion}, ` +
        `this build reads ${SCHEMA_VERSION}). Update the app before importing.`);
    }
    if (!next.periods.length && !next.accounts.length) {
      throw new Error('No accounts or periods were found in that file.');
    }

    // Categories are part of the app, so fall back rather than importing none
    if (!next.categories.length) next.categories = JSON.parse(JSON.stringify(SEED.categories));

    return next;
  }

  /* ---------------- importing an index price series ---------------- */

  /*
   * Read a market index CSV downloaded from somewhere else -- Yahoo Finance,
   * Stooq, a broker's export. These all have a date column and a closing
   * price column, but disagree on everything else: column names, column
   * order, extra columns, and date format.
   *
   * So rather than demanding one exact format, find the date column and the
   * best available price column by name, and ignore the rest.
   */
  const PRICE_COLUMNS = [
    'adj close', 'adjclose', 'adj_close',   // preferred: includes dividends
    'close', 'close/last', 'closing price', 'price', 'value', 'level',
  ];

  function normaliseDate(raw) {
    const text = String(raw).trim();

    // Already YYYY-MM-DD
    let m = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;

    // US style MM/DD/YYYY, which is what most US exports produce
    m = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;

    // Compact YYYYMMDD
    m = text.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;

    return null;
  }

  function parseBenchmark(text, { id, name }) {
    const rows = parse(text);
    if (rows.length < 2) throw new Error('That file has no data rows.');

    const header = rows[0].map((h) => h.trim().toLowerCase().replace(/^"|"$/g, ''));
    const dateIdx = header.findIndex((h) => h === 'date' || h.includes('date'));
    if (dateIdx === -1) throw new Error('No date column found in that file.');

    let priceIdx = -1;
    for (const wanted of PRICE_COLUMNS) {
      priceIdx = header.findIndex((h) => h === wanted);
      if (priceIdx !== -1) break;
    }
    if (priceIdx === -1) priceIdx = header.findIndex((h) => h.includes('close'));
    if (priceIdx === -1) {
      throw new Error('No price column found. Expected one named Close, Adj Close, Price or Value.');
    }

    const points = [];
    rows.slice(1).forEach((r) => {
      const date = normaliseDate(r[dateIdx] ?? '');
      // Strip currency symbols and thousands separators before parsing
      const level = parseFloat(String(r[priceIdx] ?? '').replace(/[$,\s]/g, ''));
      if (date && Number.isFinite(level) && level > 0) points.push({ date, level });
    });

    if (!points.length) throw new Error('No usable date/price rows were found in that file.');

    points.sort((a, b) => Calc.parseDate(a.date) - Calc.parseDate(b.date));
    return { id, name, points };
  }

  /* ---------------- file handling ---------------- */

  function filename() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `networth-backup-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.csv`;
  }

  /*
   * Trigger a download. On iOS this opens the share sheet, so the file can be
   * saved to Files or iCloud Drive -- which is the point.
   *
   * The BOM prefix makes Excel open the file as UTF-8 instead of mangling any
   * non-ASCII characters in notes.
   */
  function download() {
    const blob = new Blob(['﻿' + build()], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename();
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    // Release the blob on the next tick; revoking immediately can cancel the download
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    Store.markExported();
  }

  return { build, parse, toState, download, filename, escapeField,
           parseBenchmark, normaliseDate };
})();
