/*
 * Data entry: the sheets that slide up from the bottom, and the forms in them.
 *
 * All editing goes through Store, which saves immediately. There is no
 * explicit "save the file" step -- closing a sheet after writing means the
 * data is already persisted.
 *
 * Two things here are shaped by the phone rather than by the data:
 *
 *  - Every sheet's confirm and cancel buttons sit in a bar pinned to the
 *    BOTTOM. On a large phone the top of the screen needs a second hand, so
 *    nothing you have to press to finish a task is allowed to live up there.
 *  - Sheets close three ways: the bar, the X, or dragging the grab handle
 *    down. There should never be a screen with no visible way out.
 *
 * Money inputs use inputmode="decimal" so iOS shows the number pad rather than
 * the full keyboard. They accept "$1,234.56" and ignore the formatting.
 */

const UI = (() => {

  /* ---------------- money parsing ---------------- */

  /*
   * Turn whatever was typed into integer cents.
   * Returns null for blank -- which means "not recorded", NOT zero. That
   * distinction is the difference between a blank cell and a real $0 balance.
   */
  function parseMoney(input) {
    if (input === null || input === undefined) return null;
    const cleaned = String(input).replace(/[$,\s]/g, '').trim();
    if (cleaned === '') return null;
    const n = parseFloat(cleaned);
    if (!Number.isFinite(n)) return null;
    return Math.round(n * 100);
  }

  // Cents back into something editable: 3912345 -> "39123.45", 100000 -> "1000"
  function moneyInputValue(cents) {
    if (cents === null || cents === undefined) return '';
    const v = cents / 100;
    return Number.isInteger(v) ? String(v) : v.toFixed(2);
  }

  // "8" or "8%" or "0.08" all mean 8%. Anything above 1 is read as a percent.
  function parsePercent(input) {
    const cleaned = String(input ?? '').replace(/[%\s]/g, '').trim();
    if (cleaned === '') return 0;
    const n = parseFloat(cleaned);
    if (!Number.isFinite(n)) return 0;
    return n > 1 ? n / 100 : n;
  }

  const pctInputValue = (fraction) => String(+(fraction * 100).toFixed(2));

  const todayISO = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  /* ---------------- bottom sheet ---------------- */

  let onCloseHook = null;

  function closeSheet() {
    const el = document.getElementById('sheet');
    if (!el.classList.contains('open')) return;
    el.classList.remove('open');
    el.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('sheet-open');
    const hook = onCloseHook;
    onCloseHook = null;
    if (hook) hook();
  }

  /*
   * Open a sheet.
   *
   * `footer` is pinned to the bottom of the panel and never scrolls, so the
   * action that finishes the job is always under your thumb no matter how long
   * the form is. `onMount` runs once the HTML is in the DOM, which is where
   * event listeners get attached -- the markup is built as a string, so there
   * is nothing to bind to until then.
   */
  function openSheet({ title, body, footer, onMount, onClose }) {
    const el = document.getElementById('sheet');
    el.innerHTML = `
      <div class="sheet-panel" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
        <button class="sheet-grab" id="sheet-grab" aria-label="Close"><span></span></button>
        <div class="sheet-head">
          <h3>${escapeHtml(title)}</h3>
          <button class="icon-btn" id="sheet-close" aria-label="Close">&times;</button>
        </div>
        <div class="sheet-body">${body}</div>
        <div class="sheet-foot">${footer || '<button class="btn wide" data-close>Done</button>'}</div>
      </div>`;

    el.classList.add('open');
    el.setAttribute('aria-hidden', 'false');
    // Stops the page behind the sheet scrolling along with it
    document.body.classList.add('sheet-open');

    onCloseHook = onClose || null;
    document.getElementById('sheet-close').onclick = closeSheet;
    el.querySelectorAll('[data-close]').forEach((b) => { b.onclick = closeSheet; });
    // Tapping the dimmed backdrop closes; tapping inside the panel does not
    el.onclick = (e) => { if (e.target === el) closeSheet(); };

    wireGrabHandle(el.querySelector('.sheet-panel'));

    if (onMount) onMount(el);
    el.querySelector('.sheet-body').scrollTop = 0;
  }

  /*
   * Drag the handle downwards to dismiss, the way a native sheet behaves.
   * Tapping it also closes, so it works without knowing the gesture.
   */
  function wireGrabHandle(panel) {
    const grab = document.getElementById('sheet-grab');
    let startY = null;
    let moved = 0;

    grab.onclick = () => { if (moved < 6) closeSheet(); };

    grab.addEventListener('touchstart', (e) => {
      startY = e.touches[0].clientY;
      moved = 0;
      panel.style.transition = 'none';
    }, { passive: true });

    grab.addEventListener('touchmove', (e) => {
      if (startY === null) return;
      // Only downward drags count; pulling up should do nothing
      moved = Math.max(0, e.touches[0].clientY - startY);
      panel.style.transform = `translateY(${moved}px)`;
    }, { passive: true });

    grab.addEventListener('touchend', () => {
      panel.style.transition = '';
      panel.style.transform = '';
      if (moved > 80) closeSheet();
      startY = null;
    });
  }

  const field = (label, inner, hint = '') => `
    <label class="field">
      <span class="field-label">${label}</span>
      ${inner}
      ${hint ? `<span class="field-hint">${hint}</span>` : ''}
    </label>`;

  const moneyInput = (id, value, placeholder = '0') =>
    `<input class="input" id="${id}" type="text" inputmode="decimal"
            value="${value}" placeholder="${placeholder}" autocomplete="off">`;

  // Standard footer: confirm on the right, cancel on the left, both reachable.
  const footerBar = (confirmId, confirmLabel) => `
    <button class="btn" data-close>Cancel</button>
    <button class="btn primary grow" id="${confirmId}">${confirmLabel}</button>`;

  function toast(message, tone = '') {
    const el = document.getElementById('toast');
    el.textContent = message;
    el.className = `toast show ${tone}`;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.className = 'toast'; }, 3200);
  }

  /* ---------------- balances ---------------- */

  /*
   * Suggest the period that logically comes next, so the common case is one
   * tap. The cadence is read from the gap between the last two periods, so an
   * annual history proposes the next year and a quarterly one the next
   * quarter, without anybody being asked which they are doing.
   */
  function suggestNextPeriod() {
    const last = PERIODS[PERIODS.length - 1];
    if (!last) {
      const y = new Date().getFullYear();
      return { label: String(y), date: `${y}-12-31` };
    }

    const d = Calc.parseDate(last.date);
    const prev = PERIODS[PERIODS.length - 2];
    const gapDays = prev
      ? (d - Calc.parseDate(prev.date)) / 86400000
      : (last.granularity === 'quarterly' ? 90 : 365);

    if (gapDays < 200) {
      const next = new Date(d.getFullYear(), d.getMonth() + 3, 1);
      const q = Math.floor(next.getMonth() / 3) + 1;
      const month = next.toLocaleDateString('en-US', { month: 'short' });
      return {
        label: `${month} ${next.getFullYear()} (Q${q})`,
        date: `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-01`,
      };
    }

    // Coming off annual history, the natural next step is the first quarter
    const year = d.getFullYear() + 1;
    return { label: `Jan ${year} (Q1)`, date: `${year}-01-01` };
  }

  function openBalanceEntry(periodId = null) {
    const existing = periodId ? PERIODS.find((p) => p.id === periodId) : null;
    const suggestion = existing
      ? { label: existing.label, date: existing.date }
      : suggestNextPeriod();

    // Prefill from the previous period. Most balances barely move quarter to
    // quarter, so starting from last time's numbers turns this into a quick
    // edit instead of ten fresh entries.
    const prior = existing
      ? PERIODS[PERIODS.findIndex((p) => p.id === existing.id) - 1]
      : PERIODS[PERIODS.length - 1];

    const valueFor = (accountId) => {
      if (existing && Calc.hasBalance(existing.id, accountId)) {
        return moneyInputValue(Calc.balanceOf(existing.id, accountId));
      }
      if (!existing && prior && Calc.hasBalance(prior.id, accountId)) {
        return moneyInputValue(Calc.balanceOf(prior.id, accountId));
      }
      return '';
    };

    /*
     * Which accounts to ask about: the ones still held, plus any archived
     * account that already has a figure in THIS period. That way a car sold
     * last year stops cluttering new entries, but editing the period when you
     * still owned it still shows it.
     */
    const accountsToShow = (cat) => {
      const active = Calc.activeAccountsIn(cat.id);
      const archivedHere = existing
        ? Calc.accountsIn(cat.id).filter((a) => a.archived && Calc.hasBalance(existing.id, a.id))
        : [];
      return [...active, ...archivedHere];
    };

    const groups = CATEGORIES.map((cat) => {
      const accounts = accountsToShow(cat);
      if (!accounts.length) return '';
      return `
        <div class="form-group">
          <div class="form-group-head">${escapeHtml(cat.label)}${cat.kind === 'liability' ? ' <span class="muted">(balances as positive numbers)</span>' : ''}</div>
          ${accounts.map((a) => `
            <div class="money-row">
              <label for="bal_${a.id}">${escapeHtml(a.name)}${a.archived ? ' <span class="pill">archived</span>' : ''}</label>
              ${moneyInput(`bal_${a.id}`, valueFor(a.id), '\u2014')}
            </div>`).join('')}
        </div>`;
    }).join('');

    const body = `
      <div class="form-group">
        ${field('Period name', `<input class="input" id="p_label" value="${escapeHtml(suggestion.label)}">`,
          'Whatever you call it \u2014 "2024" or "Apr 2027 (Q2)".')}
        ${field('As of date', `<input class="input" id="p_date" type="date" value="${suggestion.date}">`,
          'The date these balances were true. Drives the chart.')}
      </div>

      ${prior && !existing ? `<p class="form-note">Prefilled from ${escapeHtml(prior.label)}. Change what moved, leave the rest.</p>` : ''}

      ${groups}



      <div class="form-group">
        ${field('Note (optional)',
          `<input class="input" id="p_note" value="${escapeHtml(existing ? (PERIOD_NOTES[existing.id] || '') : '')}" placeholder="Bought a car, changed jobs\u2026">`,
          'Shows on the trajectory chart.')}
      </div>

      ${existing ? `
        <div class="form-group">
          <div class="form-group-head">Danger zone</div>
          <button class="btn danger-text wide" id="delete-period">Delete ${escapeHtml(existing.label)}</button>
        </div>` : ''}`;

    openSheet({
      title: existing ? `Edit ${existing.label}` : 'New entry',
      body,
      footer: footerBar('save-balances', existing ? 'Save changes' : 'Save entry'),
      onMount: () => {
        document.getElementById('save-balances').onclick = () => {
          const label = document.getElementById('p_label').value.trim();
          const date = document.getElementById('p_date').value;

          if (!label) { toast('Give the period a name.', 'bad'); return; }
          if (!date)  { toast('Pick an as-of date.', 'bad'); return; }

          let period = existing;
          if (period) Store.updatePeriod(period.id, { label, date });
          else period = Store.addPeriod({ label, date });

          const entries = {};
          ACCOUNTS.forEach((a) => {
            const input = document.getElementById(`bal_${a.id}`);
            // An account not shown keeps whatever it already had
            if (!input) {
              if (Calc.hasBalance(period.id, a.id)) entries[a.id] = Calc.balanceOf(period.id, a.id);
              return;
            }
            const cents = parseMoney(input.value);
            if (cents !== null) entries[a.id] = cents;
          });

          Store.setBalances(period.id, entries);

          Store.setPeriodNote(period.id, document.getElementById('p_note').value);

          closeSheet();
          App.refresh();
          toast(`Saved ${period.label}.`);
        };

        const del = document.getElementById('delete-period');
        if (del) del.onclick = () => {
          if (!confirm(`Delete ${existing.label} and all its balances? This cannot be undone.`)) return;
          Store.deletePeriod(existing.id);
          closeSheet();
          App.refresh();
          toast(`Deleted ${existing.label}.`);
        };
      },
    });
  }

  /* ---------------- accounts ---------------- */

  function openAccounts() {
    const section = (accounts, heading, archived) => {
      if (!accounts.length) return '';
      return `
        <div class="form-group">
          <div class="form-group-head">${heading}</div>
          ${accounts.map((a) => `
            <div class="list-row">
              <div>
                <div>${escapeHtml(a.name)}</div>
                <div class="muted small">${escapeHtml(categoryLabel(a.category))} \u00b7 ${a.isLiquid ? 'liquid' : 'not liquid'}</div>
              </div>
              <div class="row-actions">
                <button class="btn tiny" data-toggle="${a.id}">${a.isLiquid ? 'Illiquid' : 'Liquid'}</button>
                <button class="btn tiny" data-archive="${a.id}">${archived ? 'Restore' : 'Archive'}</button>
                ${archived ? `<button class="btn tiny danger-text" data-del="${a.id}">Delete</button>` : ''}
              </div>
            </div>`).join('')}
        </div>`;
    };

    const active = ACCOUNTS.filter((a) => !a.archived);
    const archived = ACCOUNTS.filter((a) => a.archived);

    const body = `
      <p class="form-note">
        <strong>Archive</strong> an account you no longer hold \u2014 a car you sold, a loan you
        paid off. Its past balances stay in the balance sheet and the charts, it just stops
        appearing when you record a new period.
      </p>

      ${section(active, 'Accounts you hold', false)}
      ${section(archived, 'Archived', true)}

      <div class="form-group">
        <div class="form-group-head">Add an account</div>
        ${field('Name', '<input class="input" id="a_name" placeholder="HSA, brokerage, student loan\u2026">')}
        ${field('Category', `<select class="input" id="a_cat">
          ${CATEGORIES.map((c) => `<option value="${c.id}">${escapeHtml(c.label)}</option>`).join('')}
        </select>`)}
        ${field('Liquid?', `<select class="input" id="a_liquid">
          <option value="true">Yes \u2014 spendable without selling anything</option>
          <option value="false">No \u2014 vehicle, property, or retirement</option>
        </select>`, 'Retirement accounts count as not liquid.')}
        <button class="btn primary wide" id="add-account" style="margin-top:12px">Add account</button>
      </div>`;

    openSheet({
      title: 'Accounts',
      body,
      footer: '<button class="btn wide" data-close>Done</button>',
      onMount: (root) => {
        root.querySelectorAll('[data-toggle]').forEach((b) => {
          b.onclick = () => {
            const a = ACCOUNTS.find((x) => x.id === b.dataset.toggle);
            Store.updateAccount(a.id, { isLiquid: !a.isLiquid });
            App.refresh();
            openAccounts();   // redraw so the labels flip
          };
        });

        root.querySelectorAll('[data-archive]').forEach((b) => {
          b.onclick = () => {
            const a = ACCOUNTS.find((x) => x.id === b.dataset.archive);
            Store.setAccountArchived(a.id, !a.archived);
            App.refresh();
            openAccounts();
            toast(a.archived ? `${a.name} restored.` : `${a.name} archived \u2014 history kept.`);
          };
        });

        root.querySelectorAll('[data-del]').forEach((b) => {
          b.onclick = () => {
            const a = ACCOUNTS.find((x) => x.id === b.dataset.del);
            // Unlike archiving, this really does destroy history
            if (!confirm(`Delete "${a.name}" and every balance ever recorded against it?\n\nThis changes your past net worth figures and cannot be undone. Archiving keeps the history instead.`)) return;
            Store.deleteAccount(a.id);
            App.refresh();
            openAccounts();
            toast(`Deleted ${a.name}.`);
          };
        });

        document.getElementById('add-account').onclick = () => {
          const name = document.getElementById('a_name').value.trim();
          if (!name) { toast('Give the account a name.', 'bad'); return; }
          Store.addAccount({
            name,
            category: document.getElementById('a_cat').value,
            isLiquid: document.getElementById('a_liquid').value === 'true',
          });
          App.refresh();
          openAccounts();
          toast(`Added ${name}.`);
        };
      },
    });
  }

  const categoryLabel = (id) => CATEGORIES.find((c) => c.id === id)?.label ?? id;

  /* ---------------- compensation ---------------- */

  /*
   * Add a new record, or edit one that exists.
   *
   * Adding is the normal path: a raise or job change should leave the old
   * record intact so history is preserved. Editing exists for fixing a typo,
   * which is a different thing and shouldn't require deleting and retyping.
   */
  function openCompensation(editId = null) {
    const editing = editId ? COMPENSATION.find((c) => c.id === editId) : null;
    const base = editing || Calc.currentCompensation() || {
      company: '', jobTitle: '', employmentType: 'Full-time', baseSalary: 0,
      payType: 'salary', hourlyRate: 0, hoursPerWeek: 0, endDate: null,
      employeeContribPct: 0, employerAutoPct: 0, employerMatchCapPct: 0, employerMatchRate: 1,
      notes: '',
    };

    const hourly = base.payType === 'hourly';

    /*
     * A new record starts as current. When adding, prefill from the record in
     * force -- but never carry its end date across, or a new job would start
     * already finished.
     */
    const endDate = editing ? (editing.endDate || '') : '';

    /*
     * Whether this job has a retirement plan at all.
     *
     * Adding a record prefills from the current one, which is right for a
     * raise but a trap for an internship: without this, a summer job would
     * silently inherit an 8% contribution and a 4% match it never had, and
     * report employer money that was never paid.
     */
    const hasPlan = editing
      ? (base.employerAutoPct > 0 || base.employerMatchCapPct > 0 || base.employeeContribPct > 0)
      : true;

    const TYPES = ['Full-time', 'Part-time', 'Internship', 'Contract', 'Seasonal', 'Self-employed'];
    const typeOptions = TYPES.map((t) =>
      `<option value="${t}" ${t === base.employmentType ? 'selected' : ''}>${t}</option>`).join('');

    const body = `
      ${editing
        ? '<p class="form-note">Editing an existing record. To record a raise or a job change, close this and use <strong>Add a pay record</strong> instead, so the old one is kept.</p>'
        : '<p class="form-note">A raise, promotion or job change adds a <strong>new</strong> record rather than editing the old one, so the history stays intact. Prefilled from your current record.</p>'}

      <div class="form-group">
        ${field('As of date', `<input class="input" id="c_date" type="date" value="${editing ? escapeHtml(editing.effectiveDate) : todayISO()}">`,
          'When this pay started \u2014 a new job, a raise, or a change to your 401(k).')}
        ${field('Company', `<input class="input" id="c_company" value="${escapeHtml(base.company)}">`)}
        ${field('Job title', `<input class="input" id="c_title" value="${escapeHtml(base.jobTitle)}">`)}
        ${field('Employment type', `<select class="input" id="c_type">${typeOptions}</select>`)}
      </div>

      <div class="form-group">
        <div class="form-group-head">Is this your job right now?</div>
        <label class="switch-row">
          <span>
            <strong>Current position</strong>
            <span class="field-hint">Turn this off for a job you have left, an internship, or any
            past role. It stays in your history either way.</span>
          </span>
          <input type="checkbox" id="c_current" ${endDate ? '' : 'checked'}>
        </label>
        <div id="c_end_wrap" ${endDate ? '' : 'hidden'} style="margin-top:12px">
          ${field('Ended on', `<input class="input" id="c_end" type="date" value="${escapeHtml(endDate)}">`,
            'The last day this pay applied.')}
        </div>
      </div>

      <div class="form-group">
        <div class="form-group-head">How you are paid</div>
        <div class="seg" role="group">
          <button type="button" class="seg-btn ${hourly ? '' : 'active'}" data-pay="salary">Salary</button>
          <button type="button" class="seg-btn ${hourly ? 'active' : ''}" data-pay="hourly">Hourly</button>
        </div>

        <div id="pay_salary" ${hourly ? 'hidden' : ''} style="margin-top:12px">
          ${field('Annual salary', moneyInput('c_salary', moneyInputValue(base.baseSalary)))}
        </div>

        <div id="pay_hourly" ${hourly ? '' : 'hidden'} style="margin-top:12px">
          ${field('Hourly rate', moneyInput('c_hourly', moneyInputValue(base.hourlyRate)))}
          ${field('Hours per week', `<input class="input" id="c_hours" type="text" inputmode="decimal" value="${base.hoursPerWeek || ''}" placeholder="40">`,
            'Used to work out a yearly figure, at 52 weeks.')}
          <p class="form-note" id="c_annualised" style="margin-top:8px"></p>
        </div>
      </div>

      <div class="form-group">
        <div class="form-group-head">401(k)</div>
        <label class="switch-row">
          <span>
            <strong>This job has a retirement plan</strong>
            <span class="field-hint">Turn it off for an internship or any job without one, and
            these are all recorded as zero.</span>
          </span>
          <input type="checkbox" id="c_hasplan" ${hasPlan ? 'checked' : ''}>
        </label>
        <div id="plan_fields" ${hasPlan ? '' : 'hidden'} style="margin-top:12px">
        ${field('Your contribution %', `<input class="input" id="c_emp" type="text" inputmode="decimal" value="${pctInputValue(base.employeeContribPct)}">`)}
        ${field('Employer automatic %', `<input class="input" id="c_auto" type="text" inputmode="decimal" value="${pctInputValue(base.employerAutoPct)}">`,
          'Paid regardless of what you contribute.')}
        ${field('Employer match cap %', `<input class="input" id="c_cap" type="text" inputmode="decimal" value="${pctInputValue(base.employerMatchCapPct)}">`,
          'They match your money up to this share of salary.')}
        ${field('Match rate', `<input class="input" id="c_rate" type="text" inputmode="decimal" value="${base.employerMatchRate}">`,
          '1 = dollar-for-dollar. 0.5 = fifty cents on the dollar.')}
        </div>
      </div>

      <div class="form-group">
        ${field('Notes (optional)', `<input class="input" id="c_notes" value="${escapeHtml(base.notes || '')}" placeholder="Promotion, relocation\u2026">`)}
      </div>

      ${editing ? `
        <div class="form-group">
          <div class="form-group-head">Danger zone</div>
          <button class="btn danger-text wide" id="delete-comp">Delete this pay record</button>
        </div>` : ''}`;

    openSheet({
      title: editing ? 'Edit pay record' : 'Add a pay record',
      body,
      footer: footerBar('save-comp', editing ? 'Save changes' : 'Add record'),
      onMount: () => {
        document.getElementById('save-comp').onclick = () => {
          const date = document.getElementById('c_date').value;
          const company = document.getElementById('c_company').value.trim();
          const isCurrent = document.getElementById('c_current').checked;
          const ended = isCurrent ? null : (document.getElementById('c_end').value || null);
          const payType = document.querySelector('.seg-btn.active').dataset.pay;
          const plan = document.getElementById('c_hasplan').checked;

          if (!date)    { toast('Pick an as-of date.', 'bad'); return; }
          if (!company) { toast('Enter a company.', 'bad'); return; }
          if (!isCurrent && !ended) { toast('Pick the date this position ended.', 'bad'); return; }
          // An end before the start would silently make the record never apply
          if (ended && ended < date) { toast('The end date is before the start date.', 'bad'); return; }

          const record = {
            effectiveDate: date,
            endDate: ended,
            company,
            jobTitle: document.getElementById('c_title').value.trim(),
            employmentType: document.getElementById('c_type').value,
            payType,
            /*
             * Only the field for the chosen pay type is kept. Storing both
             * would leave a stale salary sitting behind an hourly record,
             * ready to confuse anyone reading the data later.
             */
            hourlyRate: payType === 'hourly'
              ? (parseMoney(document.getElementById('c_hourly').value) ?? 0) : 0,
            hoursPerWeek: payType === 'hourly'
              ? (parseFloat(document.getElementById('c_hours').value) || 0) : 0,
            baseSalary: payType === 'salary'
              ? (parseMoney(document.getElementById('c_salary').value) ?? 0) : 0,
            employeeContribPct:  plan ? parsePercent(document.getElementById('c_emp').value) : 0,
            employerAutoPct:     plan ? parsePercent(document.getElementById('c_auto').value) : 0,
            employerMatchCapPct: plan ? parsePercent(document.getElementById('c_cap').value) : 0,
            employerMatchRate:   plan ? (parseFloat(document.getElementById('c_rate').value) || 0) : 0,
            notes: document.getElementById('c_notes').value.trim(),
          };

          if (editing) Store.updateCompensation(editing.id, record);
          else Store.addCompensation(record);

          closeSheet();
          App.refresh();
          toast(editing ? 'Pay record updated.' : 'Pay record added.');
        };

        // Retirement-plan switch reveals or hides the 401(k) fields
        document.getElementById('c_hasplan').onchange = (e) => {
          document.getElementById('plan_fields').hidden = !e.target.checked;
        };

        // Current-position switch reveals or hides the end date
        document.getElementById('c_current').onchange = (e) => {
          document.getElementById('c_end_wrap').hidden = e.target.checked;
        };

        // Salary / hourly segmented control
        const showAnnualised = () => {
          const rate = parseMoney(document.getElementById('c_hourly').value) ?? 0;
          const hours = parseFloat(document.getElementById('c_hours').value) || 0;
          const note = document.getElementById('c_annualised');
          note.innerHTML = (rate && hours)
            ? `${moneyExact(rate)} \u00d7 ${hours} hrs/wk works out to
               <strong>${money(Math.round(rate * hours * 52))}</strong> a year.`
            : '';
        };

        document.querySelectorAll('.seg-btn').forEach((b) => {
          b.onclick = () => {
            document.querySelectorAll('.seg-btn').forEach((x) => x.classList.remove('active'));
            b.classList.add('active');
            const isHourly = b.dataset.pay === 'hourly';
            document.getElementById('pay_salary').hidden = isHourly;
            document.getElementById('pay_hourly').hidden = !isHourly;
            showAnnualised();
          };
        });
        document.getElementById('c_hourly').oninput = showAnnualised;
        document.getElementById('c_hours').oninput = showAnnualised;
        showAnnualised();

        const del = document.getElementById('delete-comp');
        if (del) del.onclick = () => {
          if (!confirm('Delete this pay record? This cannot be undone.')) return;
          Store.deleteCompensation(editing.id);
          closeSheet();
          App.refresh();
          toast('Pay record deleted.');
        };
      },
    });
  }

  /* ---------------- bonuses ---------------- */

  function openIncomeEvent(editId = null) {
    const editing = editId ? INCOME_EVENTS.find((e) => e.id === editId) : null;
    const future = editing && Calc.parseDate(editing.date) > new Date();

    const body = `
      ${future ? `<p class="form-note warn-text">
        This payment is dated in the future, so it is not counted in your trailing-12-month
        income. Set the date it actually landed.</p>` : ''}

      <p class="form-note">
        Each payment is recorded separately rather than as a yearly average, so
        trailing-12-month income reflects what actually arrived.
      </p>

      <div class="form-group">
        ${field('Date received', `<input class="input" id="i_date" type="date" value="${editing ? escapeHtml(editing.date) : todayISO()}">`)}
        ${field('Type', `<select class="input" id="i_type">
          ${[['bonus', 'Bonus'], ['spot_award', 'Spot award'], ['profit_sharing', 'Profit sharing'],
             ['rsu_vest', 'RSU vest'], ['other', 'Other']]
            .map(([v, l]) => `<option value="${v}" ${editing && editing.type === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select>`)}
        ${field('Gross amount', moneyInput('i_amount', editing ? moneyInputValue(editing.amount) : ''), 'Before tax.')}
        ${field('Notes (optional)', `<input class="input" id="i_notes" value="${escapeHtml(editing ? (editing.notes || '') : '')}" placeholder="Annual bonus, referral\u2026">`)}
      </div>

      ${editing ? `
        <div class="form-group">
          <div class="form-group-head">Danger zone</div>
          <button class="btn danger-text wide" id="delete-income">Delete this payment</button>
        </div>` : ''}`;

    openSheet({
      title: editing ? 'Edit payment' : 'Add a payment',
      body,
      footer: footerBar('save-income', editing ? 'Save changes' : 'Add payment'),
      onMount: () => {
        document.getElementById('save-income').onclick = () => {
          const amount = parseMoney(document.getElementById('i_amount').value);
          if (amount === null) { toast('Enter an amount.', 'bad'); return; }

          const record = {
            date: document.getElementById('i_date').value,
            type: document.getElementById('i_type').value,
            amount,
            notes: document.getElementById('i_notes').value.trim(),
          };

          if (editing) Store.updateIncomeEvent(editing.id, record);
          else Store.addIncomeEvent(record);

          closeSheet();
          App.refresh();
          toast(editing ? 'Payment updated.' : 'Payment recorded.');
        };

        const del = document.getElementById('delete-income');
        if (del) del.onclick = () => {
          if (!confirm('Delete this payment? This cannot be undone.')) return;
          Store.deleteIncomeEvent(editing.id);
          closeSheet();
          App.refresh();
          toast('Payment deleted.');
        };
      },
    });
  }

  /* ---------------- birth year ---------------- */

  /*
   * One optional number, used only to label past milestones with the age you
   * were. A year rather than a full date of birth: that is all the feature
   * needs, and it is less to hold on to.
   */
  function openProfile() {
    const current = META.birthYear || '';
    const thisYear = new Date().getFullYear();

    const body = `
      <p class="sheet-intro">
        Optional. With a birth year, each milestone shows how old you were when you
        first reached it. Nothing else uses it.
      </p>

      <div class="form-group">
        ${field('Birth year', `<input class="input" id="p_birth" type="text" inputmode="numeric"
          value="${escapeHtml(String(current))}" placeholder="1990">`,
          'Just the year. Leave it blank to remove it.')}
      </div>

      <p class="form-note muted">
        Stored on this device like everything else here, and included in your CSV backup.
      </p>`;

    openSheet({
      title: 'Birth year',
      body,
      footer: footerBar('save-birth', 'Save'),
      onMount: () => {
        document.getElementById('save-birth').onclick = () => {
          const raw = document.getElementById('p_birth').value.trim();

          if (!raw) {
            Store.setMeta('birthYear', null);
            closeSheet();
            App.refresh();
            toast('Birth year removed.');
            return;
          }

          const year = parseInt(raw, 10);
          // A typo here would quietly produce nonsense ages everywhere
          if (!Number.isFinite(year) || year < 1900 || year > thisYear) {
            toast(`Enter a year between 1900 and ${thisYear}.`, 'bad');
            return;
          }

          Store.setMeta('birthYear', year);
          closeSheet();
          App.refresh();
          toast('Birth year saved.');
        };
      },
    });
  }

  /* ---------------- backup ---------------- */

  function openBackup() {
    const days = Store.daysSinceExport();
    const status = days === null
      ? 'You have never exported a backup.'
      : days === 0 ? 'Last backup: today.'
      : `Last backup: ${days} day${days === 1 ? '' : 's'} ago.`;

    const body = `
      <p class="form-note">
        Your data is stored on this device only. It is <strong>not</strong> backed up to iCloud, and
        deleting this app from your home screen deletes it. The CSV export is the only copy that
        survives that \u2014 save it somewhere that syncs, like iCloud Drive.
      </p>

      <div class="form-group">
        <div class="form-group-head">Status</div>
        <p class="form-note">${escapeHtml(status)}</p>
        <button class="btn primary wide" id="do-export">Export CSV</button>
      </div>

      <div class="form-group">
        <div class="form-group-head">Restore from a backup</div>
        <p class="form-note">Importing <strong>replaces everything</strong> currently in the app. You will be asked to confirm.</p>
        <input type="file" id="import-file" accept=".csv,text/csv" class="input">
      </div>

      <div class="form-group">
        <div class="form-group-head">Danger zone</div>
        <button class="btn danger-text wide" id="do-reset">Erase everything and start fresh</button>
      </div>`;

    openSheet({
      title: 'Backup & restore',
      body,
      footer: '<button class="btn wide" data-close>Done</button>',
      onMount: () => {
        document.getElementById('do-export').onclick = () => {
          CSV.download();
          App.refresh();
          toast('Backup exported. Save it somewhere that syncs.');
        };

        document.getElementById('import-file').onchange = (e) => {
          const file = e.target.files[0];
          if (!file) return;

          const reader = new FileReader();
          reader.onload = () => {
            let next;
            try {
              // Parse FIRST, replace second. If the file is bad, nothing is lost.
              next = CSV.toState(String(reader.result));
            } catch (err) {
              toast(err.message, 'bad');
              e.target.value = '';
              return;
            }

            const summary =
              `${next.accounts.length} accounts, ${next.periods.length} periods, ` +
              `${next.compensation.length} pay records, ${next.incomeEvents.length} payments`;

            if (!confirm(`Import ${summary}?\n\nThis replaces everything currently in the app and cannot be undone.`)) {
              e.target.value = '';
              return;
            }

            Store.replaceAll(next);
            closeSheet();
            App.refresh();
            toast('Backup restored.');
          };

          reader.onerror = () => toast('That file could not be read.', 'bad');
          reader.readAsText(file);
        };

        document.getElementById('do-reset').onclick = () => {
          if (!confirm('Erase all balances, pay and bonuses, and start from a blank app?\n\nThis cannot be undone. Export a backup first if you might want this data back.')) return;
          Store.reset();
          closeSheet();
          App.refresh();
          toast('Erased. Starting fresh.');
        };
      },
    });
  }

  return {
    openSheet, closeSheet, toast,
    openBalanceEntry, openAccounts, openCompensation, openIncomeEvent, openBackup,
    openProfile,
    parseMoney, parsePercent, moneyInputValue, suggestNextPeriod,
  };
})();
