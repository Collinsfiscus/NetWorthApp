/*
 * Data entry: the sheets that slide up from the bottom, and the forms in them.
 *
 * All editing goes through Store, which saves immediately. There is no
 * explicit "save the file" step -- closing a sheet after writing means the
 * data is already persisted.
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

  /* ---------------- bottom sheet ---------------- */

  let onCloseHook = null;

  function closeSheet() {
    const el = document.getElementById('sheet');
    el.classList.remove('open');
    el.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('sheet-open');
    const hook = onCloseHook;
    onCloseHook = null;
    if (hook) hook();
  }

  /*
   * Open a sheet. `onMount` runs after the HTML is in the DOM, which is where
   * event listeners get attached -- the markup is built as a string, so there
   * is nothing to bind to until this point.
   */
  function openSheet(title, bodyHTML, onMount, onClose) {
    const el = document.getElementById('sheet');
    el.innerHTML = `
      <div class="sheet-panel" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
        <div class="sheet-head">
          <h3>${escapeHtml(title)}</h3>
          <button class="icon-btn" id="sheet-close" aria-label="Close">&times;</button>
        </div>
        <div class="sheet-body">${bodyHTML}</div>
      </div>`;
    el.classList.add('open');
    el.setAttribute('aria-hidden', 'false');
    // Stops the page behind the sheet from scrolling along with it
    document.body.classList.add('sheet-open');

    onCloseHook = onClose || null;
    document.getElementById('sheet-close').onclick = closeSheet;
    // Tapping the dimmed backdrop closes; tapping inside the panel does not
    el.onclick = (e) => { if (e.target === el) closeSheet(); };

    if (onMount) onMount(el);
    el.querySelector('.sheet-body').scrollTop = 0;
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
   * tap. Quarterly follows quarterly; after an annual run it proposes the
   * first quarter of the next year, which is exactly the annual-to-quarterly
   * switch this data makes.
   */
  function suggestNextPeriod() {
    const last = PERIODS[PERIODS.length - 1];
    if (!last) {
      const y = new Date().getFullYear();
      return { label: String(y), date: `${y}-12-31`, granularity: 'annual' };
    }
    const d = Calc.parseDate(last.date);

    if (last.granularity === 'quarterly') {
      const next = new Date(d.getFullYear(), d.getMonth() + 3, 1);
      const q = Math.floor(next.getMonth() / 3) + 1;
      const month = next.toLocaleDateString('en-US', { month: 'short' });
      return {
        label: `${month} ${next.getFullYear()} (Q${q})`,
        date: `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-01`,
        granularity: 'quarterly',
      };
    }
    const year = d.getFullYear() + 1;
    return { label: `Jan ${year} (Q1)`, date: `${year}-01-01`, granularity: 'quarterly' };
  }

  function openBalanceEntry(periodId = null) {
    const existing = periodId ? PERIODS.find((p) => p.id === periodId) : null;
    const suggestion = existing
      ? { label: existing.label, date: existing.date, granularity: existing.granularity }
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

    const groups = CATEGORIES.map((cat) => {
      const accounts = Calc.accountsIn(cat.id);
      if (!accounts.length) return '';
      return `
        <div class="form-group">
          <div class="form-group-head">${escapeHtml(cat.label)}${cat.kind === 'liability' ? ' <span class="muted">(enter as a positive number)</span>' : ''}</div>
          ${accounts.map((a) => `
            <div class="money-row">
              <label for="bal_${a.id}">${escapeHtml(a.name)}</label>
              ${moneyInput(`bal_${a.id}`, valueFor(a.id), '—')}
            </div>`).join('')}
        </div>`;
    }).join('');

    const body = `
      <div class="form-group">
        ${field('Period name', `<input class="input" id="p_label" value="${escapeHtml(suggestion.label)}" ${existing ? 'disabled' : ''}>`)}
        ${field('As of date', `<input class="input" id="p_date" type="date" value="${suggestion.date}" ${existing ? 'disabled' : ''}>`,
          'The date these balances were true. Drives the chart.')}
        ${!existing ? field('Granularity', `
          <select class="input" id="p_gran">
            <option value="quarterly" ${suggestion.granularity === 'quarterly' ? 'selected' : ''}>Quarterly</option>
            <option value="annual" ${suggestion.granularity === 'annual' ? 'selected' : ''}>Annual</option>
          </select>`) : ''}
      </div>

      ${prior && !existing ? `<p class="form-note">Prefilled from ${escapeHtml(prior.label)}. Change what moved, leave the rest.</p>` : ''}
      ${groups}

      <div class="form-group">
        <div class="form-group-head">New money added <span class="muted">(optional)</span></div>
        <p class="form-note">
          Everything you put in from income this period: 401(k) contributions including the
          employer's, money moved into savings or brokerage, and loan principal paid down.
          Not investment gains.
        </p>
        ${field('Contributed this period',
          moneyInput('p_contrib', existing && Calc.hasContribution(existing.id)
            ? moneyInputValue(Calc.contributionFor(existing.id)) : '', '—'),
          'Lets the app split growth into what you saved and what the market did. Leave blank to skip.')}
      </div>

      <div class="form-group">
        ${field('Note (optional)',
          `<input class="input" id="p_note" value="${escapeHtml(existing ? (PERIOD_NOTES[existing.id] || '') : '')}" placeholder="Bought a car, changed jobs…">`,
          'Shows on the trajectory chart.')}
      </div>

      <div class="sheet-actions">
        <button class="btn primary" id="save-balances">Save</button>
        ${existing ? `<button class="btn danger-text" id="delete-period">Delete this period</button>` : ''}
      </div>`;

    openSheet(existing ? `Edit ${existing.label}` : 'New entry', body, () => {
      document.getElementById('save-balances').onclick = () => {
        const label = document.getElementById('p_label').value.trim();
        const date = document.getElementById('p_date').value;

        if (!label) { toast('Give the period a name.', 'bad'); return; }
        if (!date)  { toast('Pick an as-of date.', 'bad'); return; }

        let period = existing;
        if (!period) {
          const gran = document.getElementById('p_gran').value;
          period = Store.addPeriod({ label, date, granularity: gran });
        }

        const entries = {};
        ACCOUNTS.forEach((a) => {
          const cents = parseMoney(document.getElementById(`bal_${a.id}`).value);
          if (cents !== null) entries[a.id] = cents;
        });

        Store.setBalances(period.id, entries);
        // null here means "not tracked", which is different from a real zero
        Store.setContribution(period.id, parseMoney(document.getElementById('p_contrib').value));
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
    });
  }

  /* ---------------- accounts ---------------- */

  function openAccounts() {
    const list = CATEGORIES.map((cat) => {
      const accounts = Calc.accountsIn(cat.id);
      if (!accounts.length) return '';
      return `
        <div class="form-group">
          <div class="form-group-head">${escapeHtml(cat.label)}</div>
          ${accounts.map((a) => `
            <div class="list-row">
              <div>
                <div>${escapeHtml(a.name)}</div>
                <div class="muted small">${a.isLiquid ? 'Liquid' : 'Not liquid'}</div>
              </div>
              <div class="row-actions">
                <button class="btn tiny" data-toggle="${a.id}">${a.isLiquid ? 'Mark illiquid' : 'Mark liquid'}</button>
                <button class="btn tiny danger-text" data-del="${a.id}">Delete</button>
              </div>
            </div>`).join('')}
        </div>`;
    }).join('');

    const body = `
      ${list}
      <div class="form-group">
        <div class="form-group-head">Add an account</div>
        ${field('Name', '<input class="input" id="a_name" placeholder="HSA, Brokerage, Student loan…">')}
        ${field('Category', `<select class="input" id="a_cat">
          ${CATEGORIES.map((c) => `<option value="${c.id}">${escapeHtml(c.label)}</option>`).join('')}
        </select>`)}
        ${field('Liquid?', `<select class="input" id="a_liquid">
          <option value="true">Yes — spendable without selling anything</option>
          <option value="false">No — vehicle, property, or retirement</option>
        </select>`, 'Retirement accounts count as not liquid.')}
        <div class="sheet-actions">
          <button class="btn primary" id="add-account">Add account</button>
        </div>
      </div>`;

    openSheet('Accounts', body, (root) => {
      root.querySelectorAll('[data-toggle]').forEach((b) => {
        b.onclick = () => {
          const a = ACCOUNTS.find((x) => x.id === b.dataset.toggle);
          Store.updateAccount(a.id, { isLiquid: !a.isLiquid });
          App.refresh();
          openAccounts();   // redraw the sheet so the label flips
        };
      });

      root.querySelectorAll('[data-del]').forEach((b) => {
        b.onclick = () => {
          const a = ACCOUNTS.find((x) => x.id === b.dataset.del);
          // Deleting an account drops every balance ever recorded against it
          if (!confirm(`Delete "${a.name}" and all of its recorded balances? This cannot be undone.`)) return;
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
    });
  }

  /* ---------------- compensation ---------------- */

  function openCompensation() {
    const current = Calc.currentCompensation();
    const base = current || {
      company: '', jobTitle: '', employmentType: 'Full-Time', baseSalary: 0,
      employeeContribPct: 0, employerAutoPct: 0, employerMatchCapPct: 0, employerMatchRate: 1,
    };

    const history = [...COMPENSATION]
      .sort((a, b) => Calc.parseDate(b.effectiveDate) - Calc.parseDate(a.effectiveDate))
      .map((c) => `
        <div class="list-row">
          <div>
            <div>${escapeHtml(c.jobTitle)} <span class="muted">· ${escapeHtml(c.company)}</span></div>
            <div class="muted small">${money(c.baseSalary)} from ${escapeHtml(c.effectiveDate)}</div>
          </div>
          <div class="row-actions">
            <button class="btn tiny danger-text" data-delcomp="${c.id}">Delete</button>
          </div>
        </div>`).join('');

    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    const body = `
      <p class="form-note">A raise, promotion or job change adds a <strong>new</strong> record rather than editing the old one, so the history stays intact. Prefilled from your current record.</p>

      <div class="form-group">
        <div class="form-group-head">New compensation record</div>
        ${field('Effective date', `<input class="input" id="c_date" type="date" value="${todayStr}">`)}
        ${field('Company', `<input class="input" id="c_company" value="${escapeHtml(base.company)}">`)}
        ${field('Job title', `<input class="input" id="c_title" value="${escapeHtml(base.jobTitle)}">`)}
        ${field('Employment type', `<input class="input" id="c_type" value="${escapeHtml(base.employmentType)}">`)}
        ${field('Base salary', moneyInput('c_salary', moneyInputValue(base.baseSalary)))}
      </div>

      <div class="form-group">
        <div class="form-group-head">401(k)</div>
        ${field('Your contribution %', `<input class="input" id="c_emp" type="text" inputmode="decimal" value="${pctInputValue(base.employeeContribPct)}">`)}
        ${field('Employer automatic %', `<input class="input" id="c_auto" type="text" inputmode="decimal" value="${pctInputValue(base.employerAutoPct)}">`,
          'Paid regardless of what you contribute.')}
        ${field('Employer match cap %', `<input class="input" id="c_cap" type="text" inputmode="decimal" value="${pctInputValue(base.employerMatchCapPct)}">`,
          'They match your money up to this share of salary.')}
        ${field('Match rate', `<input class="input" id="c_rate" type="text" inputmode="decimal" value="${base.employerMatchRate}">`,
          '1 = dollar-for-dollar. 0.5 = fifty cents on the dollar.')}
      </div>

      <div class="form-group">
        ${field('Notes (optional)', '<input class="input" id="c_notes" placeholder="Promotion, relocation…">')}
      </div>

      <div class="sheet-actions">
        <button class="btn primary" id="save-comp">Add record</button>
      </div>

      ${history ? `<div class="form-group"><div class="form-group-head">History</div>${history}</div>` : ''}`;

    openSheet('Compensation', body, (root) => {
      document.getElementById('save-comp').onclick = () => {
        const date = document.getElementById('c_date').value;
        const company = document.getElementById('c_company').value.trim();
        if (!date)    { toast('Pick an effective date.', 'bad'); return; }
        if (!company) { toast('Enter a company.', 'bad'); return; }

        Store.addCompensation({
          effectiveDate: date,
          company,
          jobTitle: document.getElementById('c_title').value.trim(),
          employmentType: document.getElementById('c_type').value.trim(),
          baseSalary: parseMoney(document.getElementById('c_salary').value) ?? 0,
          employeeContribPct: parsePercent(document.getElementById('c_emp').value),
          employerAutoPct: parsePercent(document.getElementById('c_auto').value),
          employerMatchCapPct: parsePercent(document.getElementById('c_cap').value),
          employerMatchRate: parseFloat(document.getElementById('c_rate').value) || 0,
          notes: document.getElementById('c_notes').value.trim(),
        });

        closeSheet();
        App.refresh();
        toast('Compensation record added.');
      };

      root.querySelectorAll('[data-delcomp]').forEach((b) => {
        b.onclick = () => {
          if (!confirm('Delete this compensation record?')) return;
          Store.deleteCompensation(b.dataset.delcomp);
          App.refresh();
          openCompensation();
        };
      });
    });
  }

  /* ---------------- bonuses ---------------- */

  function openIncomeEvent() {
    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    /*
     * Each recorded payment is editable in place. Dates especially: a payment
     * dated in the future is excluded from trailing-12-month income, so a
     * wrong date quietly changes the headline ratio.
     */
    const history = Calc.allIncomeEvents().map((e) => {
      const future = Calc.parseDate(e.date) > new Date();
      return `
      <div class="list-row stacked">
        <div class="list-row-main">
          <div>
            <div>${money(e.amount)} <span class="muted">· ${escapeHtml(e.type.replace(/_/g, ' '))}</span></div>
            <div class="muted small">${escapeHtml(e.date)}${future ? ' · future-dated' : ''}${e.notes ? ' · ' + escapeHtml(e.notes) : ''}</div>
          </div>
          <div class="row-actions">
            <button class="btn tiny" data-editinc="${e.id}">Edit</button>
            <button class="btn tiny danger-text" data-delinc="${e.id}">Delete</button>
          </div>
        </div>
        <div class="edit-panel" id="edit_${e.id}" hidden>
          ${future ? '<p class="form-note warn-text">This date is in the future, so it is not counted in trailing-12-month income. Set the date it actually landed.</p>' : ''}
          ${field('Date received', `<input class="input" id="e_date_${e.id}" type="date" value="${escapeHtml(e.date)}">`)}
          ${field('Gross amount', moneyInput(`e_amount_${e.id}`, moneyInputValue(e.amount)))}
          ${field('Notes', `<input class="input" id="e_notes_${e.id}" value="${escapeHtml(e.notes || '')}">`)}
          <div class="sheet-actions">
            <button class="btn primary" data-saveinc="${e.id}">Save changes</button>
          </div>
        </div>
      </div>`;
    }).join('');

    const body = `
      <p class="form-note">Record each payment separately rather than as a yearly average, so trailing-12-month income reflects what actually landed.</p>

      <div class="form-group">
        ${field('Date received', `<input class="input" id="i_date" type="date" value="${todayStr}">`)}
        ${field('Type', `<select class="input" id="i_type">
          <option value="bonus">Bonus</option>
          <option value="spot_award">Spot award</option>
          <option value="profit_sharing">Profit sharing</option>
          <option value="rsu_vest">RSU vest</option>
          <option value="other">Other</option>
        </select>`)}
        ${field('Gross amount', moneyInput('i_amount', ''), 'Before tax.')}
        ${field('Notes (optional)', '<input class="input" id="i_notes" placeholder="Annual bonus, referral…">')}
      </div>

      <div class="sheet-actions">
        <button class="btn primary" id="save-income">Add payment</button>
      </div>

      ${history ? `<div class="form-group"><div class="form-group-head">Recorded</div>${history}</div>` : ''}`;

    openSheet('Bonuses & variable pay', body, (root) => {
      document.getElementById('save-income').onclick = () => {
        const amount = parseMoney(document.getElementById('i_amount').value);
        if (amount === null) { toast('Enter an amount.', 'bad'); return; }

        Store.addIncomeEvent({
          date: document.getElementById('i_date').value,
          type: document.getElementById('i_type').value,
          amount,
          notes: document.getElementById('i_notes').value.trim(),
        });

        closeSheet();
        App.refresh();
        toast('Payment recorded.');
      };

      root.querySelectorAll('[data-editinc]').forEach((b) => {
        b.onclick = () => {
          const panel = document.getElementById(`edit_${b.dataset.editinc}`);
          panel.hidden = !panel.hidden;
          b.textContent = panel.hidden ? 'Edit' : 'Cancel';
        };
      });

      root.querySelectorAll('[data-saveinc]').forEach((b) => {
        b.onclick = () => {
          const id = b.dataset.saveinc;
          const amount = parseMoney(document.getElementById(`e_amount_${id}`).value);
          if (amount === null) { toast('Enter an amount.', 'bad'); return; }

          Store.updateIncomeEvent(id, {
            date: document.getElementById(`e_date_${id}`).value,
            amount,
            notes: document.getElementById(`e_notes_${id}`).value.trim(),
          });

          App.refresh();
          openIncomeEvent();
          toast('Payment updated.');
        };
      });

      root.querySelectorAll('[data-delinc]').forEach((b) => {
        b.onclick = () => {
          if (!confirm('Delete this payment?')) return;
          Store.deleteIncomeEvent(b.dataset.delinc);
          App.refresh();
          openIncomeEvent();
        };
      });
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
        survives that — save it somewhere that syncs, like iCloud Drive.
      </p>

      <div class="form-group">
        <div class="form-group-head">Status</div>
        <p class="form-note">${escapeHtml(status)}</p>
        <div class="sheet-actions">
          <button class="btn primary" id="do-export">Export CSV</button>
        </div>
      </div>

      <div class="form-group">
        <div class="form-group-head">Restore from a backup</div>
        <p class="form-note">Importing <strong>replaces everything</strong> currently in the app. You will be asked to confirm.</p>
        <input type="file" id="import-file" accept=".csv,text/csv" class="input">
      </div>

      <div class="form-group">
        <div class="form-group-head">Danger zone</div>
        <div class="sheet-actions">
          <button class="btn danger-text" id="do-reset">Erase everything and start fresh</button>
        </div>
      </div>`;

    openSheet('Backup & restore', body, () => {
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
            `${next.compensation.length} compensation records, ${next.incomeEvents.length} payments`;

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
    });
  }

  return {
    openSheet, closeSheet, toast,
    openBalanceEntry, openAccounts, openCompensation, openIncomeEvent, openBackup,
    parseMoney, parsePercent, moneyInputValue,
  };
})();
