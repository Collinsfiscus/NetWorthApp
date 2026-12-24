/*
 * Startup and wiring. The last script to load.
 *
 * Load order matters, and index.html sets it: seed -> store -> calc -> csv ->
 * render -> ui -> app. Each one only defines things; nothing runs until here.
 */

const App = (() => {

  // Redraw everything after any change. The app is small enough that a full
  // redraw is instant, and it removes a whole class of bug where one view
  // updates and another quietly doesn't.
  function refresh() {
    renderAll();
  }

  /* ---------------- tabs ---------------- */

  const VIEWS = ['overview', 'balances', 'career', 'settings'];
  let currentView = 'overview';

  /*
   * Every view stays in the DOM and is simply hidden. The whole app's data is
   * a few hundred rows, so there is nothing to gain from tearing views down,
   * and keeping them means a tab switch is instant.
   */
  function showView(name) {
    if (!VIEWS.includes(name)) name = 'overview';
    currentView = name;

    VIEWS.forEach((v) => {
      document.getElementById(`view-${v}`).hidden = (v !== name);
    });

    document.querySelectorAll('.tab').forEach((t) => {
      const active = t.dataset.view === name;
      t.classList.toggle('active', active);
      // aria-current is what a screen reader announces as the selected tab
      if (active) t.setAttribute('aria-current', 'page');
      else t.removeAttribute('aria-current');
    });

    /*
     * The floating entry button only belongs where recording a period is the
     * obvious next thing. On Career or Settings it would just sit on top of
     * the content offering something unrelated.
     */
    const fab = document.getElementById('fab-entry');
    if (fab) fab.hidden = !['overview', 'balances'].includes(name);

    // Each tab starts at its own top, the way a native app behaves
    window.scrollTo(0, 0);
  }

  function wireTabs() {
    document.querySelectorAll('.tab').forEach((t) => {
      t.onclick = () => showView(t.dataset.view);
    });
  }

  function wireButtons() {
    const on = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };

    on('btn-entry',    () => UI.openBalanceEntry());
    on('btn-entry-2',  () => UI.openBalanceEntry());
    on('fab-entry',    () => UI.openBalanceEntry());
    on('btn-bonus',    () => UI.openIncomeEvent());
    on('btn-accounts', () => UI.openAccounts());
    on('btn-profile',  () => UI.openProfile());
    on('btn-comp',     () => UI.openCompensation());
    on('btn-backup',   () => UI.openBackup());

    // Escape closes whatever sheet is open, for anyone using a keyboard
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') UI.closeSheet();
    });
  }

  /*
   * The service worker caches the app's own files so it opens instantly and
   * works with no signal. It only runs over http(s) -- opening index.html
   * directly from disk skips it, which is fine, the app still works.
   */
  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    // No service worker under file://, and none needed
    if (location.protocol === 'file:') return;

    /*
     * updateViaCache: 'none' stops the browser serving sw.js from its own
     * HTTP cache, which it will otherwise do for up to 24 hours -- long
     * enough that an update can look like it simply didn't happen.
     */
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        // Tell the user when a new version has downloaded and is ready
        reg.addEventListener('updatefound', () => {
          const incoming = reg.installing;
          if (!incoming) return;
          incoming.addEventListener('statechange', () => {
            if (incoming.state === 'installed' && navigator.serviceWorker.controller) {
              UI.toast('Update ready \u2014 close and reopen the app.');
            }
          });
        });
      })
      .catch((err) => console.warn('Service worker did not register:', err));
  }


  function start() {
    Store.load();
    wireTabs();
    wireButtons();
    refresh();
    showView('overview');
    registerServiceWorker();
  }

  return { start, refresh, showView, get view() { return currentView; } };
})();

App.start();
