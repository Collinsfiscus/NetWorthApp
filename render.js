/*
 * Everything that draws to the screen.
 *
 * No formulas live in this file -- it asks Calc for numbers and turns them
 * into HTML and SVG. If you find yourself writing arithmetic here, it probably
 * belongs in calc.js instead.
 *
 * The charts are hand-written SVG rather than a charting library. That keeps
 * the app dependency-free (nothing to install, nothing to break later) and the
 * shapes involved are simple: a line, a donut, a bar.
 */

/* ===================== formatting ===================== */

const DASH = '—'; // em dash, used wherever a value is undefined

// 123456 cents -> "$1,235". Cents are dropped; this app deals in whole dollars.
function money(cents) {
  if (cents === null || cents === undefined) return DASH;
  const dollars = Math.round(cents / 100);
  const sign = dollars < 0 ? '-' : '';
  return sign + '$' + Math.abs(dollars).toLocaleString('en-US');
}

/*
 * Money that needs its cents: an hourly rate.
 *
 * Balances are rounded to whole dollars because nobody reads the cents on a
 * $70,000 total, but $24.50 an hour rounded to $25 is simply the wrong rate.
 * Whole amounts still print clean, as "$25/hr" not "$25.00/hr".
 */
function moneyExact(cents) {
  if (cents === null || cents === undefined) return DASH;
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100).toLocaleString('en-US');
  const rem = abs % 100;
  return sign + '$' + whole + (rem ? '.' + String(rem).padStart(2, '0') : '');
}

// Shorter form for chart axes, where space is tight: "$40k"
function moneyAxis(cents) {
  const d = Math.round(cents / 100);
  if (Math.abs(d) >= 1000) return '$' + Math.round(d / 1000) + 'k';
  return '$' + d;
}

// 0.263 -> "26.3%"
function pct(fraction, digits = 1) {
  if (fraction === null || fraction === undefined) return DASH;
  return (fraction * 100).toFixed(digits) + '%';
}

// A signed figure, for changes: "+$8,163"
function signedMoney(cents) {
  if (cents === null || cents === undefined) return DASH;
  return (cents > 0 ? '+' : '') + money(cents);
}

function signedPct(fraction) {
  if (fraction === null || fraction === undefined) return DASH;
  return (fraction > 0 ? '+' : '') + pct(fraction);
}

// Class name so positive and negative changes read differently at a glance
function toneOf(n) {
  if (n === null || n === undefined || n === 0) return '';
  return n > 0 ? 'pos' : 'neg';
}

/*
 * "Jan 2027 (Q1)" is too wide for a chart axis; "Q1 '27" is not.
 *
 * Read straight from the label the user typed, rather than from the stored
 * granularity. Whatever they called the period is the most reliable statement
 * of what it is, and it means nothing has to be kept in sync.
 */
function shortLabel(period) {
  const quarter = period.label.match(/\bQ([1-4])\b/i);
  if (quarter) return `Q${quarter[1]} '${period.date.slice(2, 4)}`;

  const trimmed = period.label.trim();
  if (/^\d{4}$/.test(trimmed)) return trimmed;
  return trimmed.length > 9 ? trimmed.slice(0, 8) + '\u2026' : trimmed;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

// Each category gets a stable colour, defined once in CSS
const CATEGORY_COLOR = {
  cash: 'var(--cash)',
  retirement: 'var(--retirement)',
  investments: 'var(--investments)',
  other_assets: 'var(--other)',
  debt: 'var(--debt)',
};

/* ===================== header ===================== */

function renderHeader() {
  const p = Calc.latestPeriod();
  document.getElementById('headline-value').textContent = money(Calc.netWorth(p.id));
  document.getElementById('headline-sub').textContent = `Net worth as of ${p.label}`;

  // How long since the most recent entry? Nudges you to update, without nagging.
  const el = document.getElementById('staleness');
  const months = monthsBetween(Calc.parseDate(p.date), new Date());
  if (months <= 0) {
    el.className = 'staleness fresh';
    el.textContent = `Latest entry: ${p.label}`;
  } else if (months < 4) {
    el.className = 'staleness fresh';
    el.textContent = `Updated ${months} month${months === 1 ? '' : 's'} ago`;
  } else {
    el.className = 'staleness stale';
    el.textContent = `Last updated ${months} months ago — time for a new entry`;
  }
}

function monthsBetween(from, to) {
  return (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth());
}

/* ===================== KPI tiles ===================== */

function renderTiles() {
  const pid = Calc.latestPeriod().id;
  const comp = Calc.currentCompensation();

  const assets = Calc.totalAssets(pid);
  const liquid = Calc.liquidAssets(pid);
  const change = Calc.periodChange(pid);

  const tiles = [
    { label: 'Total assets',      value: money(assets) },
    { label: 'Total liabilities', value: money(Calc.totalLiabilities(pid)) },
    {
      label: 'Period change',
      value: signedMoney(change),
      tone: toneOf(change),
      meta: signedPct(Calc.periodChangePct(pid)),
    },
    {
      label: 'Liquid assets',
      value: money(liquid),
      meta: assets ? `${pct(liquid / assets, 0)} of assets` : DASH,
    },
    { label: 'Debt-to-asset',     value: pct(Calc.debtToAssetRatio(pid)) },
    {
      label: 'Net worth to income',
      value: Calc.netWorthToIncomeRatio(pid) === null
        ? DASH : Calc.netWorthToIncomeRatio(pid).toFixed(1) + 'x',
    },
    {
      label: 'Base annual comp',
      value: money(Calc.baseAnnualComp(comp)),
      meta: 'salary + employer 401(k)',
    },
    {
      label: 'Employer 401(k)',
      value: money(Calc.totalEmployerRetirement(comp)),
      meta: comp
        ? `${pct(comp.employerAutoPct, 0)} auto + ${pct(comp.employerMatchCapPct, 0)} match`
        : DASH,
    },
  ];

  document.getElementById('tiles').innerHTML = tiles.map((t) => `
    <div class="tile">
      <div class="label">${escapeHtml(t.label)}</div>
      <div class="value ${t.tone || ''}">${t.value}</div>
      ${t.meta ? `<div class="meta">${t.meta}</div>` : ''}
    </div>`).join('');
}

/* ===================== actionable alerts ===================== */

function renderAlerts() {
  const comp = Calc.currentCompensation();
  if (!comp) return;

  const missed = Calc.unclaimedMatch(comp);
  const el = document.getElementById('alerts');

  if (missed > 0) {
    // The one number in this app you can act on today.
    el.innerHTML = `<div class="alert">
      <strong>You are leaving ${money(missed)} a year on the table.</strong>
      You contribute ${pct(comp.employeeContribPct, 0)}; the employer matches up to
      ${pct(comp.employerMatchCapPct, 0)}. Raising your contribution captures the rest.
    </div>`;
  } else {
    el.innerHTML = `<div class="alert good">
      <strong>Full employer match captured.</strong>
      Contributing ${pct(comp.employeeContribPct, 0)} against a
      ${pct(comp.employerMatchCapPct, 0)} match cap, plus
      ${pct(comp.employerAutoPct, 0)} automatic — nothing left unclaimed.
    </div>`;
  }
}

/* ===================== SVG helpers ===================== */

const svgEl = (w, h) =>
  `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet" role="img">`;

// Convert an angle on a circle into x/y. 0 degrees points straight up.
function polar(cx, cy, r, angleDeg) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
}

/* ===================== trajectory chart ===================== */

function renderTrajectory() {
  const W = 360, H = 190;
  const padL = 38, padR = 10, padT = 12, padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const pts = PERIODS.map((p) => ({
    period: p,
    t: Calc.parseDate(p.date).getTime(),
    v: Calc.netWorth(p.id),
  }));

  // x is positioned by real date, so a five-year gap looks like a five-year gap
  const tMin = pts[0].t;
  const tMax = pts[pts.length - 1].t;
  const tSpan = tMax - tMin || 1;

  // y always includes zero, so the growth isn't visually exaggerated
  const vMax = Math.max(...pts.map((p) => p.v), 0);
  const vMin = Math.min(...pts.map((p) => p.v), 0);
  const top = vMax * 1.12 || 1;

  const x = (t) => padL + ((t - tMin) / tSpan) * plotW;
  const y = (v) => padT + plotH - ((v - vMin) / (top - vMin)) * plotH;

  // Four horizontal gridlines, at round-ish values
  const ticks = 4;
  let grid = '';
  for (let i = 0; i <= ticks; i++) {
    const v = vMin + ((top - vMin) * i) / ticks;
    const gy = y(v);
    grid += `<line class="grid-line" x1="${padL}" y1="${gy}" x2="${W - padR}" y2="${gy}"/>`;
    grid += `<text class="axis-label" x="${padL - 6}" y="${gy + 3}" text-anchor="end">${moneyAxis(v)}</text>`;
  }

  const linePath = pts.map((p, i) =>
    `${i === 0 ? 'M' : 'L'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');

  // Same path, closed along the baseline, to give the line some weight
  const areaPath = `${linePath} L${x(pts[pts.length - 1].t).toFixed(1)},${y(vMin)} L${x(pts[0].t).toFixed(1)},${y(vMin)} Z`;

  const dots = pts.map((p) =>
    `<circle class="series-dot" cx="${x(p.t).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="3.5"/>`).join('');

  /*
   * Labelling the x-axis needs care, because the periods are not evenly
   * spaced in time. "2026" (Dec 31) and "Jan 2027 (Q1)" sit one day apart,
   * so their labels land on top of each other and turn to mush.
   *
   * So: walk left to right and keep a label only if it clears the last one
   * kept. The most recent period always gets a label -- it is the one you
   * care about -- so if it collides with its neighbour, the neighbour yields.
   */
  const MIN_GAP = 46;
  const keep = [];
  pts.forEach((p, i) => {
    const px = x(p.t);
    const isLast = i === pts.length - 1;
    if (isLast) {
      // Drop anything the final label would sit on top of
      while (keep.length && px - keep[keep.length - 1].px < MIN_GAP) keep.pop();
      keep.push({ p, px });
    } else if (!keep.length || px - keep[keep.length - 1].px >= MIN_GAP) {
      keep.push({ p, px });
    }
  });

  const labels = keep.map(({ p, px }) => {
    const anchor = px < padL + 16 ? 'start' : px > W - padR - 16 ? 'end' : 'middle';
    return `<text class="axis-label" x="${px.toFixed(1)}" y="${H - 8}" text-anchor="${anchor}">${escapeHtml(shortLabel(p.period))}</text>`;
  }).join('');

  document.getElementById('chart-trajectory').innerHTML =
    svgEl(W, H) + grid +
    `<path class="series-area" d="${areaPath}"/>` +
    `<path class="series-line" d="${linePath}"/>` +
    dots + labels + '</svg>';
}

function renderAnnotations() {
  const items = PERIODS
    .filter((p) => PERIOD_NOTES[p.id])
    .map((p) => `<li><strong>${escapeHtml(p.label)}</strong> — ${escapeHtml(PERIOD_NOTES[p.id])}</li>`);
  document.getElementById('annotations').innerHTML = items.join('');
}

/* ===================== allocation donut ===================== */

function renderAllocation() {
  const pid = Calc.latestPeriod().id;
  const assetCats = Calc.categoryBreakdown(pid)
    .filter((c) => c.kind === 'asset' && c.total > 0);

  const total = assetCats.reduce((s, c) => s + c.total, 0);
  const W = 360, H = 190;
  const cx = W / 2, cy = H / 2, rOuter = 72, rInner = 46;

  let angle = 0;
  const arcs = assetCats.map((c) => {
    const sweep = (c.total / total) * 360;
    const [x1, y1] = polar(cx, cy, rOuter, angle);
    const [x2, y2] = polar(cx, cy, rOuter, angle + sweep);
    const [x3, y3] = polar(cx, cy, rInner, angle + sweep);
    const [x4, y4] = polar(cx, cy, rInner, angle);
    const large = sweep > 180 ? 1 : 0;
    angle += sweep;

    // A single category holding everything can't be drawn as an arc
    if (sweep >= 359.99) {
      return `<circle cx="${cx}" cy="${cy}" r="${(rOuter + rInner) / 2}"
                fill="none" stroke="${CATEGORY_COLOR[c.id]}" stroke-width="${rOuter - rInner}"/>`;
    }
    return `<path fill="${CATEGORY_COLOR[c.id]}" d="
      M${x1.toFixed(2)},${y1.toFixed(2)}
      A${rOuter},${rOuter} 0 ${large} 1 ${x2.toFixed(2)},${y2.toFixed(2)}
      L${x3.toFixed(2)},${y3.toFixed(2)}
      A${rInner},${rInner} 0 ${large} 0 ${x4.toFixed(2)},${y4.toFixed(2)} Z"/>`;
  }).join('');

  // Total assets sits in the hole in the middle
  const center =
    `<text x="${cx}" y="${cy - 2}" text-anchor="middle" fill="var(--text)"
       font-size="17" font-weight="640">${money(total)}</text>
     <text x="${cx}" y="${cy + 14}" text-anchor="middle" fill="var(--text-faint)"
       font-size="10">total assets</text>`;

  const legend = assetCats.map((c) =>
    `<span><i class="swatch" style="background:${CATEGORY_COLOR[c.id]}"></i>${escapeHtml(c.label)} ${pct(c.pctOfAssets, 0)}</span>`).join('');

  document.getElementById('chart-allocation').innerHTML =
    svgEl(W, H) + arcs + center + '</svg>' +
    `<div class="legend">${legend}</div>`;

  renderBreakdownTable(pid);
}

function renderBreakdownTable(pid) {
  const rows = Calc.categoryBreakdown(pid);
  const assets = Calc.totalAssets(pid);

  const body = rows.map((c) => `
    <tr>
      <td><i class="cat-dot" style="background:${CATEGORY_COLOR[c.id]}"></i>${escapeHtml(c.label)}</td>
      <td class="num">${money(c.total)}</td>
      <td class="num">${pct(c.pctOfAssets)}</td>
    </tr>`).join('');

  document.getElementById('breakdown').innerHTML = `
    <thead><tr><th>Category</th><th class="num">Balance</th><th class="num">% of assets</th></tr></thead>
    <tbody>
      ${body}
      <tr class="total"><td>Total assets</td><td class="num">${money(assets)}</td><td class="num">100.0%</td></tr>
      <tr class="total"><td>Net worth</td><td class="num">${money(Calc.netWorth(pid))}</td><td class="num">${DASH}</td></tr>
    </tbody>`;
}

/* ===================== liquidity bar ===================== */

function renderLiquidity() {
  const pid = Calc.latestPeriod().id;
  const assets = Calc.totalAssets(pid);
  const liquid = Calc.liquidAssets(pid);
  const illiquid = assets - liquid;

  const W = 360, H = 76;
  const padX = 8, barY = 14, barH = 30;
  const barW = W - padX * 2;
  const liquidW = assets ? (liquid / assets) * barW : 0;

  const svg =
    svgEl(W, H) +
    `<rect x="${padX}" y="${barY}" width="${liquidW.toFixed(1)}" height="${barH}" rx="5" fill="var(--accent)"/>` +
    `<rect x="${(padX + liquidW).toFixed(1)}" y="${barY}" width="${(barW - liquidW).toFixed(1)}" height="${barH}" rx="5" fill="var(--border)"/>` +
    `<text class="axis-label" x="${padX}" y="${barY + barH + 15}">Liquid ${money(liquid)}</text>` +
    `<text class="axis-label" x="${W - padX}" y="${barY + barH + 15}" text-anchor="end">Illiquid ${money(illiquid)}</text>` +
    '</svg>';

  document.getElementById('chart-liquidity').innerHTML = svg;

  // Spell out why this matters, using the actual numbers rather than generics
  const share = assets ? pct(illiquid / assets, 0) : DASH;
  document.getElementById('liquidity-note').textContent =
    `${share} of your assets can't be spent without selling something or taking an ` +
    `early-withdrawal penalty — vehicles and retirement accounts. ` +
    `${money(liquid)} is actually reachable.`;
}


/* ===================== milestones ===================== */

function renderMilestones() {
  const el = document.getElementById('milestones');
  if (!el) return;

  const reached = Calc.milestonesReached();
  const next = Calc.nextMilestone();

  if (!reached.length && !next) {
    el.innerHTML = '<div class="empty"><p>Record a period and milestones start appearing here.</p></div>';
    return;
  }

  /*
   * How far today is from the next threshold. A distance, not a date: a few
   * periods cannot support a forecast, and a confident wrong date is worse
   * than no date.
   */
  const nextBlock = next ? `
    <div class="milestone-next">
      <div class="milestone-next-head">
        <span>Next: ${money(next.amount)}</span>
        <strong>${money(next.remaining)} to go</strong>
      </div>
      <div class="bar"><div class="bar-fill" style="width:${(next.progress * 100).toFixed(1)}%"></div></div>
    </div>` : `
    <p class="note">Every milestone on the list has been passed.</p>`;

  // Newest first: the most recent crossing is the interesting one
  const list = reached.length ? `
    <div class="form-group" style="margin-top:14px">
      ${reached.slice().reverse().map((m) => {
        const age = Calc.ageAt(m.period);
        return `
          <div class="list-row">
            <div>
              <div><strong>${money(m.amount)}</strong></div>
              <div class="muted small">first reached ${escapeHtml(m.period.label)}${age === null ? '' : ` \u00b7 age ${age}`}</div>
            </div>
          </div>`;
      }).join('')}
    </div>` : '';

  const ageHint = (reached.length && Calc.ageAt(reached[0].period) === null)
    ? `<p class="note" style="margin-top:10px">Add your birth year in Settings to see how old you were at each one.</p>`
    : '';

  el.innerHTML = nextBlock + list + ageHint;
}

/* ===================== what you kept ===================== */

function renderKept() {
  const el = document.getElementById('kept');
  if (!el) return;

  const years = Calc.keptByYear();
  const lifetime = Calc.keptLifetime();

  if (!years.length) {
    /*
     * Say which of the three reasons it is. "Not enough data" is useless when
     * the real answer might be "wait eight days".
     */
    const income = Calc.incomeByYear();
    let why;

    if (!income.length) {
      why = `<p>Add a pay record on this tab and this fills in, a row per year.</p>`;
    } else if (income.every((r) => r.inProgress)) {
      why = `<p>The only year with pay recorded is ${income[0].year}, and it has not finished yet.
             A part year cannot be compared against a full year's growth, so this fills in once
             ${income[0].year} is over.</p>`;
    } else {
      why = `<p>This needs balances recorded near both ends of a year, within about six weeks of
             31 December. Your pay records cover years that have no year-end balances to measure
             between.</p>`;
    }

    el.innerHTML = `<div class="empty">
      <p><strong>Nothing to compare yet.</strong></p>
      ${why}
    </div>`;
    return;
  }

  const row = (label, income, change, keptPct, sub) => `
    <div class="year-row">
      <div class="year-head">
        <strong>${label}</strong>
        <strong class="${keptPct === null ? '' : toneOf(keptPct)}">${keptPct === null ? DASH : pct(keptPct, 0)}</strong>
      </div>
      <div class="year-parts">
        <span>Earned ${money(income)}</span>
        <span>Net worth ${signedMoney(change)}</span>
        ${sub ? `<span>${escapeHtml(sub)}</span>` : ''}
      </div>
    </div>`;

  el.innerHTML = `
    <div class="form-group">
      ${lifetime ? row(
        `${lifetime.firstYear}\u2013${lifetime.lastYear}`,
        lifetime.income, lifetime.change, lifetime.keptPct, 'all recorded years') : ''}
      ${years.slice().reverse().map((y) => row(String(y.year), y.income, y.change, y.keptPct)).join('')}
    </div>
    <p class="note" style="margin-top:10px">
      This is the change in net worth divided by everything earned that year \u2014 not a budgeting
      savings rate. It is after tax and after everything spent, and it moves with your
      investments, so a bad market year can push it down even if you saved well.
    </p>`;
}

/* ===================== balance sheet ===================== */

function renderLedger() {
  const head = `<thead><tr>
      <th class="sticky">Account</th>
      ${PERIODS.map((p) => `<th>${escapeHtml(shortLabel(p))}</th>`).join('')}
    </tr></thead>`;

  let body = '';

  CATEGORIES.forEach((cat) => {
    /*
     * Archived accounts stay in the ledger when they hold history -- a car you
     * sold was really part of your net worth back then, and hiding it would
     * make past columns stop adding up. One archived before any balance was
     * recorded is just clutter, so it goes.
     */
    const accounts = Calc.accountsIn(cat.id)
      .filter((a) => !a.archived || Calc.everRecorded(a.id));
    if (!accounts.length) return;

    body += `<tr class="cat-head"><td class="sticky">${escapeHtml(cat.label)}</td>
             <td colspan="${PERIODS.length}"></td></tr>`;

    accounts.forEach((a) => {
      const cells = PERIODS.map((p) => {
        // Blank where nothing was recorded; "$0" only where a zero was entered
        if (!Calc.hasBalance(p.id, a.id)) return `<td class="num blank">${DASH}</td>`;
        return `<td class="num">${money(Calc.balanceOf(p.id, a.id))}</td>`;
      }).join('');
      const mark = a.archived ? ' <span class="pill">archived</span>' : '';
      body += `<tr><td class="sticky">${escapeHtml(a.name)}${mark}</td>${cells}</tr>`;
    });

    body += `<tr class="subtotal"><td class="sticky">${escapeHtml(cat.label)} total</td>
             ${PERIODS.map((p) => `<td class="num">${money(Calc.categoryTotal(p.id, cat.id))}</td>`).join('')}</tr>`;
  });

  const summaryRow = (label, fn, cls = '') =>
    `<tr class="${cls}"><td class="sticky">${label}</td>
     ${PERIODS.map((p) => `<td class="num">${fn(p.id)}</td>`).join('')}</tr>`;

  body += summaryRow('Total assets',      (id) => money(Calc.totalAssets(id)), 'subtotal');
  body += summaryRow('Total liabilities', (id) => money(Calc.totalLiabilities(id)), 'subtotal');
  body += summaryRow('Net worth',         (id) => money(Calc.netWorth(id)), 'headline');
  body += summaryRow('Change ($)',        (id) => signedMoney(Calc.periodChange(id)));
  body += summaryRow('Change (%)',        (id) => signedPct(Calc.periodChangePct(id)));
  body += summaryRow('Debt-to-asset',     (id) => pct(Calc.debtToAssetRatio(id)));

  document.getElementById('ledger').innerHTML = head + `<tbody>${body}</tbody>`;
}

/* ===================== compensation ===================== */

function renderComp() {
  const comp = Calc.currentCompensation();
  const el = document.getElementById('comp');
  const history = Calc.compensationHistory();

  if (!comp) {
    /*
     * No record in force. That is different from having none at all -- a
     * finished internship with nothing after it is a real state, and saying
     * "no pay recorded" there would be wrong.
     */
    el.innerHTML = history.length ? `<div class="empty">
        <p><strong>No current position.</strong></p>
        <p>Every record you have has an end date. Add one for your current job, or reopen the
        latest below if it hasn't actually ended.</p>
        <button class="btn primary" id="comp-cta">Add a pay record</button>
      </div>` : `<div class="empty">
        <p><strong>No pay recorded yet.</strong></p>
        <p>Adding your salary and 401(k) terms unlocks the income ratio and the
        unclaimed-match check.</p>
        <button class="btn primary" id="comp-cta">Add a pay record</button>
      </div>`;
    document.getElementById('comp-cta').onclick = () => UI.openCompensation();
    renderCompHistory();
    return;
  }

  const row = (k, v, cls = '') =>
    `<div class="comp-row ${cls}"><span class="k">${k}</span><span class="v">${v}</span></div>`;

  const since = Calc.parseDate(comp.effectiveDate)
    .toLocaleDateString('en-US', { month: 'short', year: 'numeric' });

  const annual = Calc.annualSalary(comp);
  const hourly = comp.payType === 'hourly';

  // An hourly record shows the rate it was entered as, then the yearly figure
  // the percentages below are actually worked out from.
  const payRows = hourly
    ? row('Hourly rate', `${moneyExact(comp.hourlyRate)} \u00d7 ${comp.hoursPerWeek} hrs/wk`) +
      row('Annualised', money(annual), 'sum')
    : row('Base salary', money(annual));

  const retirementRows = Calc.totalEmployerRetirement(comp) > 0 || comp.employeeContribPct > 0
    ? row('Your 401(k) contribution', `${money(Calc.employeeContribution(comp))} (${pct(comp.employeeContribPct, 0)})`) +
      row(`Employer automatic (${pct(comp.employerAutoPct, 0)})`, money(Calc.employerAuto(comp)), 'indent') +
      row(`Employer match (up to ${pct(comp.employerMatchCapPct, 0)})`, money(Calc.employerMatch(comp)), 'indent') +
      row('Total employer retirement', money(Calc.totalEmployerRetirement(comp)))
    : '';

  el.innerHTML = `
    <div class="comp-head">
      <div>
        <div class="title">${escapeHtml(comp.jobTitle || comp.company)}</div>
        <div class="meta">${escapeHtml(comp.company)} \u00b7 ${escapeHtml(comp.employmentType)} \u00b7 since ${since}</div>
      </div>
      <button class="btn tiny" data-editcomp="${comp.id}">Edit</button>
    </div>
    ${payRows}
    ${retirementRows}
    ${row('Base annual compensation', money(Calc.baseAnnualComp(comp)), 'sum')}
    ${row('Bonuses, trailing 12 months', money(Calc.bonusesInLast12Months()))}
    ${row('Trailing 12-month income', money(Calc.trailing12MonthIncome()), 'sum')}
  `;

  el.querySelector('[data-editcomp]').onclick = (e) =>
    UI.openCompensation(e.currentTarget.dataset.editcomp);

  renderCompHistory();
}

/*
 * Every record, newest first and tappable.
 *
 * Shown from the first record rather than the second, because this is the
 * only route to an internship or an old job -- the summary above only ever
 * shows what is in force today, and may show nothing at all.
 */
function renderCompHistory() {
  const el = document.getElementById('comp-history');
  if (!el) return;

  const records = Calc.compensationHistory();
  if (!records.length) { el.innerHTML = ''; return; }

  const fmt = (iso) => Calc.parseDate(iso)
    .toLocaleDateString('en-US', { month: 'short', year: 'numeric' });

  el.innerHTML = `
    <h2 style="margin-top:22px">All positions</h2>
    <p class="note">Tap any one to edit it. Past roles stay here with their own figures.</p>
    <div class="form-group" style="margin-top:12px">
      ${records.map((c) => {
        const current = Calc.isCurrentOn(c);
        const span = `${fmt(c.effectiveDate)} \u2192 ${c.endDate ? fmt(c.endDate) : 'now'}`;
        const pay = c.payType === 'hourly'
          ? `${moneyExact(c.hourlyRate)}/hr`
          : money(Calc.annualSalary(c));
        return `
          <button class="list-row tappable" data-editcomp="${c.id}">
            <div>
              <div>${escapeHtml(c.jobTitle || c.company)}
                ${current ? '<span class="pill current">current</span>' : ''}</div>
              <div class="muted small">${escapeHtml(c.company)} \u00b7 ${escapeHtml(c.employmentType)} \u00b7 ${pay}</div>
              <div class="muted small">${escapeHtml(span)}</div>
            </div>
            <span class="chevron">\u203a</span>
          </button>`;
      }).join('')}
    </div>`;

  el.querySelectorAll('[data-editcomp]').forEach((b) => {
    b.onclick = () => UI.openCompensation(b.dataset.editcomp);
  });
}


/* ===================== income by calendar year ===================== */

function renderIncomeYears() {
  const growthEl = document.getElementById('pay-growth');
  const chartEl = document.getElementById('chart-income');
  const listEl = document.getElementById('income-years');
  if (!listEl) return;

  const rows = Calc.incomeByYear();

  if (!rows.length) {
    growthEl.innerHTML = '';
    chartEl.innerHTML = '';
    listEl.innerHTML = `<div class="empty">
      <p>Add a pay record and this fills in, a row per year.</p>
    </div>`;
    return;
  }

  /* ---- what the job pays now, against what it paid at the start ---- */

  const growth = Calc.payGrowth();
  growthEl.innerHTML = growth ? `
    <div class="tiles">
      <div class="tile">
        <div class="label">Pay growth</div>
        <div class="value ${toneOf(growth.changePct)}">${signedPct(growth.changePct)}</div>
        <div class="meta">${money(growth.from)} \u2192 ${money(growth.to)}</div>
      </div>
      <div class="tile">
        <div class="label">Per year</div>
        <div class="value">${growth.annualizedPct === null ? DASH : signedPct(growth.annualizedPct)}</div>
        <div class="meta">${growth.annualizedPct === null
          ? 'Needs a year between records'
          : `compounded over ${growth.years.toFixed(1)} years`}</div>
      </div>
    </div>` : '';

  /* ---- bars ---- */

  const W = 320;
  const H = 150;
  const PAD_L = 6;
  const PAD_B = 22;
  const top = Math.max(...rows.map((r) => r.total));
  const slot = (W - PAD_L * 2) / rows.length;
  const barW = Math.min(34, slot * 0.6);

  let bars = '';
  rows.forEach((r, i) => {
    const h = top ? ((H - PAD_B) * r.total) / top : 0;
    const x = PAD_L + slot * i + (slot - barW) / 2;
    const y = H - PAD_B - h;

    /*
     * The year in progress is drawn hollow. It is genuinely smaller than a
     * finished year, and a solid bar would read as a pay cut.
     */
    const fill = r.inProgress
      ? `fill="none" stroke="var(--accent)" stroke-width="1.5" stroke-dasharray="3 2"`
      : `fill="var(--accent)"`;

    bars += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}"
              height="${Math.max(h, 1).toFixed(1)}" rx="3" ${fill}></rect>`;
    bars += `<text x="${(x + barW / 2).toFixed(1)}" y="${H - 7}" text-anchor="middle"
              font-size="10" fill="var(--text-faint)">${r.year}</text>`;
  });

  chartEl.innerHTML = `${svgEl(W, H)}
    <text x="${PAD_L}" y="11" font-size="10" fill="var(--text-faint)">${moneyAxis(top)}</text>
    ${bars}
    </svg>`;

  /* ---- the numbers behind the bars ---- */

  const anyEmployer = rows.some((r) => r.employer > 0);
  const anyBonus = rows.some((r) => r.bonuses > 0);

  listEl.innerHTML = `
    <div class="form-group" style="margin-top:4px">
      ${rows.slice().reverse().map((r) => `
        <div class="year-row">
          <div class="year-head">
            <strong>${r.year}${r.inProgress ? ' <span class="pill">so far</span>' : ''}</strong>
            <strong>${money(r.total)}</strong>
          </div>
          <div class="year-parts">
            <span>Pay ${money(r.basePay)}</span>
            ${anyBonus ? `<span>Bonuses ${money(r.bonuses)}</span>` : ''}
            ${anyEmployer ? `<span>Employer 401(k) ${money(r.employer)}</span>` : ''}
          </div>
        </div>`).join('')}
    </div>
    <p class="note" style="margin-top:10px">
      Pay is an estimate: it spreads each position's rate evenly across the days you held it.
      Bonuses are exact, counted in the year they were received.
    </p>`;
}

/* ===================== bonuses ===================== */

function renderBonuses() {
  const events = Calc.allIncomeEvents();
  const el = document.getElementById('bonuses');

  if (!events.length) {
    el.innerHTML = `<div class="empty"><p>No bonuses or variable pay recorded yet.</p></div>`;
    return;
  }

  const now = new Date();

  // Each row is a button, so correcting a wrong date or amount is one tap.
  el.innerHTML = `<div class="form-group">${events.map((e) => {
    const d = Calc.parseDate(e.date);
    const future = d > now;
    const when = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const type = e.type.replace(/_/g, ' ');
    return `
      <button class="list-row tappable" data-editinc="${e.id}">
        <div>
          <div>${money(e.amount)} <span class="muted">\u00b7 ${escapeHtml(type)}</span></div>
          <div class="muted small">${escapeHtml(when)}${future ? ' \u00b7 future-dated, not counted yet' : ''}${e.notes ? ' \u00b7 ' + escapeHtml(e.notes) : ''}</div>
        </div>
        <span class="chevron">\u203a</span>
      </button>`;
  }).join('')}
    <div class="list-row total-row">
      <span>Total recorded</span>
      <strong>${money(events.reduce((s2, e) => s2 + e.amount, 0))}</strong>
    </div>
  </div>`;

  el.querySelectorAll('[data-editinc]').forEach((b) => {
    b.onclick = () => UI.openIncomeEvent(b.dataset.editinc);
  });
}

/* ===================== backup nudge ===================== */

/*
 * The one piece of nagging this app does, and it earns it: browser storage
 * disappears with the app. Silent until the backup is genuinely stale.
 */
function renderBackupNudge() {
  const el = document.getElementById('backup-nudge');
  const days = Store.daysSinceExport();

  if (days !== null && days < 90) { el.innerHTML = ''; return; }

  const message = days === null
    ? 'No backup yet. Your data lives only on this device.'
    : `Last backup was ${days} days ago.`;

  el.innerHTML = `<div class="alert warn">
    <strong>${escapeHtml(message)}</strong>
    Export a CSV and keep it somewhere that syncs — deleting this app deletes its data.
    <button class="btn tiny inline" id="nudge-export">Back up now</button>
  </div>`;

  document.getElementById('nudge-export').onclick = () => UI.openBackup();
}

/* ===================== period picker ===================== */

// Lets you jump back and correct any period you've already recorded.
function renderPeriodChips() {
  const el = document.getElementById('period-chips');
  el.innerHTML = [...PERIODS].reverse().map((p) =>
    `<button class="chip" data-period="${p.id}">${escapeHtml(p.label)}</button>`).join('');

  el.querySelectorAll('[data-period]').forEach((b) => {
    b.onclick = () => UI.openBalanceEntry(b.dataset.period);
  });
}

/* ===================== draw everything ===================== */

function renderAll() {
  // Nothing recorded yet -- show a way in rather than a page of em dashes
  if (!PERIODS.length) {
    document.getElementById('headline-value').textContent = DASH;
    document.getElementById('headline-sub').textContent = 'No periods recorded yet';
    document.getElementById('staleness').textContent = '';
    document.getElementById('tiles').innerHTML =
      '<div class="tile"><div class="label">Getting started</div><div class="meta">Add your first entry to see everything else.</div></div>';
    ['alerts', 'annotations', 'breakdown', 'ledger', 'bonuses'].forEach((id) => {
      document.getElementById(id).innerHTML = '';
    });
    ['chart-trajectory', 'chart-allocation', 'chart-liquidity'].forEach((id) => {
      document.getElementById(id).innerHTML = '';
    });
    renderPeriodChips();
    renderBackupNudge();
    renderComp();
    renderIncomeYears();
    renderKept();
    renderMilestones();
    return;
  }

  renderHeader();
  renderTiles();
  renderAlerts();
  renderBackupNudge();
  renderPeriodChips();
  renderTrajectory();
  renderAnnotations();
  renderAllocation();
  renderLiquidity();
  renderMilestones();
  renderLedger();
  renderComp();
  renderIncomeYears();
  renderKept();
  renderBonuses();
}
