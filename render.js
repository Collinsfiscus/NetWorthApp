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

/* ===================== growth breakdown ===================== */

/*
 * Splits each period's change into money added and everything else.
 *
 * Bars go up and down from a zero line, because both halves can be negative:
 * a quarter where the market fell, or where you drew money out.
 */
function renderGrowth() {
  const periods = Calc.growthPeriods();
  const el = document.getElementById('chart-growth');
  const tiles = document.getElementById('growth-tiles');
  const note = document.getElementById('growth-note');

  // Nothing tracked yet. Explain the trade rather than showing an empty box.
  if (!periods.length) {
    tiles.innerHTML = '';
    el.innerHTML = `<div class="empty">
      <p><strong>This page is empty because one number is missing.</strong></p>
      <p>Say your net worth rose $6,000 last quarter. Did you save $6,000, or did you
      save $1,000 and investments earned the other $5,000? Those are very different
      quarters, and balances alone can't tell them apart.</p>
      <p>So when you record a period there's an optional box: roughly how much money
      you paid in. Fill it and this page fills in. Leave it and nothing else is affected.</p>
      <button class="btn primary" id="growth-cta">Record a period</button>
    </div>`;
    note.textContent = '';
    document.getElementById('growth-cta').onclick = () => UI.openBalanceEntry();
    return;
  }

  const added = Calc.cumulativeContributions();
  const market = Calc.cumulativeMarketAndOther();
  const share = Calc.marketShareOfGrowth();

  tiles.innerHTML = `
    <div class="tile">
      <div class="label">You contributed</div>
      <div class="value">${money(added)}</div>
      <div class="meta">across ${periods.length} period${periods.length === 1 ? '' : 's'}</div>
    </div>
    <div class="tile">
      <div class="label">Market &amp; other</div>
      <div class="value ${toneOf(market)}">${signedMoney(market)}</div>
      <div class="meta">${share === null ? DASH : pct(share, 0) + ' of total growth'}</div>
    </div>`;

  note.textContent = share === null
    ? ''
    : `Of the ${money(added + market)} your net worth has grown over the periods you've ` +
      `tracked, ${pct(share, 0)} came from markets and revaluation rather than from money you added.`;

  /* ---- grouped bars ---- */

  const W = 360, H = 200;
  const padL = 40, padR = 8, padT = 10, padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const values = periods.flatMap((p) => [Calc.contributionFor(p.id), Calc.marketAndOther(p.id)]);
  const vMax = Math.max(...values, 0);
  const vMin = Math.min(...values, 0);
  const span = (vMax - vMin) || 1;

  const y = (v) => padT + plotH - ((v - vMin) / span) * plotH;
  const zeroY = y(0);

  const slot = plotW / periods.length;
  const barW = Math.min(16, slot * 0.33);
  const gap = 3;

  let bars = '';
  let labels = '';

  periods.forEach((p, i) => {
    const centre = padL + slot * i + slot / 2;
    const contrib = Calc.contributionFor(p.id);
    const mkt = Calc.marketAndOther(p.id);

    const bar = (value, x, fill) => {
      const top = Math.min(y(value), zeroY);
      const h = Math.max(1.5, Math.abs(zeroY - y(value)));
      return `<rect x="${x.toFixed(1)}" y="${top.toFixed(1)}" width="${barW.toFixed(1)}"
                height="${h.toFixed(1)}" rx="2" fill="${fill}"/>`;
    };

    bars += bar(contrib, centre - barW - gap / 2, 'var(--accent)');
    bars += bar(mkt, centre + gap / 2, mkt < 0 ? 'var(--negative)' : 'var(--other)');

    labels += `<text class="axis-label" x="${centre.toFixed(1)}" y="${H - 18}"
                 text-anchor="middle">${escapeHtml(shortLabel(p))}</text>`;
  });

  // Y gridlines, including an emphasised zero line
  let grid = '';
  [vMin, (vMin + vMax) / 2, vMax].forEach((v) => {
    const gy = y(v);
    grid += `<line class="grid-line" x1="${padL}" y1="${gy}" x2="${W - padR}" y2="${gy}"/>`;
    grid += `<text class="axis-label" x="${padL - 6}" y="${gy + 3}" text-anchor="end">${moneyAxis(v)}</text>`;
  });
  grid += `<line class="axis-line" x1="${padL}" y1="${zeroY}" x2="${W - padR}" y2="${zeroY}"/>`;

  el.innerHTML =
    svgEl(W, H) + grid + bars + labels + '</svg>' +
    `<div class="legend">
       <span><i class="swatch" style="background:var(--accent)"></i>You contributed</span>
       <span><i class="swatch" style="background:var(--other)"></i>Market &amp; other</span>
     </div>`;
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

  if (!comp) {
    el.innerHTML = `<div class="empty">
      <p><strong>No pay recorded yet.</strong></p>
      <p>Adding your salary and 401(k) terms unlocks the income ratio and the
      unclaimed-match check.</p>
      <button class="btn primary" id="comp-cta">Add a pay record</button>
    </div>`;
    document.getElementById('comp-cta').onclick = () => UI.openCompensation();
    return;
  }

  const row = (k, v, cls = '') =>
    `<div class="comp-row ${cls}"><span class="k">${k}</span><span class="v">${v}</span></div>`;

  const effective = Calc.parseDate(comp.effectiveDate)
    .toLocaleDateString('en-US', { month: 'short', year: 'numeric' });

  el.innerHTML = `
    <div class="comp-head">
      <div>
        <div class="title">${escapeHtml(comp.jobTitle)}</div>
        <div class="meta">${escapeHtml(comp.company)} \u00b7 ${escapeHtml(comp.employmentType)} \u00b7 since ${effective}</div>
      </div>
      <button class="btn tiny" data-editcomp="${comp.id}">Edit</button>
    </div>
    ${row('Base salary', money(comp.baseSalary))}
    ${row('Your 401(k) contribution', `${money(Calc.employeeContribution(comp))} (${pct(comp.employeeContribPct, 0)})`)}
    ${row(`Employer automatic (${pct(comp.employerAutoPct, 0)})`, money(Calc.employerAuto(comp)), 'indent')}
    ${row(`Employer match (up to ${pct(comp.employerMatchCapPct, 0)})`, money(Calc.employerMatch(comp)), 'indent')}
    ${row('Total employer retirement', money(Calc.totalEmployerRetirement(comp)))}
    ${row('Base annual compensation', money(Calc.baseAnnualComp(comp)), 'sum')}
    ${row('Bonuses, trailing 12 months', money(Calc.bonusesInLast12Months()))}
    ${row('Trailing 12-month income', money(Calc.trailing12MonthIncome()), 'sum')}
  `;

  el.querySelector('[data-editcomp]').onclick = (e) =>
    UI.openCompensation(e.currentTarget.dataset.editcomp);

  renderCompHistory();
}

/*
 * Every pay record, newest first, each one tappable.
 *
 * This list exists because the summary above only ever shows the CURRENT
 * record -- without it there was no way to reach an old one to correct it.
 */
function renderCompHistory() {
  const el = document.getElementById('comp-history');
  if (!el) return;

  const records = [...COMPENSATION]
    .sort((a, b) => Calc.parseDate(b.effectiveDate) - Calc.parseDate(a.effectiveDate));

  if (records.length < 2) { el.innerHTML = ''; return; }

  el.innerHTML = `
    <h2 style="margin-top:22px">Pay history</h2>
    <div class="form-group" style="margin-top:12px">
      ${records.map((c) => `
        <button class="list-row tappable" data-editcomp="${c.id}">
          <div>
            <div>${escapeHtml(c.jobTitle)} <span class="muted">\u00b7 ${escapeHtml(c.company)}</span></div>
            <div class="muted small">${money(c.baseSalary)} from ${escapeHtml(c.effectiveDate)}</div>
          </div>
          <span class="chevron">\u203a</span>
        </button>`).join('')}
    </div>`;

  el.querySelectorAll('[data-editcomp]').forEach((b) => {
    b.onclick = () => UI.openCompensation(b.dataset.editcomp);
  });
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


/* ===================== returns vs benchmark ===================== */

// Which benchmark the Returns tab is comparing against. UI state, not saved data.
let selectedBenchmark = null;

function renderReturns() {
  const picker = document.getElementById('bench-picker');
  const el = document.getElementById('returns');
  if (!el) return;

  const benchmarks = Calc.benchmarkList();

  // Keep the selection valid if a benchmark was removed
  if (selectedBenchmark && !benchmarks.some((b) => b.id === selectedBenchmark)) selectedBenchmark = null;
  if (!selectedBenchmark && benchmarks.length) selectedBenchmark = benchmarks[0].id;

  picker.innerHTML = benchmarks.length > 1
    ? `<div class="chips">${benchmarks.map((b) => `
        <button class="chip ${b.id === selectedBenchmark ? 'active' : ''}" data-bench="${escapeHtml(b.id)}">
          ${escapeHtml(b.name)}
        </button>`).join('')}</div>`
    : '';

  picker.querySelectorAll('[data-bench]').forEach((b) => {
    b.onclick = () => { selectedBenchmark = b.dataset.bench; renderReturns(); };
  });

  /*
   * Only accounts that can actually hold investments. Comparing a checking
   * account to the S&P 500 would be noise -- it is not invested in anything,
   * so "underperforming the market" tells you nothing you would act on.
   */
  const investable = ACCOUNTS.filter(
    (a) => ['retirement', 'investments'].includes(a.category) && Calc.everRecorded(a.id));

  if (!investable.length) {
    el.innerHTML = `<div class="empty">
      <p><strong>No investment accounts with history yet.</strong></p>
      <p>Once a retirement or investment account has balances in two periods, its return shows up here.</p>
    </div>`;
    return;
  }

  const rows = investable.map((a) => Calc.accountComparison(a.id, selectedBenchmark));
  const anyTracked = rows.some((r) => r.tracked > 0);

  // Nothing can be computed until deposits are recorded, so say exactly that
  if (!anyTracked) {
    el.innerHTML = `<div class="empty">
      <p><strong>One number short of a real return.</strong></p>
      <p>Your Roth might have gone from $8,000 to $15,000 \u2014 but if $6,000 of that was money you
      paid in, the actual return is nothing like 88%. Deposits have to be subtracted before a
      comparison to the market means anything.</p>
      <p>So when you record a period, fill in the <strong>Paid in</strong> box next to each
      investment account. One quarter of that and this page starts working.</p>
      <button class="btn primary" id="returns-cta">Record a period</button>
    </div>`;
    const cta = document.getElementById('returns-cta');
    if (cta) cta.onclick = () => UI.openBalanceEntry();
    return;
  }

  const benchName = selectedBenchmark ? BENCHMARKS[selectedBenchmark].name : null;

  const cell = (value, tone) => value === null
    ? '<span class="muted">\u2014</span>'
    : `<span class="${tone || toneOf(value)}">${signedPct(value)}</span>`;

  const card = (r) => {
    const account = ACCOUNTS.find((a) => a.id === r.accountId);

    if (!r.tracked) {
      // Honest fallback: raw growth, explicitly not called a return
      const latest = PERIODS[PERIODS.length - 1];
      const growth = latest ? Calc.accountGrowth(r.accountId, latest.id) : null;
      return `
        <div class="return-card untracked">
          <div class="return-head">
            <strong>${escapeHtml(account.name)}</strong>
            <span class="muted small">no deposits recorded</span>
          </div>
          <div class="return-note">
            ${growth === null
              ? 'Not enough balance history yet to measure anything.'
              : `Grew ${signedPct(growth)} last period \u2014 but that includes any money you paid
                 in, so it is not a return and cannot be compared to an index. Fill in
                 <strong>paid in</strong> next time to turn this into one.`}
          </div>
        </div>`;
    }

    /*
     * The actual dates measured, not just a count. A return is meaningless
     * without knowing how long it covers, and these periods are deliberately
     * not uniform.
     */
    const first = r.periods[0];
    const firstPrev = PERIODS[PERIODS.indexOf(first) - 1];
    const lastMeasured = r.periods[r.periods.length - 1];
    const span = `${escapeHtml(shortLabel(firstPrev))} \u2192 ${escapeHtml(shortLabel(lastMeasured))}`;

    /*
     * A dash in the index column has a reason, and the reason matters: the
     * usual one is that the downloaded file stops before these dates. Saying
     * so is the difference between a fixable gap and a mystery.
     */
    const gap = (selectedBenchmark && r.benchmarkReturn === null) ? `
      <div class="return-note" style="margin-top:9px">
        ${escapeHtml(benchName)} has no prices covering these dates \u2014 import a file that
        reaches ${escapeHtml(PERIODS[PERIODS.length - 1].date)}.
      </div>` : '';

    /*
     * Two contradictory numbers, so neither is shown as a result. Pointing at
     * the likely cause is more use than a figure that cannot be true.
     */
    if (r.implausible) {
      return `
        <div class="return-card untracked">
          <div class="return-head">
            <strong>${escapeHtml(account.name)}</strong>
            <span class="muted small">${span}</span>
          </div>
          <div class="return-note">
            These figures contradict each other: the deposits recorded are larger than this
            account ever held, which would mean losing more than everything. Check the balance
            and the <strong>paid in</strong> amount for ${escapeHtml(shortLabel(lastMeasured))}.
          </div>
        </div>`;
    }

    return `
      <div class="return-card">
        <div class="return-head">
          <strong>${escapeHtml(account.name)}</strong>
          <span class="muted small">${span}</span>
        </div>
        <div class="return-cols">
          <div><span class="k">You</span><span class="v">${cell(r.myReturn)}</span></div>
          <div><span class="k">${escapeHtml(benchName || 'Index')}</span><span class="v">${cell(r.benchmarkReturn, 'neutral')}</span></div>
          <div><span class="k">Difference</span><span class="v">${cell(r.difference)}</span></div>
        </div>
        ${gap}
      </div>`;
  };

  const missingBenchmark = !benchmarks.length ? `
    <div class="empty" style="margin-bottom:14px">
      <p><strong>No index to compare against yet.</strong></p>
      <p>Your own returns are below. Import an S&amp;P 500 price history and they get a benchmark
      beside them.</p>
      <button class="btn primary" id="returns-bench-cta">Import an index</button>
    </div>` : '';

  el.innerHTML = missingBenchmark + rows.map(card).join('') + `
    <p class="note" style="margin-top:14px">
      Returns use the Modified Dietz method: deposits are subtracted from the gain, and counted as
      invested for half the period. It assumes money went in steadily rather than all on one day,
      so treat these as close rather than exact.
    </p>`;

  const benchCta = document.getElementById('returns-bench-cta');
  if (benchCta) benchCta.onclick = () => UI.openBenchmarks();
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
    renderGrowth();
    renderReturns();
    renderComp();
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
  renderGrowth();
  renderReturns();
  renderLedger();
  renderComp();
  renderBonuses();
}
