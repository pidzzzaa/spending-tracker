/**
 * Spending Tracker - Frontend App
 * Talks to the Cloudflare Worker API (config.js: window.API_BASE_URL)
 */
(() => {
  'use strict';

  // -------------------- State --------------------
  const state = {
    token: localStorage.getItem('st_token') || '',
    currency: localStorage.getItem('st_currency') || 'PHP',
    wallets: [],
    transactions: [],
    dashboard: null,
    currentPage: 'dashboard',
    selectedWalletId: localStorage.getItem('st_wallet_filter') || '',
    periodDays: 30,
    pendingParse: null,
    themePref: localStorage.getItem('st_theme') || 'system',
    goals: [],
    categories: [],
    financing: { records: [], payments: [] },
    financingKind: 'lending',
    creditCards: { cards: [], entries: [] },
    editingCreditCardId: '',
    ccPieMode: 'category',
    ccPieCard: '',
    walletDetailId: '',
    walletDetailTransactions: [],
  };

  const $ = (id) => document.getElementById(id);
  const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));

  const CHART_VARS = {
    Food: '--chart-1',
    Transport: '--chart-2',
    Bills: '--chart-3',
    Shopping: '--chart-4',
    Health: '--chart-2',
    Entertainment: '--chart-1',
    Groceries: '--chart-3',
    Education: '--chart-4',
    Travel: '--chart-2',
    Personal: '--chart-1',
    Income: '--chart-4',
    Other: '--chart-3',
  };

  function cssVar(name, fallback) {
    const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return value || fallback;
  }

  function chartColor(category, index) {
    if (String(category).toLowerCase() === 'savings') return cssVar('--chart-savings', '#6B8F71');
    return cssVar(CHART_VARS[category] || `--chart-${(index % 5) + 1}`, '#4D594B');
  }

  // -------------------- Helpers --------------------
  function apiBase() {
    return (window.API_BASE_URL || 'http://localhost:8787').replace(/\/+$/, '');
  }

  function fmtMoney(amount, currency) {
    const cur = currency || state.currency || 'PHP';
    const n = Number(amount || 0);
    const abs = Math.abs(n);
    const formatted = abs.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    // common symbols
    const sym = { PHP: '₱', USD: '$', EUR: '€', GBP: '£', JPY: '¥' }[cur.toUpperCase()] || (cur.toUpperCase() + ' ');
    return (n < 0 ? '-' : '') + sym + formatted;
  }

  function fmtDate(iso) {
    if (!iso) return '';
    const raw = String(iso);
    const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw + 'T00:00:00' : raw);
    if (isNaN(d.getTime())) return raw;
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function fmtDateLong(iso) {
    if (!iso) return '';
    const raw = String(iso);
    const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw + 'T00:00:00' : raw);
    if (isNaN(d.getTime())) return raw;
    return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  }

  function fmtDateTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  function toLocalInputValue(iso) {
    const d = iso ? new Date(iso) : new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const yyyy = d.getFullYear();
    const mm = pad(d.getMonth() + 1);
    const dd = pad(d.getDate());
    const hh = pad(d.getHours());
    const mi = pad(d.getMinutes());
    return `${yyyy}-${mm}-${dd}T${hh}:${mi}`;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toast(msg, type = 'ok') {
    const el = $('toast');
    el.textContent = msg;
    el.className = 'toast show' + (type === 'error' ? ' error' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.classList.remove('show'); }, 2800);
  }

  function setFooterStatus(msg) { const el = $('footer-status'); if (el) el.textContent = msg; }

  // -------------------- Theme --------------------
  function applyTheme() {
    const pref = ['light', 'dark'].includes(state.themePref) ? state.themePref : 'system';
    const dark = pref === 'dark' || (pref === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#141F13' : '#D2D5CE');
    $$('#theme-seg .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.themeValue === pref));
    if (state.dashboard) {
      const cur = (state.wallets.find(w => w.id === state.selectedWalletId)?.currency) || state.currency;
      renderPie(state.dashboard.by_category || [], state.dashboard.total_spent || 0, cur);
    }
  }

  function setTheme(pref) {
    state.themePref = pref;
    localStorage.setItem('st_theme', pref);
    applyTheme();
  }

  // -------------------- API --------------------
  async function api(path, opts = {}) {
    const url = apiBase() + path;
    const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
    if (state.token) headers['Authorization'] = 'Bearer ' + state.token;
    const res = await fetch(url, { ...opts, headers });
    const text = await res.text();
    let data;
    try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
    if (!res.ok) {
      if (res.status === 401) {
        // token invalid
        handleLogout(true);
        throw new Error(data.error || 'Session expired. Please log in again.');
      }
      throw new Error(data.error || ('Request failed (' + res.status + ')'));
    }
    return data;
  }

  async function apiGet(path) { return api(path, { method: 'GET' }); }
  async function apiPost(path, body) { return api(path, { method: 'POST', body: JSON.stringify(body || {}) }); }
  async function apiPatch(path, body) { return api(path, { method: 'PATCH', body: JSON.stringify(body || {}) }); }
  async function apiDelete(path) { return api(path, { method: 'DELETE' }); }

  // -------------------- Auth --------------------
  async function handleLoginSubmit(e) {
    e.preventDefault();
    const pin = $('pin-input').value.trim();
    const errEl = $('login-error');
    const btn = $('login-btn');
    errEl.textContent = '';
    if (!pin) { errEl.textContent = 'Enter your PIN.'; return; }
    btn.disabled = true;
    btn.querySelector('span').textContent = 'Unlocking...';
    try {
      const data = await apiPost('/api/auth/login', { pin });
      state.token = data.token;
      localStorage.setItem('st_token', state.token);
      $('pin-input').value = '';
      await bootApp();
    } catch (err) {
      errEl.textContent = err.message || 'Login failed.';
    } finally {
      btn.disabled = false;
      btn.querySelector('span').textContent = 'Unlock';
    }
  }

  function handleLogout(silent) {
    state.token = '';
    localStorage.removeItem('st_token');
    state.wallets = [];
    state.transactions = [];
    state.dashboard = null;
    $('app').classList.add('hidden');
    $('login-screen').classList.remove('hidden');
    if (!silent) toast('Locked.');
  }

  async function bootApp() {
    // verify token by calling /api/me
    try {
      await apiGet('/api/me');
    } catch (err) {
      $('login-error').textContent = 'Could not connect. Check your API URL in web/config.js and that the server is running.';
      $('login-screen').classList.remove('hidden');
      $('app').classList.add('hidden');
      return;
    }
    $('login-screen').classList.add('hidden');
    $('app').classList.remove('hidden');
    $('api-url-display').textContent = apiBase();
    syncCurrencyInputs();
    await loadAll();
    navigateTo(state.currentPage || 'dashboard');
  }

  // -------------------- Data loading --------------------
  async function loadAll() {
    setFooterStatus('Syncing...');
    try {
      await Promise.all([loadWallets(), loadCategories(), loadDashboard(), loadTransactions(), loadSavings(), loadFinancing()]);
      setFooterStatus('Synced with your database.');
    } catch (err) {
      console.error(err);
      setFooterStatus('Sync failed: ' + err.message);
      toast(err.message, 'error');
    }
  }

  async function loadWallets() {
    const data = await apiGet('/api/wallets');
    state.wallets = data.wallets || [];
    renderWalletOptions();
    renderWalletsPage();
    renderDashboardWallets();
  }

  async function loadDashboard() {
    const params = new URLSearchParams();
    if (state.selectedWalletId) params.set('walletId', state.selectedWalletId);
    // period filter
    const from = new Date();
    from.setDate(from.getDate() - state.periodDays);
    params.set('from', from.toISOString());
    const data = await apiGet('/api/dashboard?' + params.toString());
    state.dashboard = data;
    // keep wallets list in sync for balances
    if (data.wallets) {
      // merge balances into state.wallets
      for (const dw of data.wallets) {
        const w = state.wallets.find(x => x.id === dw.id);
        if (w) w.current_balance = dw.current_balance;
      }
    }
    renderDashboard();
    renderDashboardWallets();
  }

  async function loadTransactions() {
    const params = new URLSearchParams();
    params.set('limit', '200');
    // honor the global wallet filter on transactions page as well (but also allow local override)
    const wf = $('tx-wallet-filter') ? $('tx-wallet-filter').value : state.selectedWalletId;
    if (wf) params.set('walletId', wf);
    const cf = $('tx-category-filter') ? $('tx-category-filter').value : '';
    if (cf) params.set('category', cf);
    const data = await apiGet('/api/transactions?' + params.toString());
    state.transactions = data.transactions || [];
    renderTransactions();
    renderCategoryFilter();
  }

  // -------------------- Navigation --------------------
  const PAGE_META = {
    dashboard: { title: 'Dashboard', eyebrow: 'Overview' },
    transactions: { title: 'Transactions', eyebrow: 'Ledger' },
    add: { title: 'Add expense', eyebrow: 'New entry' },
    wallets: { title: 'Wallets', eyebrow: 'Accounts' },
    'wallet-detail': { title: 'Wallet details', eyebrow: 'Wallet' },
    savings: { title: 'Savings', eyebrow: 'Goals' },
    financing: { title: 'Financing', eyebrow: 'Lending & debt' },
    settings: { title: 'Settings', eyebrow: 'Preferences' },
  };

  function navigateTo(page) {
    state.currentPage = page;
    $$('.page').forEach(p => p.classList.toggle('active', p.id === 'page-' + page));
    $$('.nav-item[data-page]').forEach(b => b.classList.toggle('active', b.dataset.page === page));
    $$('.mobile-nav-item[data-page]').forEach(b => b.classList.toggle('active', b.dataset.page === page));
    const meta = PAGE_META[page] || PAGE_META.dashboard;
    const titleEl = $('page-title');
    const eyebrowEl = $('page-eyebrow');
    if (titleEl) titleEl.textContent = meta.title;
    if (eyebrowEl) eyebrowEl.textContent = meta.eyebrow;
    const filterWrap = $('global-wallet-filter-wrap');
    if (filterWrap) filterWrap.classList.toggle('hidden', page !== 'transactions');
    // page-specific refreshes
    if (page === 'transactions') loadTransactions().catch(console.error);
    if (page === 'dashboard') loadDashboard().catch(console.error);
    if (page === 'add') {
      populateTxWalletSelect();
      setDefaultTxDate();
    }
  }

  // -------------------- Render: wallet options --------------------
  function renderWalletOptions() {
    const selects = ['global-wallet-filter', 'tx-wallet-filter'];
    selects.forEach(id => {
      const sel = $(id);
      if (!sel) return;
      const prev = sel.value;
      const first = sel.id === 'global-wallet-filter' ? '<option value="">All wallets</option>' : '<option value="">All wallets</option>';
      sel.innerHTML = first + state.wallets.map(w =>
        `<option value="${escapeHtml(w.id)}">${escapeHtml(w.name)}</option>`
      ).join('');
      // restore
      const want = (id === 'global-wallet-filter') ? state.selectedWalletId : prev;
      if (want && state.wallets.some(w => w.id === want)) sel.value = want;
      else sel.value = '';
    });
    // global filter is source of truth
    $('global-wallet-filter').value = state.selectedWalletId && state.wallets.some(w => w.id === state.selectedWalletId) ? state.selectedWalletId : '';
    if (!$('global-wallet-filter').value) state.selectedWalletId = '';

    populateTxWalletSelect();
  }

  function syncTxPaymentWalletRow() {
    const row = $('tx-source-wallet-row');
    const sel = $('tx-wallet');
    if (!row || !sel) return;
    const isCard = (sel.value || '').startsWith('cc:');
    const isIncome = $('tx-type')?.value === 'income';
    const show = isCard && isIncome;
    row.classList.toggle('hidden', !show);
    const hint = $('tx-wallet-hint');
    if (hint) {
      if (isCard && isIncome) hint.textContent = 'Paying this credit card will restore its available limit.';
      else if (isCard) hint.textContent = 'Spending on a credit card uses its limit (no wallet deduction).';
      else hint.textContent = 'Choose a wallet, or a credit card to spend from its limit.';
    }
  }

  function populateTxSourceWalletSelect() {
    const sel = $('tx-source-wallet');
    if (!sel) return;
    const prev = sel.value;
    sel.innerHTML = '<option value="">No wallet (no balance change)</option>' +
      state.wallets.map(w => `<option value="${escapeHtml(w.id)}">${escapeHtml(w.name)} (${escapeHtml(w.currency || state.currency)})</option>`).join('');
    if (prev && state.wallets.some(w => w.id === prev)) sel.value = prev;
  }

  function populateTxWalletSelect() {
    const sel = $('tx-wallet');
    if (!sel) return;
    const prev = sel.value;
    const cards = (state.creditCards && state.creditCards.cards) || [];
    if (!state.wallets.length && !cards.length) {
      sel.innerHTML = '<option value="">No wallets/cards yet — create one first</option>';
      populateTxSourceWalletSelect();
      syncTxPaymentWalletRow();
      return;
    }
    const walletOpts = state.wallets.map(w =>
      `<option value="${escapeHtml(w.id)}">${escapeHtml(w.name)} (${escapeHtml(w.currency || state.currency)})</option>`
    ).join('');
    const cardOpts = cards.map(c => {
      const avail = Math.max(0, num(c.limit_amount,0) - num(c.used_amount,0));
      return `<option value="cc:${escapeHtml(c.id)}">${escapeHtml(c.name)} (Credit card · ${escapeHtml(fmtMoney(avail, c.currency || state.currency))} avail)</option>`;
    }).join('');
    sel.innerHTML = (walletOpts ? `<optgroup label="Wallets">${walletOpts}</optgroup>` : '') +
      (cardOpts ? `<optgroup label="Credit cards">${cardOpts}</optgroup>` : '');
    const allValues = [...state.wallets.map(w=>w.id), ...cards.map(c=>'cc:'+c.id)];
    if (prev && allValues.includes(prev)) sel.value = prev;
    else if (state.selectedWalletId && state.wallets.some(w => w.id === state.selectedWalletId)) sel.value = state.selectedWalletId;
    populateTxSourceWalletSelect();
    syncTxPaymentWalletRow();
  }

  function allCategoryOptions() {
    const used = [...state.transactions, ...(state.walletDetailTransactions || [])].map(t => t.category);
    return [...new Set([...state.categories, ...used].filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  }

  function renderCategoryOptions() {
    ['category-suggestions', 'edit-category-suggestions'].forEach(id => {
      const list = $(id);
      if (list) list.innerHTML = state.categories.map(c => `<option value="${escapeHtml(c)}"></option>`).join('');
    });
    renderCategoryFilter();
    renderWalletDetailCategoryFilter();
    renderCategorySettings();
  }

  function renderCategorySettings() {
    const wrap = $('category-chips');
    if (!wrap) return;
    wrap.innerHTML = state.categories.map(c => `
      <span class="category-chip">
        ${escapeHtml(c)}
        <button type="button" class="category-chip-del" data-category="${escapeHtml(c)}" title="Delete ${escapeHtml(c)}" aria-label="Delete category ${escapeHtml(c)}">×</button>
      </span>
    `).join('') || '<p class="empty-hint">No categories yet. Add one below.</p>';
  }

  async function loadCategories() {
    const data = await apiGet('/api/categories');
    state.categories = data.categories || [];
    renderCategoryOptions();
  }

  async function handleAddCategory() {
    const input = $('new-category-input');
    const err = $('category-error');
    const name = input.value.trim();
    err.textContent = '';
    if (!name) { err.textContent = 'Enter a category name.'; return; }
    const btn = $('add-category-btn');
    btn.disabled = true;
    try {
      const data = await apiPost('/api/categories', { name });
      state.categories = data.categories || state.categories;
      input.value = '';
      renderCategoryOptions();
      toast(`Category "${name}" added.`);
    } catch (e) {
      err.textContent = e.message;
    } finally {
      btn.disabled = false;
    }
  }

  async function handleDeleteCategory(name) {
    if (!confirm(`Delete category "${name}"? Existing transactions will keep their saved category.`)) return;
    try {
      const data = await apiDelete('/api/categories/' + encodeURIComponent(name));
      state.categories = data.categories || state.categories;
      renderCategoryOptions();
      toast(`Category "${name}" deleted.`);
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  function renderCategoryFilter() {
    const sel = $('tx-category-filter');
    if (!sel) return;
    const prev = sel.value;
    const cats = allCategoryOptions();
    sel.innerHTML = '<option value="">All categories</option>' + cats.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    if (prev && cats.includes(prev)) sel.value = prev;
  }

  // -------------------- Render: Dashboard --------------------
  function renderDashboard() {
    const d = state.dashboard;
    if (!d) return;
    const cur = (state.wallets.find(w => w.id === state.selectedWalletId)?.currency) || state.currency;

    const spent = $('metric-spent');
    const spentSub = $('metric-spent-sub');
    const income = $('metric-income');
    if (spent) spent.textContent = fmtMoney(d.total_spent, cur);
    if (spentSub) spentSub.textContent = `Last ${state.periodDays} days${state.selectedWalletId ? ' · ' + walletName(state.selectedWalletId) : ''}`;
    if (income) income.textContent = fmtMoney(d.total_income, cur);

    renderPie(d.by_category || [], d.total_spent || 0, cur);
    renderHistory(d.history || [], cur);
    renderRecent(d.recent || [], cur);
  }

  function walletName(id) {
    const w = state.wallets.find(x => x.id === id);
    return w ? w.name : 'Wallet';
  }

  function renderPie(byCategory, total, currency) {
    const chart = $('pie-chart');
    const legend = $('pie-legend');
    const hole = $('pie-hole-value');
    const badge = $('pie-total-badge');
    if (hole) hole.textContent = fmtMoney(total, currency);
    if (badge) badge.textContent = fmtMoney(total, currency);
    if (!chart || !legend) return;

    if (!byCategory.length || total <= 0) {
      chart.style.background = `conic-gradient(${cssVar('--chart-empty', '#D2D5CE')} 0deg 360deg)`;
      legend.innerHTML = '<p class="empty-hint">No expenses in this period.</p>';
      return;
    }

    let acc = 0;
    const stops = byCategory.map((c, i) => {
      const val = Number(c.total || 0);
      const start = (acc / total) * 360;
      acc += val;
      const end = (acc / total) * 360;
      const color = chartColor(c.category, i);
      return { ...c, color, start, end, pct: total ? (val / total) * 100 : 0 };
    });
    const gradient = stops.map(s => `${s.color} ${s.start}deg ${s.end}deg`).join(', ');
    chart.style.background = `conic-gradient(${gradient})`;

    legend.innerHTML = stops.map(s => `
      <div class="legend-item">
        <span class="legend-dot" style="background:${s.color}"></span>
        <span class="legend-name" title="${escapeHtml(s.category)}">${escapeHtml(s.category)}</span>
        <span class="legend-val">${escapeHtml(fmtMoney(s.total, currency))}</span>
        <span class="legend-pct">${s.pct.toFixed(0)}%</span>
      </div>
    `).join('');
  }

  function renderHistory(history, currency) {
    const el = $('history-chart');
    if (!history.length) {
      el.innerHTML = '<p class="empty-hint">No spending history in this period.</p>';
      return;
    }
    // Build a day map over the selected period
    const map = new Map();
    history.forEach(h => map.set(h.day, Number(h.total || 0)));

    // Determine range
    const days = [];
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - (state.periodDays - 1));
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const key = d.toISOString().slice(0, 10);
      days.push({ key, label: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), total: map.get(key) || 0 });
    }

    // If too many days, group into buckets
    let buckets = days;
    let bucketSize = 1;
    if (days.length > 14) {
      bucketSize = days.length > 60 ? 7 : 3; // weekly for 90d, 3-day for 30d
      buckets = [];
      for (let i = 0; i < days.length; i += bucketSize) {
        const chunk = days.slice(i, i + bucketSize);
        const total = chunk.reduce((s, x) => s + x.total, 0);
        const label = chunk[0].label;
        const fullLabel = chunk.length === 1 ? chunk[0].label : (chunk[0].label + ' – ' + chunk[chunk.length - 1].label);
        buckets.push({ key: chunk[0].key, label, fullLabel, total });
      }
    } else {
      buckets = days.map(d => ({ ...d, fullLabel: d.label, label: d.label }));
    }

    const n = buckets.length;
    const W = 620, H = 340;
    const pad = { l: 84, r: 18, t: 24, b: 52 };
    const iw = W - pad.l - pad.r;
    const ih = H - pad.t - pad.b;
    const maxVal = Math.max(...buckets.map(b => b.total), 1);
    const maxY = maxVal * 1.15;
    const x = (i) => pad.l + (n > 1 ? (i / (n - 1)) * iw : iw / 2);
    const y = (v) => pad.t + ih - (Math.max(0, Number(v) || 0) / maxY) * ih;

    // Least-squares linear regression over bucket index
    const meanY = buckets.reduce((s, b) => s + b.total, 0) / n;
    const meanX = (n - 1) / 2;
    let denom = 0, cov = 0;
    buckets.forEach((b, i) => {
      denom += (i - meanX) ** 2;
      cov += (i - meanX) * (b.total - meanY);
    });
    const slope = denom ? cov / denom : 0;
    const intercept = meanY - slope * meanX;
    const trendStart = Math.max(0, intercept);
    const trendEnd = Math.max(0, intercept + slope * (n - 1));
    const relChange = meanY > 0 ? ((trendEnd - trendStart) / meanY) * 100 : 0;
    const trendDir = relChange <= -5 ? 'down' : (relChange >= 5 ? 'up' : 'flat');
    const trendText = trendDir === 'down'
      ? `Trending down ${Math.round(Math.abs(relChange))}%`
      : (trendDir === 'up' ? `Trending up ${Math.round(Math.abs(relChange))}%` : 'Steady');
    const trendClass = trendDir === 'down' ? 'history-trend-down' : (trendDir === 'up' ? 'history-trend-up' : '');

    const line = buckets.map((b, i) => `${i ? 'L' : 'M'} ${x(i).toFixed(1)} ${y(b.total).toFixed(1)}`).join(' ');
    const area = `${line} L ${x(n - 1).toFixed(1)} ${(pad.t + ih).toFixed(1)} L ${x(0).toFixed(1)} ${(pad.t + ih).toFixed(1)} Z`;
    const shortMoney = (v) => {
      const n = Math.round(Number(v) || 0);
      const cur = (currency || state.currency || 'PHP').toUpperCase();
      const sym = { PHP: '₱', USD: '$', EUR: '€', GBP: '£', JPY: '¥' }[cur] || '';
      if (n >= 1000000) return sym + (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
      if (n >= 1000) return sym + (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, '') + 'k';
      return sym + String(n);
    };

    const grid = [0, 0.5, 1].map(f => {
      const gy = pad.t + ih - f * ih;
      return `
        <line x1="${pad.l}" y1="${gy.toFixed(1)}" x2="${(W - pad.r).toFixed(1)}" y2="${gy.toFixed(1)}" class="history-grid-line" />
        <text x="${(pad.l - 10).toFixed(1)}" y="${(gy + 5).toFixed(1)}" text-anchor="end" class="history-chart-label history-chart-label-y" font-size="20">${escapeHtml(shortMoney(maxY * f))}</text>
      `;
    }).join('');

    let labelIdx = n > 1 ? [0, n - 1] : [0];
    const xLabels = labelIdx.map((i, k) => {
      const anchor = k === 0 ? 'start' : 'end';
      const lx = k === 0 ? pad.l : (W - pad.r);
      return `<text x="${lx.toFixed(1)}" y="${(H - 10).toFixed(1)}" text-anchor="${anchor}" class="history-chart-label" font-size="22">${escapeHtml(buckets[i].label)}</text>`;
    }).join('');

    const trendLine = n > 1
      ? `<line x1="${x(0).toFixed(1)}" y1="${y(trendStart).toFixed(1)}" x2="${x(n - 1).toFixed(1)}" y2="${y(trendEnd).toFixed(1)}" class="history-line-trend" />`
      : '';
    const points = buckets.map((b, i) => `
      <circle cx="${x(i).toFixed(1)}" cy="${y(b.total).toFixed(1)}" r="3" class="history-point">
        <title>${escapeHtml(b.fullLabel)}: ${escapeHtml(fmtMoney(b.total, currency))}</title>
      </circle>
    `).join('');
    const periodTotal = buckets.reduce((s, b) => s + b.total, 0);
    const unit = bucketSize === 1 ? 'day' : `${bucketSize} days`;

    el.innerHTML = `
      <div class="history-chart-wrap">
        <div class="history-chart-legend">
          <span><i class="history-dot history-dot-actual"></i>Spending</span>
          <span><i class="history-dot history-dot-trend"></i>Trend: <strong class="history-trend ${trendClass}">${trendText}</strong></span>
        </div>
        <svg class="history-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Spending history line chart with trend line">
          ${grid}
          ${trendLine}
          <path d="${area}" class="history-area"></path>
          <path d="${line}" class="history-line"></path>
          ${points}
          ${xLabels}
        </svg>
        <div class="history-chart-meta">
          <span>Avg ${escapeHtml(fmtMoney(meanY, currency))} / ${unit}</span>
          <span>Total ${escapeHtml(fmtMoney(periodTotal, currency))}</span>
        </div>
      </div>
    `;
  }

  function renderRecent(items, currency) {
    const el = $('recent-tx-list');
    if (!items.length) {
      el.innerHTML = '<p class="empty-hint">No transactions yet. Add your first expense.</p>';
      return;
    }
    el.innerHTML = items.map(t => txRowHtml(t, currency)).join('');
  }

  function txRowHtml(t, currency) {
    const isIncome = t.type === 'income';
    const sign = isIncome ? '+' : '-';
    const amtClass = isIncome ? 'tx-amount-income' : 'tx-amount-expense';
    const iconClass = isIncome ? 'tx-icon-income' : 'tx-icon-expense';
    const icon = isIncome ? '↓' : '↑';
    const title = t.note || t.category || (isIncome ? 'Income' : 'Expense');
    const meta = `${t.category || 'Other'} · ${t.wallet_name || 'Wallet'} · ${fmtDateTime(t.occurred_at)}`;
    return `
      <div class="tx-row">
        <div class="tx-icon ${iconClass}" aria-hidden="true">${icon}</div>
        <div class="tx-info">
          <p class="tx-title" title="${escapeHtml(title)}">${escapeHtml(title)}</p>
          <p class="tx-meta">${escapeHtml(meta)}</p>
        </div>
        <div class="tx-amount ${amtClass}">${sign}${escapeHtml(fmtMoney(t.amount, currency))}</div>
        <button class="icon-btn btn-edit-tx" data-id="${escapeHtml(t.id)}" title="Edit" aria-label="Edit transaction">
          <svg viewBox="0 0 24 24" fill="none" width="16" height="16"><path d="M4 20h4l10-10a2 2 0 0 0-2.8-2.8L5.2 17.2 4 20Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>
        </button>
      </div>
    `;
  }

  // -------------------- Render: Transactions --------------------
  function renderTransactions() {
    const tbody = $('tx-table-body');
    const mobile = $('tx-list-mobile');
    const currency = state.currency;
    if (!state.transactions.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">No transactions yet.</td></tr>';
      mobile.innerHTML = '<p class="empty-hint">No transactions yet.</p>';
      return;
    }
    tbody.innerHTML = state.transactions.map(t => {
      const isIncome = t.type === 'income';
      const sign = isIncome ? '+' : '-';
      const cls = isIncome ? 'tx-amount-income' : 'tx-amount-expense';
      return `
        <tr>
          <td>${escapeHtml(fmtDate(t.occurred_at))}</td>
          <td>${escapeHtml(t.note || '—')}</td>
          <td><span class="cat-pill">${escapeHtml(t.category)}</span></td>
          <td><span class="wallet-pill">${escapeHtml(t.wallet_name || '')}</span></td>
          <td class="align-right"><span class="tx-amount ${cls}">${sign}${escapeHtml(fmtMoney(t.amount, currency))}</span></td>
          <td class="align-right">
            <div class="tx-actions">
              <button class="icon-btn btn-edit-tx" data-id="${escapeHtml(t.id)}" title="Edit" aria-label="Edit transaction">
                <svg viewBox="0 0 24 24" fill="none" width="16" height="16"><path d="M4 20h4l10-10a2 2 0 0 0-2.8-2.8L5.2 17.2 4 20Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>
              </button>
              <button class="icon-btn btn-delete-tx" data-id="${escapeHtml(t.id)}" title="Delete" aria-label="Delete transaction">
                <svg viewBox="0 0 24 24" fill="none" width="16" height="16"><path d="M4 7h16m-10 4v6m4-6v6M9 7V4h6v3m-8 0 1 13h8l1-13" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    mobile.innerHTML = state.transactions.map(t => {
      const isIncome = t.type === 'income';
      const sign = isIncome ? '+' : '-';
      const cls = isIncome ? 'tx-amount-income' : 'tx-amount-expense';
      return `
        <div class="tx-row">
          <div class="tx-icon ${isIncome ? 'tx-icon-income' : 'tx-icon-expense'}" aria-hidden="true">${isIncome ? '↓' : '↑'}</div>
          <div class="tx-info">
            <p class="tx-title">${escapeHtml(t.note || t.category)}</p>
            <p class="tx-meta">${escapeHtml(t.category)} · ${escapeHtml(t.wallet_name || '')} · ${escapeHtml(fmtDate(t.occurred_at))}</p>
          </div>
          <div class="tx-amount ${cls}">${sign}${escapeHtml(fmtMoney(t.amount, currency))}</div>
          <div class="tx-actions">
            <button class="icon-btn btn-edit-tx" data-id="${escapeHtml(t.id)}" aria-label="Edit transaction">
              <svg viewBox="0 0 24 24" fill="none" width="16" height="16"><path d="M4 20h4l10-10a2 2 0 0 0-2.8-2.8L5.2 17.2 4 20Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>
            </button>
            <button class="icon-btn btn-delete-tx" data-id="${escapeHtml(t.id)}" aria-label="Delete transaction">
              <svg viewBox="0 0 24 24" fill="none" width="16" height="16"><path d="M4 7h16m-10 4v6m4-6v6M9 7V4h6v3m-8 0 1 13h8l1-13" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </button>
          </div>
        </div>
      `;
    }).join('');
  }

  // -------------------- Render: Wallets --------------------
  function renderWalletsPage() {
    const grid = $('wallets-grid');
    if (!state.wallets.length) {
      grid.innerHTML = '<p class="empty-hint">No wallets yet. Create one to start tracking.</p>';
      return;
    }
    const cur = state.currency;
    grid.innerHTML = state.wallets.map(w => `
      <div class="wallet-card wallet-card-clickable" data-wallet-id="${escapeHtml(w.id)}" role="button" tabindex="0">
        <div class="wallet-card-top">
          <div>
            <p class="wallet-name">${escapeHtml(w.name)}</p>
            <p class="wallet-currency">${escapeHtml(w.currency || cur)}</p>
          </div>
          <div class="wallet-actions">
            <button class="icon-btn btn-edit-wallet" data-id="${escapeHtml(w.id)}" title="Edit wallet" aria-label="Edit wallet">
              <svg viewBox="0 0 24 24" fill="none" width="16" height="16"><path d="M4 20h4l10-10a2 2 0 0 0-2.8-2.8L5.2 17.2 4 20Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>
            </button>
            <button class="icon-btn btn-delete-wallet" data-id="${escapeHtml(w.id)}" title="Delete wallet" aria-label="Delete wallet">
              <svg viewBox="0 0 24 24" fill="none" width="16" height="16"><path d="M4 7h16m-10 4v6m4-6v6M9 7V4h6v3m-8 0 1 13h8l1-13" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </button>
          </div>
        </div>
        <p class="wallet-balance-label">Current balance</p>
        <p class="wallet-balance">${escapeHtml(fmtMoney(w.current_balance, w.currency || cur))}</p>
        <div class="wallet-card-foot">
          <span>Starting: ${escapeHtml(fmtMoney(w.starting_balance, w.currency || cur))}</span>
          <span class="wallet-open-hint">View transactions →</span>
        </div>
      </div>
    `).join('');
  }

  function renderDashboardWallets() {
    const el = $('dashboard-wallets');
    if (!el) return;
    const allBalance = state.wallets.reduce((sum, w) => sum + num(w.current_balance), 0);
    const cards = [
      { id: '', name: 'All wallets', balance: allBalance, currency: state.currency },
      ...state.wallets.map(w => ({
        id: w.id,
        name: w.name,
        balance: w.current_balance,
        currency: w.currency || state.currency,
      })),
    ];
    el.innerHTML = cards.map(w => `
      <button class="wallet-mini-card${w.id === state.selectedWalletId ? ' is-active' : ''}" data-wallet-id="${escapeHtml(w.id)}" type="button">
        <span class="wallet-mini-name">${escapeHtml(w.name)}</span>
        <span class="wallet-mini-balance">${escapeHtml(fmtMoney(w.balance, w.currency))}</span>
        <span class="wallet-mini-currency">${escapeHtml(w.currency)}</span>
      </button>
    `).join('');
  }

  async function openWalletDetail(walletId) {
    state.walletDetailId = walletId;
    navigateTo('wallet-detail');
    await loadWalletDetail();
  }

  async function loadWalletDetail() {
    const wallet = state.wallets.find(w => w.id === state.walletDetailId);
    const nameEl = $('wallet-detail-name');
    const balEl = $('wallet-detail-balance');
    if (!wallet) {
      if (nameEl) nameEl.textContent = 'Wallet not found';
      if (balEl) balEl.textContent = '';
      state.walletDetailTransactions = [];
      renderWalletDetailTransactions();
      return;
    }
    if (nameEl) nameEl.textContent = wallet.name;
    if (balEl) balEl.textContent = `${fmtMoney(wallet.current_balance, wallet.currency || state.currency)} available`;

    const params = new URLSearchParams();
    params.set('walletId', wallet.id);
    const cat = $('wallet-detail-category') ? $('wallet-detail-category').value : '';
    if (cat) params.set('category', cat);
    params.set('limit', '200');
    const data = await apiGet('/api/transactions?' + params.toString());
    state.walletDetailTransactions = data.transactions || [];
    renderWalletDetailCategoryFilter();
    renderWalletDetailTransactions();
  }

  function renderWalletDetailCategoryFilter() {
    const sel = $('wallet-detail-category');
    if (!sel) return;
    const current = sel.value;
    const cats = [...new Set([...state.categories, ...state.walletDetailTransactions.map(t => t.category)].filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
    const options = ['<option value="">All categories</option>']
      .concat(cats.map(c => `<option value="${escapeHtml(c)}"${c === current ? ' selected' : ''}>${escapeHtml(c)}</option>`));
    sel.innerHTML = options.join('');
    if (current && !cats.includes(current)) sel.value = '';
  }

  function renderWalletDetailTransactions() {
    const tbody = $('wallet-detail-tbody');
    const mobile = $('wallet-detail-mobile');
    if (!tbody || !mobile) return;
    const currency = (state.wallets.find(w => w.id === state.walletDetailId) || {}).currency || state.currency;
    const txs = state.walletDetailTransactions;
    if (!txs.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">No transactions for this wallet yet.</td></tr>';
      mobile.innerHTML = '<p class="empty-hint">No transactions for this wallet yet.</p>';
      return;
    }
    tbody.innerHTML = txs.map(t => {
      const isIncome = t.type === 'income';
      const sign = isIncome ? '+' : '-';
      const cls = isIncome ? 'tx-amount-income' : 'tx-amount-expense';
      return `
        <tr>
          <td>${escapeHtml(fmtDate(t.occurred_at))}</td>
          <td>${escapeHtml(t.note || '—')}</td>
          <td><span class="cat-pill">${escapeHtml(t.category)}</span></td>
          <td><span class="wallet-pill">${escapeHtml(t.wallet_name || '')}</span></td>
          <td class="align-right"><span class="tx-amount ${cls}">${sign}${escapeHtml(fmtMoney(t.amount, currency))}</span></td>
          <td class="align-right">
            <div class="tx-actions">
              <button class="icon-btn btn-edit-tx" data-id="${escapeHtml(t.id)}" title="Edit" aria-label="Edit transaction">
                <svg viewBox="0 0 24 24" fill="none" width="16" height="16"><path d="M4 20h4l10-10a2 2 0 0 0-2.8-2.8L5.2 17.2 4 20Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>
              </button>
              <button class="icon-btn btn-delete-tx" data-id="${escapeHtml(t.id)}" title="Delete" aria-label="Delete transaction">
                <svg viewBox="0 0 24 24" fill="none" width="16" height="16"><path d="M4 7h16m-10 4v6m4-6v6M9 7V4h6v3m-8 0 1 13h8l1-13" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    mobile.innerHTML = txs.map(t => {
      const isIncome = t.type === 'income';
      const sign = isIncome ? '+' : '-';
      const cls = isIncome ? 'tx-amount-income' : 'tx-amount-expense';
      return `
        <div class="tx-row">
          <div class="tx-icon ${isIncome ? 'tx-icon-income' : 'tx-icon-expense'}" aria-hidden="true">${isIncome ? '↓' : '↑'}</div>
          <div class="tx-info">
            <p class="tx-title">${escapeHtml(t.note || t.category)}</p>
            <p class="tx-meta">${escapeHtml(t.category)} · ${escapeHtml(t.wallet_name || '')} · ${escapeHtml(fmtDate(t.occurred_at))}</p>
          </div>
          <div class="tx-amount ${cls}">${sign}${escapeHtml(fmtMoney(t.amount, currency))}</div>
          <div class="tx-actions">
            <button class="icon-btn btn-edit-tx" data-id="${escapeHtml(t.id)}" aria-label="Edit transaction">
              <svg viewBox="0 0 24 24" fill="none" width="16" height="16"><path d="M4 20h4l10-10a2 2 0 0 0-2.8-2.8L5.2 17.2 4 20Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>
            </button>
            <button class="icon-btn btn-delete-tx" data-id="${escapeHtml(t.id)}" aria-label="Delete transaction">
              <svg viewBox="0 0 24 24" fill="none" width="16" height="16"><path d="M4 7h16m-10 4v6m4-6v6M9 7V4h6v3m-8 0 1 13h8l1-13" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </button>
          </div>
        </div>
      `;
    }).join('');
  }

  function num(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  // -------------------- Savings --------------------
  async function loadSavings() {
    const data = await apiGet('/api/savings');
    state.goals = data.goals || [];
    renderSavings();
  }

  function renderSavingsChart(chart, currency) {
    const c = chart || { actual: [], projected: [], target: 0, current: 0 };
    const actual = Array.isArray(c.actual) ? c.actual : [];
    const projected = Array.isArray(c.projected) ? c.projected : [];
    if (actual.length < 1 && projected.length < 2) {
      return '<div class="goal-chart-empty">Add contributions to see your savings and prediction line.</div>';
    }

    const W = 600, H = 220;
    const pad = { l: 14, r: 14, t: 14, b: 28 };
    const iw = W - pad.l - pad.r;
    const ih = H - pad.t - pad.b;

    const parseDay = (d) => new Date(String(d) + 'T00:00:00Z').getTime();
    const ptsAll = [...actual, ...projected].filter(p => p && p.d && Number.isFinite(Number(p.v)));
    const minX = Math.min(...ptsAll.map(p => parseDay(p.d)));
    const maxX = Math.max(...ptsAll.map(p => parseDay(p.d)), minX + 86400000);
    const maxY = Math.max(Number(c.target || 0), ...ptsAll.map(p => Number(p.v || 0)), 1);

    const x = (d) => pad.l + ((parseDay(d) - minX) / (maxX - minX || 1)) * iw;
    const y = (v) => pad.t + ih - (Math.max(0, Number(v || 0)) / (maxY || 1)) * ih;
    const line = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'} ${x(p.d).toFixed(1)} ${y(p.v).toFixed(1)}`).join(' ');
    const area = (pts) => {
      if (!pts.length) return '';
      const first = pts[0], last = pts[pts.length - 1];
      return `${line(pts)} L ${x(last.d).toFixed(1)} ${(pad.t + ih).toFixed(1)} L ${x(first.d).toFixed(1)} ${(pad.t + ih).toFixed(1)} Z`;
    };

    const targetY = y(c.target || maxY);
    const lastActual = actual[actual.length - 1];
    const lastProj = projected[projected.length - 1];
    const labels = [];
    if (actual.length) labels.push({ d: actual[0].d, anchor: 'start' });
    if (lastProj && lastProj.d) labels.push({ d: lastProj.d, anchor: 'end' });
    else if (lastActual && lastActual.d && actual.length > 1) labels.push({ d: lastActual.d, anchor: 'end' });

    const labelSvg = labels.map((l, idx) => {
      const lx = Math.min(W - pad.r, Math.max(pad.l, x(l.d)));
      return `<text x="${lx.toFixed(1)}" y="${(H - 6).toFixed(1)}" text-anchor="${l.anchor}" class="goal-chart-label">${escapeHtml(fmtDate(l.d))}</text>`;
    }).join('');

    return `
      <div class="goal-chart-wrap">
        <div class="goal-chart-legend">
          <span><i class="goal-dot goal-dot-actual"></i>Saved</span>
          <span><i class="goal-dot goal-dot-proj"></i>Prediction</span>
          <span><i class="goal-dot goal-dot-target"></i>Target</span>
        </div>
        <svg class="goal-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Savings prediction chart">
          <line x1="${pad.l}" y1="${targetY.toFixed(1)}" x2="${(W - pad.r).toFixed(1)}" y2="${targetY.toFixed(1)}" class="goal-line-target" />
          ${projected.length ? `<path d="${area(projected)}" class="goal-area-proj"></path>` : ''}
          ${projected.length ? `<path d="${line(projected)}" class="goal-line-proj"></path>` : ''}
          ${actual.length ? `<path d="${area(actual)}" class="goal-area-actual"></path>` : ''}
          ${actual.length ? `<path d="${line(actual)}" class="goal-line-actual"></path>` : ''}
          ${lastActual ? `<circle cx="${x(lastActual.d).toFixed(1)}" cy="${y(lastActual.v).toFixed(1)}" r="3.5" class="goal-point-actual"></circle>` : ''}
          ${lastProj ? `<circle cx="${x(lastProj.d).toFixed(1)}" cy="${y(lastProj.v).toFixed(1)}" r="3.5" class="goal-point-proj"></circle>` : ''}
          ${labelSvg}
        </svg>
        <div class="goal-chart-meta">
          <span>${escapeHtml(fmtMoney(c.current || 0, currency))} saved</span>
          <span>Target ${escapeHtml(fmtMoney(c.target || 0, currency))}</span>
        </div>
      </div>
    `;
  }

  function renderSavings() {
    const grid = $('savings-grid');
    if (!grid) return;
    if (!state.goals.length) {
      grid.innerHTML = '<p class="empty-hint">No savings goals yet. Set a target to start tracking your pace.</p>';
      return;
    }
    grid.innerHTML = state.goals.map(g => {
      const cur = g.currency || state.currency;
      const pct = g.target_amount > 0 ? Math.min(100, Math.round((g.current_amount / g.target_amount) * 100)) : 0;
      const f = g.forecast || {};
      const rawMsg = String(f.message || '');
      const message = f.status === 'completed'
        ? `Target reached!${f.completed_at ? ' Completed on ' + escapeHtml(fmtDateLong(f.completed_at)) + '.' : ''}`
        : (f.eta ? escapeHtml(rawMsg.replace(/\son \d{4}-\d{2}-\d{2}\b/, ' on ' + fmtDateLong(f.eta))) : escapeHtml(rawMsg || 'Add money to estimate when you will reach this target.'));
      const contribs = (g.contributions || []).slice(0, 5);
      const contribHtml = contribs.length
        ? contribs.map(c => `
            <div class="goal-contrib-row">
              <span>${escapeHtml(fmtDate(c.occurred_at))}${c.wallet_name ? ' · ' + escapeHtml(c.wallet_name) : ' · Outside wallet'}${c.note ? ' · ' + escapeHtml(c.note) : ''}</span>
              <span class="goal-contrib-amount">+${escapeHtml(fmtMoney(c.amount, cur))}
                <button type="button" class="icon-btn btn-delete-contrib" data-id="${escapeHtml(c.id)}" title="Remove contribution" aria-label="Remove contribution" style="width:24px;height:24px;margin-left:6px">
                  <svg viewBox="0 0 24 24" fill="none" width="13" height="13"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
                </button>
              </span>
            </div>
          `).join('')
        : '<p class="empty-hint" style="font-size:12px">No contributions yet.</p>';

      return `
        <div class="goal-card">
          <div class="goal-card-top">
            <div>
              <p class="goal-name">${escapeHtml(g.name)}</p>
              <p class="goal-date">${g.target_date ? 'Target date: ' + escapeHtml(fmtDateLong(g.target_date)) : 'No deadline set'}</p>
            </div>
            <div class="goal-actions">
              <button class="icon-btn btn-edit-goal" data-id="${escapeHtml(g.id)}" title="Edit goal" aria-label="Edit goal">
                <svg viewBox="0 0 24 24" fill="none" width="16" height="16"><path d="M4 20h4l10-10a2 2 0 0 0-2.8-2.8L5.2 17.2 4 20Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>
              </button>
              <button class="icon-btn btn-delete-goal" data-id="${escapeHtml(g.id)}" title="Delete goal" aria-label="Delete goal">
                <svg viewBox="0 0 24 24" fill="none" width="16" height="16"><path d="M4 7h16m-10 4v6m4-6v6M9 7V4h6v3m-8 0 1 13h8l1-13" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </button>
            </div>
          </div>
          <div class="goal-amounts">
            <span class="goal-current">${escapeHtml(fmtMoney(g.current_amount, cur))}</span>
            <span class="goal-target">of ${escapeHtml(fmtMoney(g.target_amount, cur))}</span>
          </div>
          <div>
            <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
            <p class="goal-pct">${pct}% complete</p>
          </div>
          ${renderSavingsChart(g.chart, cur)}
          <div class="goal-forecast">
            <p class="goal-forecast-title">Estimated completion</p>
            <p class="goal-forecast-text">${message}</p>
          </div>
          <div class="goal-stats">
            <span>Last ${f.count || 0} contribution(s)</span>
            <span>Avg: ${f.avg_amount ? escapeHtml(fmtMoney(f.avg_amount, cur)) : '—'}</span>
            <span>Pace: ${f.pace_per_week ? escapeHtml(fmtMoney(f.pace_per_week, cur)) + '/week' : '—'}</span>
          </div>
          <div class="goal-contribs">
            <p class="goal-contribs-title">Recent savings</p>
            ${contribHtml}
          </div>
          <div class="goal-card-foot">
            <button type="button" class="btn btn-primary btn-sm btn-add-contrib" data-id="${escapeHtml(g.id)}">Add money</button>
          </div>
        </div>
      `;
    }).join('');
  }

  function closeModal(id) { $(id).classList.add('hidden'); }

  function shiftDate(base, offset) {
    const d = base ? new Date(base) : new Date();
    const out = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0, 0);
    const m = String(offset || '').match(/^(\d+)([wm])$/);
    if (!m) return out;
    const n = Number(m[1]);
    if (m[2] === 'w') out.setDate(out.getDate() + (n * 7));
    if (m[2] === 'm') out.setMonth(out.getMonth() + n);
    return out;
  }

  function dateInputValue(d) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function openGoalModal(goal) {
    $('goal-error').textContent = '';
    if (goal) {
      $('goal-modal-title').textContent = 'Edit savings goal';
      $('goal-id').value = goal.id;
      $('goal-name').value = goal.name;
      $('goal-target').value = goal.target_amount;
      $('goal-date').value = goal.target_date ? String(goal.target_date).slice(0, 10) : '';
    } else {
      $('goal-modal-title').textContent = 'New savings goal';
      $('goal-id').value = '';
      $('goal-name').value = '';
      $('goal-target').value = '';
      $('goal-date').value = '';
    }
    $('goal-modal').classList.remove('hidden');
  }

  async function handleGoalSubmit(e) {
    e.preventDefault();
    const id = $('goal-id').value;
    const body = {
      name: $('goal-name').value.trim(),
      target_amount: Number($('goal-target').value),
      target_date: $('goal-date').value || null,
    };
    if (!body.name || !Number.isFinite(body.target_amount) || body.target_amount <= 0) {
      $('goal-error').textContent = 'Enter a name and a positive target amount.';
      return;
    }
    $('goal-error').textContent = '';
    try {
      if (id) await apiPatch('/api/savings/' + encodeURIComponent(id), body);
      else await apiPost('/api/savings', body);
      closeModal('goal-modal');
      await loadSavings();
      toast(id ? 'Goal updated.' : 'Savings goal created.');
    } catch (err) {
      $('goal-error').textContent = err.message;
    }
  }

  async function handleDeleteGoal(id) {
    if (!confirm('Delete this savings goal and its contribution history? Wallet balances will not be reversed.')) return;
    try {
      await apiDelete('/api/savings/' + encodeURIComponent(id));
      await loadSavings();
      toast('Goal deleted.');
    } catch (err) { toast(err.message, 'error'); }
  }

  function openContribModal(goalId) {
    const goal = state.goals.find(g => g.id === goalId);
    if (!goal) return;
    $('contrib-error').textContent = '';
    $('contrib-goal-id').value = goal.id;
    $('contrib-goal-name').textContent = 'Goal: ' + goal.name;
    $('contrib-amount').value = '';
    $('contrib-note').value = '';
    $('contrib-date').value = toLocalInputValue(new Date().toISOString());
    $('contrib-wallet').innerHTML = '<option value="">Outside wallet (no wallet deducted)</option>' +
      state.wallets.map(w => `<option value="${escapeHtml(w.id)}">${escapeHtml(w.name)} (${escapeHtml(w.currency || state.currency)})</option>`).join('');
    $('contrib-modal').classList.remove('hidden');
  }

  async function handleContribSubmit(e) {
    e.preventDefault();
    const goalId = $('contrib-goal-id').value;
    const amount = Number($('contrib-amount').value);
    if (!goalId || !Number.isFinite(amount) || amount <= 0) {
      $('contrib-error').textContent = 'Enter a positive amount.';
      return;
    }
    const body = {
      amount,
      wallet_id: $('contrib-wallet').value || null,
      note: $('contrib-note').value.trim(),
      occurred_at: $('contrib-date').value ? new Date($('contrib-date').value).toISOString() : new Date().toISOString(),
    };
    $('contrib-error').textContent = '';
    try {
      await apiPost('/api/savings/' + encodeURIComponent(goalId) + '/contributions', body);
      closeModal('contrib-modal');
      await loadAll();
      toast('Added to savings.');
    } catch (err) {
      $('contrib-error').textContent = err.message;
    }
  }

  async function handleDeleteContrib(id) {
    if (!confirm('Remove this savings contribution? Any linked wallet deduction will be reversed.')) return;
    try {
      await apiDelete('/api/savings/contributions/' + encodeURIComponent(id));
      await loadAll();
      toast('Contribution removed.');
    } catch (err) { toast(err.message, 'error'); }
  }

  // -------------------- Wallet modal --------------------
  function openWalletModal(wallet) {
    $('wallet-error').textContent = '';
    if (wallet) {
      $('wallet-modal-title').textContent = 'Edit wallet';
      $('wallet-id').value = wallet.id;
      $('wallet-name').value = wallet.name;
      $('wallet-currency').value = wallet.currency || state.currency;
      $('wallet-balance').value = Number(wallet.current_balance || 0).toFixed(2);
      $('wallet-save-btn').textContent = 'Save changes';
    } else {
      $('wallet-modal-title').textContent = 'New wallet';
      $('wallet-id').value = '';
      $('wallet-name').value = '';
      $('wallet-currency').value = state.currency;
      $('wallet-balance').value = '0';
      $('wallet-save-btn').textContent = 'Save wallet';
    }
    $('wallet-modal').classList.remove('hidden');
    setTimeout(() => $('wallet-name').focus(), 50);
  }

  function closeWalletModal() {
    $('wallet-modal').classList.add('hidden');
  }

  async function handleWalletSubmit(e) {
    e.preventDefault();
    const id = $('wallet-id').value;
    const name = $('wallet-name').value.trim();
    const currency = $('wallet-currency').value.trim().toUpperCase() || state.currency;
    const balance = Number($('wallet-balance').value || 0);
    const err = $('wallet-error');
    err.textContent = '';
    if (!name) { err.textContent = 'Wallet name is required.'; return; }
    if (!Number.isFinite(balance)) { err.textContent = 'Enter a valid balance.'; return; }
    const btn = $('wallet-save-btn');
    btn.disabled = true;
    try {
      if (id) {
        await apiPatch('/api/wallets/' + encodeURIComponent(id), { name, currency, current_balance: balance });
        toast('Wallet updated.');
      } else {
        await apiPost('/api/wallets', { name, currency, starting_balance: balance, current_balance: balance });
        toast('Wallet created.');
      }
      closeWalletModal();
      await loadWallets();
      await loadDashboard();
    } catch (err2) {
      err.textContent = err2.message;
    } finally {
      btn.disabled = false;
    }
  }

  async function handleDeleteWallet(id) {
    const w = state.wallets.find(x => x.id === id);
    if (!w) return;
    if (!confirm(`Delete "${w.name}" and all its transactions? This cannot be undone.`)) return;
    try {
      await apiDelete('/api/wallets/' + encodeURIComponent(id));
      if (state.selectedWalletId === id) {
        state.selectedWalletId = '';
        localStorage.removeItem('st_wallet_filter');
      }
      toast('Wallet deleted.');
      await loadAll();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  // -------------------- Manual transaction --------------------
  function setManualType(type) {
    $('tx-type').value = type;
    $$('#tx-type-seg .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.value === type));
    syncTxPaymentWalletRow();
  }

  function setDefaultTxDate() {
    if (!$('tx-date').value) $('tx-date').value = toLocalInputValue();
  }

  async function handleManualSubmit(e) {
    e.preventDefault();
    const err = $('manual-error');
    err.textContent = '';
    const type = $('tx-type').value;
    const amount = Number($('tx-amount').value);
    const category = $('tx-category').value.trim();
    const wallet_id = $('tx-wallet').value;
    const dateVal = $('tx-date').value;
    const note = $('tx-note').value.trim();
    if (!Number.isFinite(amount) || amount <= 0) { err.textContent = 'Enter a positive amount.'; return; }
    if (!category) { err.textContent = 'Category is required.'; return; }
    if (!wallet_id) { err.textContent = 'Choose a wallet/card (create one first if needed).'; return; }

    const btn = $('manual-submit-btn');
    btn.disabled = true;
    try {
      if (wallet_id.startsWith('cc:')) {
        const cardId = wallet_id.slice(3);
        const kind = type === 'income' ? 'payment' : 'charge';
        const sourceWallet = (kind === 'payment' && $('tx-source-wallet')) ? ($('tx-source-wallet').value || null) : null;
        await apiPost('/api/credit-cards/' + encodeURIComponent(cardId) + '/entries', {
          kind,
          amount,
          wallet_id: sourceWallet,
          note: note ? `${category} — ${note}` : category,
          occurred_at: dateVal ? new Date(dateVal).toISOString() : undefined,
        });
        toast(kind === 'charge' ? 'Credit card charge saved.' : (sourceWallet ? 'Credit card payment saved (wallet deducted).' : 'Credit card payment saved.'));
      } else {
        await apiPost('/api/transactions', {
          type, amount, category, wallet_id, note,
          occurred_at: dateVal ? new Date(dateVal).toISOString() : undefined,
          source: 'manual',
        });
        toast(type === 'income' ? 'Income saved.' : 'Expense saved.');
      }
      $('tx-amount').value = '';
      $('tx-note').value = '';
      await loadAll();
      setDefaultTxDate();
    } catch (err2) {
      err.textContent = err2.message;
    } finally {
      btn.disabled = false;
    }
  }

  async function handleDeleteTransaction(id) {
    if (!confirm('Delete this transaction? The wallet balance will be restored. If this was a savings contribution, that savings entry will be reversed too.')) return;
    try {
      const data = await apiDelete('/api/transactions/' + encodeURIComponent(id));
      await loadAll();
      if (state.currentPage === 'wallet-detail') await loadWalletDetail();
      toast(data && data.savings_reversed ? 'Transaction deleted and savings updated.' : 'Transaction deleted and wallet restored.');
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function setEditTxType(type) {
    const t = type === 'income' ? 'income' : 'expense';
    $('edit-tx-type').value = t;
    $$('#edit-tx-type-seg .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.value === t));
  }

  async function openTxEditModal(id) {
    const err = $('edit-tx-error');
    err.textContent = '';
    try {
      const data = await apiGet('/api/transactions/' + encodeURIComponent(id));
      const t = data.transaction;
      $('edit-tx-id').value = t.id;
      setEditTxType(t.type);
      $('edit-tx-amount').value = t.amount;
      $('edit-tx-category').value = t.category || '';
      $('edit-tx-wallet').innerHTML = state.wallets.map(w =>
        `<option value="${escapeHtml(w.id)}">${escapeHtml(w.name)} (${escapeHtml(w.currency || state.currency)})</option>`
      ).join('');
      $('edit-tx-wallet').value = t.wallet_id;
      $('edit-tx-date').value = toLocalInputValue(t.occurred_at);
      $('edit-tx-note').value = t.note || '';
      $('tx-edit-modal').classList.remove('hidden');
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  async function handleEditTxSubmit(e) {
    e.preventDefault();
    const err = $('edit-tx-error');
    err.textContent = '';
    const id = $('edit-tx-id').value;
    const amount = Number($('edit-tx-amount').value);
    const category = $('edit-tx-category').value.trim();
    const wallet_id = $('edit-tx-wallet').value;
    const dateVal = $('edit-tx-date').value;
    if (!Number.isFinite(amount) || amount <= 0) { err.textContent = 'Enter a positive amount.'; return; }
    if (!category) { err.textContent = 'Category is required.'; return; }
    if (!wallet_id) { err.textContent = 'Choose a wallet.'; return; }

    const btn = $('edit-tx-save-btn');
    btn.disabled = true;
    try {
      await apiPatch('/api/transactions/' + encodeURIComponent(id), {
        type: $('edit-tx-type').value,
        amount,
        category,
        wallet_id,
        note: $('edit-tx-note').value.trim(),
        occurred_at: dateVal ? new Date(dateVal).toISOString() : undefined,
      });
      closeModal('tx-edit-modal');
      await loadAll();
      if (state.currentPage === 'wallet-detail') await loadWalletDetail();
      toast('Transaction updated and wallet balance adjusted.');
    } catch (e2) {
      err.textContent = e2.message;
    } finally {
      btn.disabled = false;
    }
  }

  // -------------------- Chat / AI --------------------
  function appendChat(text, who = 'bot') {
    const wrap = document.createElement('div');
    wrap.className = 'chat-msg chat-msg-' + who;
    const bubble = document.createElement('div');
    bubble.className = 'chat-bubble';
    bubble.innerHTML = text; // caller escapes; parse cards are built with escaped values
    wrap.appendChild(bubble);
    $('chat-messages').appendChild(wrap);
    $('chat-messages').scrollTop = $('chat-messages').scrollHeight;
    return bubble;
  }

  function parseCardHtml(p) {
    const cur = state.currency;
    const isCard = String(p.wallet_id || '').startsWith('cc:');
    const wallet = p.wallet_name || 'Not specified';
    const amount = p.amount != null ? fmtMoney(p.amount, cur) : 'Not found';
    const review = p.needs_review
      ? `<p class="parse-note">Needs review: ${!p.amount ? 'amount could not be read. ' : ''}${!p.wallet_id ? 'wallet/card not matched. ' : ''}${(p.confidence < (isCard ? 0.55 : 0.6)) ? 'low confidence.' : ''}</p>`
      : '';
    const actionLabel = isCard ? (p.type === 'income' ? 'Save card payment' : 'Save card charge') : 'Save transaction';
    return `
      <div class="parse-card">
        <p class="parse-title">${isCard ? 'Parsed credit card action' : 'Parsed transaction'}</p>
        <div class="parse-grid">
          <div class="parse-field"><span class="parse-label">Type</span><span class="parse-value">${escapeHtml(isCard ? (p.type === 'income' ? 'Credit card payment' : 'Credit card charge') : (p.type === 'income' ? 'Income' : 'Expense'))}</span></div>
          <div class="parse-field"><span class="parse-label">Amount</span><span class="parse-value">${escapeHtml(amount)}</span></div>
          <div class="parse-field"><span class="parse-label">Category</span><span class="parse-value">${escapeHtml(p.category)}</span></div>
          <div class="parse-field"><span class="parse-label">${isCard ? 'Credit card' : 'Wallet'}</span><span class="parse-value">${escapeHtml(wallet)}</span></div>
          <div class="parse-field" style="grid-column:1 / -1"><span class="parse-label">Note</span><span class="parse-value">${escapeHtml(p.note || '—')}</span></div>
          <div class="parse-field" style="grid-column:1 / -1"><span class="parse-label">Date</span><span class="parse-value">${escapeHtml(fmtDateTime(p.occurredAt))}</span></div>
        </div>
        ${review}
        <div class="parse-actions">
          <button class="btn btn-primary btn-sm parse-save" data-wallet-id="${escapeHtml(p.wallet_id || '')}">${escapeHtml(actionLabel)}</button>
          <button class="btn btn-ghost btn-sm parse-edit">Edit manually</button>
        </div>
      </div>
    `;
  }

  function inferAmountFromMessage(message) {
    const s = String(message || '');
    // prefer patterns like 500, 500.50, php 500, 1,200.00
    const m = s.match(/(?:php|₱)?\s*([0-9]+(?:,[0-9]{3})*(?:\.[0-9]{1,2})?)/i);
    if (!m) return null;
    const n = Number(String(m[1]).replace(/,/g, ''));
    return (Number.isFinite(n) && n > 0) ? Math.round(n * 100) / 100 : null;
  }

  function inferCreditCardFromMessage(message, parsed) {
    const cards = (state.creditCards && state.creditCards.cards) || [];
    if (!cards.length) return null;
    const msg = String(message || '').toLowerCase();
    const cardIntent = /(credit\s*card|\bcard payment\b|\bpay\b.*\bcard\b|\bcard\b.*\bpay\b|\bbayad\b.*\bcard\b|\bcc\b|\bvisa\b|\bmastercard\b|\bamex\b)/.test(msg);
    let card = null;
    // match by parsed wallet_name
    const name = String((parsed && (parsed.wallet_name || parsed.walletName)) || '').toLowerCase().trim();
    if (name) {
      card = cards.find(c => c.name.toLowerCase() === name)
        || cards.find(c => c.name.toLowerCase().includes(name) || name.includes(c.name.toLowerCase()));
    }
    if (!card) {
      card = cards.find(c => msg.includes(c.name.toLowerCase()));
    }
    if (!card && cardIntent && cards.length === 1) card = cards[0];
    if (!card) return null;

    const amount = (parsed && parsed.amount != null && Number.isFinite(Number(parsed.amount)) && Number(parsed.amount) > 0)
      ? Number(parsed.amount)
      : inferAmountFromMessage(message);
    const isPayment = /(pay|paid|bayad|payment|settle|bayaran)/.test(msg);
    const isCharge = /(charge|spent|spend|purchase|bili|gastos|use|used|swipe)/.test(msg);
    const type = (parsed && parsed.type === 'income') || (isPayment && !isCharge) ? 'income' : 'expense';
    return {
      ...parsed,
      amount,
      type,
      wallet_id: 'cc:' + card.id,
      wallet_name: card.name,
      wallet_match: parsed && parsed.wallet_match && parsed.wallet_match !== 'missing' && parsed.wallet_match !== 'not_found' ? parsed.wallet_match : 'inferred',
      target_kind: 'credit_card',
      category: parsed?.category || (type === 'income' ? 'Payment' : 'Other'),
      note: parsed?.note || (type === 'income' ? `Payment for ${card.name}` : `Charge on ${card.name}`),
      occurredAt: parsed?.occurredAt || new Date().toISOString(),
      confidence: Math.max(Number(parsed?.confidence || 0), 0.8),
      needs_review: !amount,
      auto_apply: !!amount,
    };
  }

  async function handleChatSend() {
    const input = $('chat-input');
    const message = input.value.trim();
    if (!message) return;
    appendChat(escapeHtml(message), 'user');
    input.value = '';
    const thinking = appendChat('<em>Parsing your message...</em>', 'bot');

    try {
      const data = await apiPost('/api/ai/parse', { message });
      let p = data.parsed;
      // Client-side fallback so card payments work even if API is older / didn't match.
      if (!(String(p.wallet_id || '').startsWith('cc:'))) {
        const inferred = inferCreditCardFromMessage(message, p);
        if (inferred) p = inferred;
      }
      state.pendingParse = { ...p, raw_message: message };
      const isCard = String(p.wallet_id || '').startsWith('cc:');
      // Auto-save card actions and wallet expenses right away (no confirmation).
      const shouldAutoApplyCard = isCard && !!p.amount;
      const shouldAutoApplyWalletExpense = !isCard && p.type === 'expense' && !!p.amount && !!p.wallet_id;

      if (shouldAutoApplyCard) {
        const kind = p.type === 'income' ? 'payment' : 'charge';
        thinking.innerHTML = `Read as <strong>${escapeHtml(kind === 'payment' ? 'credit card payment' : 'credit card charge')}</strong> of <strong>${escapeHtml(fmtMoney(p.amount, state.currency))}</strong> for <strong>${escapeHtml(p.wallet_name || 'credit card')}</strong>. Saving...`;
        try {
          await saveParsed(state.pendingParse, { silent: true });
          thinking.innerHTML = `Saved <strong>${escapeHtml(kind === 'payment' ? 'credit card payment' : 'credit card charge')}</strong>: <strong>${escapeHtml(fmtMoney(p.amount, state.currency))}</strong> · <strong>${escapeHtml(p.wallet_name || 'credit card')}</strong>${p.note ? ` · ${escapeHtml(p.note)}` : ''}.`;
        } catch (saveErr) {
          thinking.innerHTML = `Could not save credit card action: <span style="color:#c4584a">${escapeHtml(saveErr.message)}</span>`;
          $('chat-messages').insertAdjacentHTML('beforeend', parseCardHtml(p));
          const card = $$('.parse-card').pop();
          if (card) {
            const saveBtn = card.querySelector('.parse-save');
            if (saveBtn) saveBtn.addEventListener('click', () => saveParsed(state.pendingParse));
            const editBtn = card.querySelector('.parse-edit');
            if (editBtn) editBtn.addEventListener('click', () => { navigateTo('add'); fillManualFromParsed(state.pendingParse); });
          }
        }
        populateTxWalletSelect();
        return;
      }

      if (shouldAutoApplyWalletExpense) {
        thinking.innerHTML = `Read as <strong>Expense</strong> of <strong>${escapeHtml(fmtMoney(p.amount, state.currency))}</strong> in <strong>${escapeHtml(p.category || 'Other')}</strong>${p.wallet_name ? ` from <strong>${escapeHtml(p.wallet_name)}</strong>` : ''}. Saving...`;
        try {
          await saveParsed(state.pendingParse, { silent: true });
          thinking.innerHTML = `Saved <strong>Expense</strong>: <strong>${escapeHtml(fmtMoney(p.amount, state.currency))}</strong> · <strong>${escapeHtml(p.category || 'Other')}</strong>${p.wallet_name ? ` · ${escapeHtml(p.wallet_name)}` : ''}${p.note ? ` · ${escapeHtml(p.note)}` : ''}.`;
        } catch (saveErr) {
          thinking.innerHTML = `Could not save expense: <span style="color:#c4584a">${escapeHtml(saveErr.message)}</span>`;
          $('chat-messages').insertAdjacentHTML('beforeend', parseCardHtml(p));
          const card = $$('.parse-card').pop();
          if (card) {
            const saveBtn = card.querySelector('.parse-save');
            if (saveBtn) saveBtn.addEventListener('click', () => saveParsed(state.pendingParse));
            const editBtn = card.querySelector('.parse-edit');
            if (editBtn) editBtn.addEventListener('click', () => { navigateTo('add'); fillManualFromParsed(state.pendingParse); });
          }
        }
        populateTxWalletSelect();
        return;
      }

      // If it's clearly a card message but missing amount, guide user (don't dead-end).
      if (isCard && !p.amount) {
        thinking.innerHTML = `I detected a credit card action for <strong>${escapeHtml(p.wallet_name || 'your card')}</strong>, but I couldn't read the amount. Send it like: <em>pay 500 ${escapeHtml(p.wallet_name || 'Visa')}</em> or <em>charge 200 ${escapeHtml(p.wallet_name || 'Visa')}</em>.`;
        populateTxWalletSelect();
        return;
      }

      // replace thinking with result summary + card
      const note = p.needs_review ? ' <span class="parse-note">(needs review)</span>' : '';
      thinking.innerHTML = `I read this as: <strong>${escapeHtml(p.type === 'income' ? 'Income' : 'Expense')}</strong> of <strong>${escapeHtml(fmtMoney(p.amount, state.currency))}</strong>${p.amount ? '' : ' (amount missing)'} in <strong>${escapeHtml(p.category)}</strong>${note}`;
      $('chat-messages').insertAdjacentHTML('beforeend', parseCardHtml(p));
      // attach handlers
      const card = $$('.parse-card').pop();
      if (card) {
        const saveBtn = card.querySelector('.parse-save');
        if (saveBtn) saveBtn.addEventListener('click', () => saveParsed(state.pendingParse));
        const editBtn = card.querySelector('.parse-edit');
        if (editBtn) editBtn.addEventListener('click', () => {
          navigateTo('add');
          // manual form is on same page; fill it
          fillManualFromParsed(state.pendingParse);
        });
      }
      // enable manual wallet if needed
      populateTxWalletSelect();
    } catch (err) {
      thinking.innerHTML = `<span style="color:#c4584a">${escapeHtml(err.message)}</span>`;
      appendChat('You can use the manual form on this page instead.');
      toast(err.message, 'error');
    }
  }

  async function saveParsed(p, opts = {}) {
    const silent = !!opts.silent;
    if (!p || !p.wallet_id || !p.amount) {
      const msg = 'This parse needs review. Use "Edit manually" to complete it.';
      if (!silent) toast(msg, 'error');
      throw new Error(msg);
    }
    try {
      if (String(p.wallet_id).startsWith('cc:')) {
        const cardId = String(p.wallet_id).slice(3);
        const kind = p.type === 'income' ? 'payment' : 'charge';
        await apiPost('/api/credit-cards/' + encodeURIComponent(cardId) + '/entries', {
          kind, amount: p.amount, wallet_id: null,
          category: p.category || (kind === 'payment' ? 'Payment' : 'Other'),
          note: p.note ? `${p.category || 'Card'} — ${p.note}` : (p.category || 'Card entry'),
          occurred_at: p.occurredAt,
        });
        if (!silent) toast(kind === 'charge' ? 'Credit card charge saved.' : 'Credit card payment saved.');
      } else {
        await apiPost('/api/transactions', {
          type: p.type, amount: p.amount, category: p.category, wallet_id: p.wallet_id,
          note: p.note, occurred_at: p.occurredAt, source: 'ai', raw_message: p.raw_message,
        });
        if (!silent) toast('Transaction saved from chat.');
      }
      state.pendingParse = null;
      $$('.parse-save').forEach(b => { b.disabled = true; b.textContent = 'Saved'; });
      await loadAll();
    } catch (err) {
      if (!silent) toast(err.message, 'error');
      throw err;
    }
  }

  function expandManualForm() {
    const manualWrap = $('manual-form-wrap');
    const manualToggle = $('manual-toggle-btn');
    if (manualWrap) manualWrap.classList.remove('hidden');
    if (manualToggle) manualToggle.setAttribute('aria-expanded', 'true');
    const lbl = $('manual-toggle-label');
    if (lbl) lbl.textContent = 'Hide manual entry';
  }

  function fillManualFromParsed(p) {
    expandManualForm();
    $('tx-type').value = p.type || 'expense';
    setManualType(p.type || 'expense');
    $('tx-amount').value = p.amount || '';
    $('tx-category').value = p.category || '';
    $('tx-note').value = p.note || '';
    $('tx-date').value = toLocalInputValue(p.occurredAt);
    if (p.wallet_id) {
      const isCard = String(p.wallet_id).startsWith('cc:');
      const exists = isCard
        ? (state.creditCards.cards || []).some(c => 'cc:' + c.id === p.wallet_id)
        : state.wallets.some(w => w.id === p.wallet_id);
      if (exists) {
        $('tx-wallet').value = p.wallet_id;
        syncTxPaymentWalletRow();
      }
    }
    $('tx-amount').focus();
    toast('Parsed values loaded into the manual form.');
  }

  // -------------------- Financing --------------------
  async function loadFinancing() {
    const [fin, cc] = await Promise.all([apiGet('/api/financing'), apiGet('/api/credit-cards').catch(() => ({ cards: [], entries: [] }))]);
    state.financing = { records: fin.records || [], payments: fin.payments || [] };
    state.creditCards = { cards: cc.cards || [], entries: cc.entries || [] };
    renderFinancing();
    populateTxWalletSelect();
  }

  function populateFinanceWalletSelect(id, preferred) {
    const sel = $(id);
    if (!sel) return;
    sel.innerHTML = '<option value="">No wallet (no balance change)</option>' +
      state.wallets.map(w => `<option value="${escapeHtml(w.id)}">${escapeHtml(w.name)} (${escapeHtml(w.currency || state.currency)})</option>`).join('');
    sel.value = (preferred && state.wallets.some(w => w.id === preferred)) ? preferred : '';
  }

  function renderFinancing() {
    const records = state.financing.records || [];
    const payments = state.financing.payments || [];
    const cc = state.creditCards || { cards: [], entries: [] };
    const remainingOf = (r) => Math.max(0, num(r.amount, 0) - num(r.settled_amount, 0));
    const lent = records.filter(r => r.kind === 'lending').reduce((s, r) => s + remainingOf(r), 0);
    const owed = records.filter(r => r.kind === 'debt').reduce((s, r) => s + remainingOf(r), 0);
    const ccUsed = (cc.cards || []).reduce((s, c) => s + num(c.used_amount, 0), 0);
    const ccAvail = (cc.cards || []).reduce((s, c) => s + num(c.available_amount, 0), 0);
    const openCount = records.filter(r => remainingOf(r) > 0.005).length;
    const ccCharges = (cc.entries || []).filter(e => e.kind === 'charge');
    const ccTotalSpent = ccCharges.reduce((s,e)=>s + num(e.amount,0), 0);

    const summary = $('finance-summary');
    if (summary) {
      summary.classList.toggle('finance-summary-credit', state.financingKind === 'credit');
      if (state.financingKind === 'credit') {
        // Same pie design/size as the home dashboard, broken down by category or by card.
        const cards = cc.cards || [];
        const knownCategories = allCategoryOptions();
        const deriveCategory = (e) => {
          const cat = String(e.category || '').trim();
          if (cat && cat !== 'Other') return cat;
          const note = String(e.note || '').toLowerCase();
          const match = knownCategories.find(c => note.startsWith(c.toLowerCase() + ' — ') || note.startsWith(c.toLowerCase() + ' - '));
          return match || 'Other';
        };
        const selectedCard = state.ccPieCard && cards.some(c => c.id === state.ccPieCard) ? state.ccPieCard : '';
        if (state.ccPieCard !== selectedCard) state.ccPieCard = selectedCard;
        const selectedCardName = selectedCard ? (cards.find(c => c.id === selectedCard) || {}).name : '';
        const scopedCharges = ccCharges.filter(e => !selectedCard || e.card_id === selectedCard);
        const scopedTotal = scopedCharges.reduce((s, e) => s + num(e.amount, 0), 0);
        const mode = state.ccPieMode === 'card' ? 'card' : 'category';

        let groups = [];
        let subOf = null;
        if (mode === 'card') {
          groups = cards.map((c, i) => {
            const entries = ccCharges.filter(e => e.card_id === c.id);
            return {
              key: c.id, label: c.name,
              total: entries.reduce((s, e) => s + num(e.amount, 0), 0),
              color: chartColor(c.name, i), entries,
            };
          }).filter(x => x.total > 0);
          subOf = (g) => {
            const byCat = new Map();
            for (const e of g.entries) {
              const cat = deriveCategory(e);
              byCat.set(cat, (byCat.get(cat) || 0) + num(e.amount, 0));
            }
            return [...byCat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4)
              .map(([cat, amt]) => `${cat} ${fmtMoney(amt, state.currency)}`).join(' · ');
          };
        } else {
          const byCat = new Map();
          for (const e of scopedCharges) {
            const cat = deriveCategory(e);
            byCat.set(cat, (byCat.get(cat) || 0) + num(e.amount, 0));
          }
          groups = [...byCat.entries()].map(([label, total], i) => ({
            key: label, label, total, color: chartColor(label, i),
          })).sort((a, b) => b.total - a.total);
        }

        const pieTotal = mode === 'card' ? ccTotalSpent : scopedTotal;
        let acc = 0;
        const stops = groups.map(x => {
          const start = (acc / Math.max(pieTotal, 1)) * 360;
          acc += x.total;
          const end = (acc / Math.max(pieTotal, 1)) * 360;
          return { ...x, start, end, pct: pieTotal ? (x.total / pieTotal) * 100 : 0 };
        });
        const gradient = stops.length
          ? stops.map(s => `${s.color} ${s.start}deg ${s.end}deg`).join(', ')
          : `${cssVar('--chart-empty', '#D2D5CE')} 0deg 360deg`;
        const legendHtml = stops.length
          ? stops.map(s => `
              <div class="cc-legend-group">
                <div class="legend-item">
                  <span class="legend-dot" style="background:${s.color}"></span>
                  <span class="legend-name" title="${escapeHtml(s.label)}">${escapeHtml(s.label)}</span>
                  <span class="legend-val">${escapeHtml(fmtMoney(s.total, state.currency))}</span>
                  <span class="legend-pct">${s.pct.toFixed(0)}%</span>
                </div>
                ${subOf ? `<p class="cc-legend-sub">${escapeHtml(subOf(s))}</p>` : ''}
              </div>
            `).join('')
          : `<p class="empty-hint">${mode === 'card' ? 'No card charges yet.' : 'No charges for this selection yet.'}</p>`;
        const controls = `
          <div class="cc-pie-controls">
            <div class="segmented cc-pie-seg">
              <button type="button" class="seg-btn${mode === 'category' ? ' active' : ''}" data-cc-pie-mode="category">By category</button>
              <button type="button" class="seg-btn${mode === 'card' ? ' active' : ''}" data-cc-pie-mode="card">By card</button>
            </div>
            ${mode === 'category' ? `
              <select id="cc-pie-card-select" class="select select-sm cc-pie-card-select" aria-label="Filter by card">
                <option value="">All cards</option>
                ${cards.map(c => `<option value="${escapeHtml(c.id)}"${selectedCard === c.id ? ' selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
              </select>
            ` : ''}
          </div>`;
        summary.innerHTML = `
          <div class="cc-dash">
            <div class="cc-metrics">
              <div class="cc-metric"><p class="cc-metric-label">Credit used</p><p class="cc-metric-value">${escapeHtml(fmtMoney(ccUsed, state.currency))}</p></div>
              <div class="cc-metric"><p class="cc-metric-label">Available</p><p class="cc-metric-value">${escapeHtml(fmtMoney(ccAvail, state.currency))}</p></div>
              <div class="cc-metric"><p class="cc-metric-label">Total spend</p><p class="cc-metric-value">${escapeHtml(fmtMoney(ccTotalSpent, state.currency))}</p></div>
            </div>
            <div class="panel panel-chart cc-pie-panel">
              <div class="panel-head">
                <div>
                  <p class="panel-eyebrow">Breakdown</p>
                  <h3 class="panel-title">${mode === 'card' ? 'Spending by card' : (selectedCardName ? escapeHtml(selectedCardName) : 'Spending by category')}</h3>
                </div>
                <span class="panel-badge">${escapeHtml(fmtMoney(pieTotal, state.currency))}</span>
              </div>
              ${controls}
              <div class="pie-wrap">
                <div class="pie-chart" style="background:conic-gradient(${gradient})">
                  <div class="pie-hole">
                    <span class="pie-hole-label">Spent</span>
                    <span class="pie-hole-value">${escapeHtml(fmtMoney(pieTotal, state.currency))}</span>
                  </div>
                </div>
                <div class="pie-legend">${legendHtml}</div>
              </div>
            </div>
          </div>`;
      } else {
        summary.innerHTML = `
          <div class="finance-summary-card">
            <p class="finance-summary-label">Lent to others</p>
            <p class="finance-summary-value">${escapeHtml(fmtMoney(lent, state.currency))}</p>
            <p class="finance-summary-sub">Outstanding receivables</p>
          </div>
          <div class="finance-summary-card">
            <p class="finance-summary-label">You owe</p>
            <p class="finance-summary-value">${escapeHtml(fmtMoney(owed, state.currency))}</p>
            <p class="finance-summary-sub">${openCount} open record${openCount === 1 ? '' : 's'}</p>
          </div>
        `;
      }
    }

    $$('#finance-kind-seg .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.financeKind === state.financingKind));
    const label = $('add-finance-label');
    if (label) label.textContent = state.financingKind === 'lending' ? 'Record lending' : state.financingKind === 'debt' ? 'Record debt' : 'Add credit card';
    const note = $('finance-note');
    if (note) note.textContent = state.financingKind === 'credit'
      ? 'Credit card charges use your limit only (no wallet deduction). Card payments can be paid from a wallet or marked “Not from wallet”.'
      : 'Wallet is optional on every entry and repayment — choose "No wallet" to keep wallet balances untouched. These entries don\'t count as spending.';
    const sortSel = $('finance-sort');
    if (sortSel) {
      sortSel.value = state.financeSort || 'due_asc';
      sortSel.classList.toggle('hidden', state.financingKind === 'credit');
    }

    const grid = $('finance-grid');
    if (!grid) return;

    if (state.financingKind === 'credit') {
      const cards = cc.cards || [];
      if (!cards.length) {
        grid.innerHTML = `<p class="empty-hint">No credit cards yet. Add one with a limit (e.g. ₱2,000).</p>`;
        return;
      }
      const editingId = state.editingCreditCardId || '';
      grid.innerHTML = cards.map(c => {
        const cur = c.currency || state.currency;
        const limit = num(c.limit_amount, 0);
        const used = num(c.used_amount, 0);
        const avail = Math.max(0, limit - used);
        const pct = limit > 0 ? Math.min(100, Math.max(0, (used / limit) * 100)) : 0;
        const entries = (cc.entries || []).filter(e => e.card_id === c.id);
        const shown = entries.slice(0, 5);
        const rows = shown.map(e => `
          <div class="finance-payment-row">
            <span>${escapeHtml(fmtDate(e.occurred_at))} · ${e.kind === 'charge' ? 'Charge (' + escapeHtml(e.category || 'Other') + ')' : 'Payment'}${e.wallet_name ? ' · ' + escapeHtml(e.wallet_name) : (e.kind === 'payment' ? ' · No wallet' : '')}${e.note ? ' · ' + escapeHtml(e.note) : ''}</span>
            <span class="finance-payment-amount">${e.kind === 'charge' ? '-' : '+'}${escapeHtml(fmtMoney(e.amount, cur))}
              <button type="button" class="icon-btn btn-delete-cc-entry" data-id="${escapeHtml(e.id)}" title="Delete entry" aria-label="Delete entry">
                <svg viewBox="0 0 24 24" fill="none" width="13" height="13"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
              </button>
            </span>
          </div>
        `).join('');
        const isEditing = editingId === c.id;
        return `
          <div class="finance-card">
            <div class="finance-card-top">
              <div>
                <p class="finance-person">${escapeHtml(c.name)}</p>
                <p class="finance-meta">Limit ${escapeHtml(fmtMoney(limit, cur))}</p>
              </div>
              <span class="finance-badge${avail <= 0.005 ? ' finance-badge-danger' : ''}">${avail <= 0.005 ? 'Maxed' : 'Active'}</span>
            </div>
            <div>
              <p class="finance-remaining-label">Available</p>
              <p class="finance-remaining">${escapeHtml(fmtMoney(avail, cur))}</p>
              <p class="finance-meta">Used ${escapeHtml(fmtMoney(used, cur))} of ${escapeHtml(fmtMoney(limit, cur))}</p>
            </div>
            <div class="finance-progress-track" aria-hidden="true"><div class="finance-progress-fill" style="width:${pct.toFixed(1)}%"></div></div>
            ${isEditing ? `
              <form class="cc-inline-edit" data-id="${escapeHtml(c.id)}">
                <div class="form-row">
                  <label class="field-label">Card name</label>
                  <input class="input" name="name" type="text" value="${escapeHtml(c.name)}" required />
                </div>
                <div class="form-row">
                  <label class="field-label">Credit limit</label>
                  <input class="input" name="limit" type="number" min="0.01" step="0.01" value="${escapeHtml(String(c.limit_amount))}" required />
                </div>
                <div class="finance-card-foot">
                  <button type="submit" class="btn btn-primary btn-sm">Save</button>
                  <button type="button" class="btn btn-ghost btn-sm btn-cc-cancel-edit">Cancel</button>
                  <button type="button" class="btn btn-ghost btn-sm btn-cc-del" data-id="${escapeHtml(c.id)}">Delete</button>
                </div>
              </form>
            ` : `
              <div class="finance-card-foot">
                <button type="button" class="btn btn-primary btn-sm btn-cc-charge" data-id="${escapeHtml(c.id)}">Add charge</button>
                <button type="button" class="btn btn-ghost btn-sm btn-cc-pay" data-id="${escapeHtml(c.id)}">Pay card</button>
                <button type="button" class="btn btn-ghost btn-sm btn-cc-edit" data-id="${escapeHtml(c.id)}">Edit</button>
              </div>
            `}
            ${entries.length ? `
              <div class="finance-payments">
                <p class="finance-payments-title">Activity (${entries.length})</p>
                ${rows}
                ${entries.length > shown.length ? `<p class="finance-meta">+${entries.length - shown.length} earlier</p>` : ''}
              </div>
            ` : `<p class="finance-meta">No charges or payments yet.</p>`}
          </div>
        `;
      }).join('');
      return;
    }

    const list = records.filter(r => r.kind === state.financingKind);
    const sort = state.financeSort || 'due_asc';
    const dueTs = (r) => {
      if (!r.due_date) return null;
      const t = new Date(String(r.due_date).length <= 10 ? String(r.due_date) + 'T00:00:00' : r.due_date).getTime();
      return Number.isFinite(t) ? t : null;
    };
    const createdTs = (r) => {
      const t = new Date(r.created_at || r.occurred_at || 0).getTime();
      return Number.isFinite(t) ? t : 0;
    };
    list.sort((a, b) => {
      if (sort === 'recent') return createdTs(b) - createdTs(a) || String(b.id||'').localeCompare(String(a.id||''));
      if (sort === 'amount_desc') return num(b.amount,0) - num(a.amount,0) || (dueTs(a) ?? Infinity) - (dueTs(b) ?? Infinity);
      if (sort === 'amount_asc') return num(a.amount,0) - num(b.amount,0) || (dueTs(a) ?? Infinity) - (dueTs(b) ?? Infinity);
      // due_asc default: nearest due first, no due date last
      const da = dueTs(a), db = dueTs(b);
      if (da == null && db == null) return createdTs(b) - createdTs(a);
      if (da == null) return 1;
      if (db == null) return -1;
      return da - db || createdTs(b) - createdTs(a);
    });
    if (!list.length) {
      grid.innerHTML = `<p class="empty-hint">No ${state.financingKind === 'lending' ? 'lending' : 'debt'} records yet.</p>`;
      return;
    }

    grid.innerHTML = list.map(r => {
      const cur = r.currency || state.currency;
      const remaining = remainingOf(r);
      const settled = num(r.settled_amount, 0);
      const pct = num(r.amount, 0) > 0 ? Math.min(100, Math.max(0, (settled / num(r.amount, 0)) * 100)) : 0;
      const done = remaining <= 0.005;
      const recPayments = payments.filter(p => p.record_id === r.id)
        .sort((a, b) => String(b.occurred_at || '').localeCompare(String(a.occurred_at || '')));
      const shown = recPayments.slice(0, 5);
      const payRows = shown.map(p => `
        <div class="finance-payment-row">
          <span>${escapeHtml(fmtDate(p.occurred_at))}${p.wallet_name ? ' · ' + escapeHtml(p.wallet_name) : ' · No wallet'}${p.note ? ' · ' + escapeHtml(p.note) : ''}</span>
          <span class="finance-payment-amount">${escapeHtml(fmtMoney(p.amount, cur))}
            <button type="button" class="icon-btn btn-delete-fin-pay" data-id="${escapeHtml(p.id)}" title="Delete payment" aria-label="Delete payment">
              <svg viewBox="0 0 24 24" fill="none" width="13" height="13"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
            </button>
          </span>
        </div>
      `).join('');

      return `
        <div class="finance-card">
          <div class="finance-card-top">
            <div>
              <p class="finance-person">${escapeHtml(r.person)}</p>
              <p class="finance-meta">${escapeHtml(fmtDate(r.occurred_at))} · ${escapeHtml(r.wallet_name || 'No wallet')}</p>
            </div>
            <span class="finance-badge${done ? ' finance-badge-settled' : ''}">${done ? 'Settled' : 'Open'}</span>
          </div>
          <div>
            <p class="finance-remaining-label">Remaining</p>
            <p class="finance-remaining">${escapeHtml(fmtMoney(remaining, cur))}</p>
            <p class="finance-meta">Original ${escapeHtml(fmtMoney(r.amount, cur))} · Paid ${escapeHtml(fmtMoney(settled, cur))}${r.due_date ? ` · <span class="finance-due">Due ${escapeHtml(fmtDate(r.due_date))}</span>` : ''}</p>
          </div>
          <div class="finance-progress-track" aria-hidden="true"><div class="finance-progress-fill" style="width:${pct.toFixed(1)}%"></div></div>
          ${r.note ? `<p class="settings-desc">${escapeHtml(r.note)}</p>` : ''}
          <div class="finance-card-foot">
            ${done ? '' : `<button type="button" class="btn btn-primary btn-sm btn-fin-pay" data-id="${escapeHtml(r.id)}">${state.financingKind === 'lending' ? 'Received payment' : 'Make payment'}</button>`}
            <button type="button" class="btn btn-ghost btn-sm btn-fin-edit" data-id="${escapeHtml(r.id)}">Edit</button>
            <button type="button" class="btn btn-ghost btn-sm btn-fin-del" data-id="${escapeHtml(r.id)}">Delete</button>
          </div>
          ${recPayments.length ? `
            <div class="finance-payments">
              <p class="finance-payments-title">Payments (${recPayments.length})</p>
              ${payRows}
              ${recPayments.length > shown.length ? `<p class="finance-meta">+${recPayments.length - shown.length} earlier</p>` : ''}
            </div>
          ` : ''}
        </div>
      `;
    }).join('');
  }

  function setFinModalKind(kind) {
    $('fin-kind').value = kind;
    $$('#fin-kind-seg-modal .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.value === kind));
    const hint = $('fin-wallet-hint');
    if (hint) {
      hint.textContent = kind === 'lending'
        ? 'If a wallet is chosen, this amount will be deducted from it.'
        : 'If a wallet is chosen, this amount will be added to it.';
    }
    const title = $('fin-record-modal-title');
    if (title && !$('fin-record-id').value) title.textContent = kind === 'lending' ? 'Record lending' : 'Record debt';
  }

  function openFinRecordModal(record, defaultKind) {
    $('fin-error').textContent = '';
    const kind = record ? record.kind : (defaultKind || state.financingKind);
    $('fin-record-id').value = record ? record.id : '';
    $('fin-person').value = record ? record.person : '';
    $('fin-amount').value = record ? record.amount : '';
    $('fin-date').value = record ? String(record.occurred_at || '').slice(0, 10) : dateInputValue(new Date());
    $('fin-due-date').value = record && record.due_date ? String(record.due_date).slice(0, 10) : '';
    $('fin-note').value = record ? (record.note || '') : '';
    populateFinanceWalletSelect('fin-wallet', record ? record.wallet_id : '');
    setFinModalKind(kind);
    const title = $('fin-record-modal-title');
    if (title) title.textContent = record ? 'Edit financing record' : (kind === 'lending' ? 'Record lending' : 'Record debt');
    $('fin-record-modal').classList.remove('hidden');
  }

  async function handleFinRecordSubmit(e) {
    e.preventDefault();
    const err = $('fin-error');
    err.textContent = '';
    const id = $('fin-record-id').value;
    const kind = $('fin-kind').value;
    const amount = Number($('fin-amount').value);
    const wallet_id = $('fin-wallet').value || null;
    const dateVal = $('fin-date').value;
    const body = {
      person: $('fin-person').value.trim(),
      amount,
      wallet_id,
      due_date: $('fin-due-date').value || null,
      note: $('fin-note').value.trim(),
    };
    if (!body.person) { err.textContent = 'Person name is required.'; return; }
    if (!Number.isFinite(amount) || amount <= 0) { err.textContent = 'Enter a positive amount.'; return; }
    if (!id) body.kind = kind;

    const btn = $('fin-save-btn');
    btn.disabled = true;
    try {
      if (id) await apiPatch('/api/financing/' + encodeURIComponent(id), body);
      else {
        body.occurred_at = dateVal ? new Date(dateVal + 'T12:00:00').toISOString() : undefined;
        body.currency = state.currency;
        await apiPost('/api/financing', body);
      }
      closeModal('fin-record-modal');
      await loadAll();
      toast(id ? 'Financing record updated.' : (kind === 'lending' ? 'Lending recorded.' : 'Debt recorded.'));
    } catch (e2) {
      err.textContent = e2.message;
    } finally {
      btn.disabled = false;
    }
  }

  function openFinPaymentModal(recordId) {
    const r = (state.financing.records || []).find(x => x.id === recordId);
    if (!r) return;
    const remaining = Math.max(0, num(r.amount, 0) - num(r.settled_amount, 0));
    $('fin-pay-error').textContent = '';
    $('fin-payment-record-id').value = recordId;
    $('fin-payment-summary').textContent = `${r.person} · Remaining ${fmtMoney(remaining, r.currency || state.currency)}`;
    $('fin-pay-amount').value = remaining > 0 ? remaining.toFixed(2) : '';
    populateFinanceWalletSelect('fin-pay-wallet', r.wallet_id || '');
    $('fin-pay-date').value = dateInputValue(new Date());
    $('fin-pay-note').value = '';
    const hint = $('fin-pay-wallet-hint');
    if (hint) {
      hint.textContent = r.kind === 'lending'
        ? 'If a wallet is chosen, the repayment is added to it.'
        : 'If a wallet is chosen, the payment is deducted from it.';
    }
    $('fin-payment-modal-title').textContent = r.kind === 'lending' ? 'Record received payment' : 'Record debt payment';
    $('fin-payment-modal').classList.remove('hidden');
  }

  async function handleFinPaymentSubmit(e) {
    e.preventDefault();
    const err = $('fin-pay-error');
    err.textContent = '';
    const recordId = $('fin-payment-record-id').value;
    const amount = Number($('fin-pay-amount').value);
    if (!Number.isFinite(amount) || amount <= 0) { err.textContent = 'Enter a positive amount.'; return; }
    const dateVal = $('fin-pay-date').value;
    const btn = $('fin-pay-save-btn');
    btn.disabled = true;
    try {
      await apiPost('/api/financing/' + encodeURIComponent(recordId) + '/payments', {
        amount,
        wallet_id: $('fin-pay-wallet').value || null,
        note: $('fin-pay-note').value.trim(),
        occurred_at: dateVal ? new Date(dateVal + 'T12:00:00').toISOString() : undefined,
      });
      closeModal('fin-payment-modal');
      await loadAll();
      toast('Payment saved.');
    } catch (e2) {
      err.textContent = e2.message;
    } finally {
      btn.disabled = false;
    }
  }

  async function handleDeleteFinRecord(id) {
    if (!confirm('Delete this financing record and all its payments? Related wallet balances will be restored.')) return;
    try {
      await apiDelete('/api/financing/' + encodeURIComponent(id));
      await loadAll();
      toast('Financing record deleted.');
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  async function handleDeleteFinPayment(id) {
    if (!confirm('Delete this payment? Related wallet balance will be reversed.')) return;
    try {
      await apiDelete('/api/financing/payments/' + encodeURIComponent(id));
      await loadAll();
      toast('Payment deleted.');
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  // -------------------- Credit cards --------------------
  function openCcModal(card) {
    $('cc-error').textContent = '';
    $('cc-id').value = card ? card.id : '';
    $('cc-name').value = card ? card.name : '';
    $('cc-limit').value = card ? card.limit_amount : '';
    $('cc-modal-title').textContent = card ? 'Edit credit card' : 'Add credit card';
    $('cc-save-btn').textContent = card ? 'Save changes' : 'Save card';
    $('cc-modal').classList.remove('hidden');
  }

  async function handleCcSubmit(e) {
    e.preventDefault();
    const err = $('cc-error');
    err.textContent = '';
    const id = $('cc-id').value;
    const name = $('cc-name').value.trim();
    const limit_amount = Number($('cc-limit').value);
    if (!name) { err.textContent = 'Card name is required.'; return; }
    if (!Number.isFinite(limit_amount) || limit_amount <= 0) { err.textContent = 'Enter a valid limit.'; return; }
    const btn = $('cc-save-btn');
    btn.disabled = true;
    try {
      if (id) await apiPatch('/api/credit-cards/' + encodeURIComponent(id), { name, limit_amount });
      else await apiPost('/api/credit-cards', { name, limit_amount, currency: state.currency });
      closeModal('cc-modal');
      await loadFinancing();
      toast(id ? 'Credit card updated.' : 'Credit card added.');
    } catch (e2) {
      err.textContent = e2.message;
    } finally {
      btn.disabled = false;
    }
  }

  function openCcEntryModal(cardId, kind) {
    const card = (state.creditCards.cards || []).find(c => c.id === cardId);
    if (!card) return;
    $('cc-entry-error').textContent = '';
    $('cc-entry-card-id').value = cardId;
    $('cc-entry-kind').value = kind;
    const cur = card.currency || state.currency;
    const avail = Math.max(0, num(card.limit_amount,0) - num(card.used_amount,0));
    $('cc-entry-summary').textContent = kind === 'charge'
      ? `${card.name} · Available ${fmtMoney(avail, cur)} (charges use limit only)`
      : `${card.name} · Used ${fmtMoney(card.used_amount, cur)} (pay from wallet or no wallet)`;
    $('cc-entry-amount').value = kind === 'payment' && avail < num(card.limit_amount,0) ? num(card.used_amount,0).toFixed(2) : '';
    $('cc-entry-date').value = dateInputValue(new Date());
    $('cc-entry-note').value = '';
    const walletRow = $('cc-entry-wallet-row');
    if (walletRow) walletRow.classList.toggle('hidden', kind !== 'payment');
    const catRow = $('cc-entry-category-row');
    const catSel = $('cc-entry-category');
    if (catSel) {
      const cats = allCategoryOptions();
      catSel.innerHTML = cats.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')
        || '<option value="Other">Other</option>';
      catSel.value = cats[0] || 'Other';
    }
    if (catRow) catRow.classList.toggle('hidden', kind !== 'charge');
    populateFinanceWalletSelect('cc-entry-wallet', '');
    $('cc-entry-modal-title').textContent = kind === 'charge' ? 'Add card charge' : 'Pay credit card';
    $('cc-entry-save-btn').textContent = kind === 'charge' ? 'Save charge' : 'Save payment';
    $('cc-entry-modal').classList.remove('hidden');
  }

  async function handleCcEntrySubmit(e) {
    e.preventDefault();
    const err = $('cc-entry-error');
    err.textContent = '';
    const cardId = $('cc-entry-card-id').value;
    const kind = $('cc-entry-kind').value;
    const amount = Number($('cc-entry-amount').value);
    if (!Number.isFinite(amount) || amount <= 0) { err.textContent = 'Enter a positive amount.'; return; }
    const dateVal = $('cc-entry-date').value;
    const btn = $('cc-entry-save-btn');
    btn.disabled = true;
    try {
      await apiPost('/api/credit-cards/' + encodeURIComponent(cardId) + '/entries', {
        kind,
        amount,
        wallet_id: kind === 'payment' ? ($('cc-entry-wallet').value || null) : null,
        category: kind === 'charge' ? ($('cc-entry-category').value || 'Other') : 'Payment',
        note: $('cc-entry-note').value.trim(),
        occurred_at: dateVal ? new Date(dateVal + 'T12:00:00').toISOString() : undefined,
      });
      closeModal('cc-entry-modal');
      await loadAll();
      toast(kind === 'charge' ? 'Card charge saved.' : 'Card payment saved.');
    } catch (e2) {
      err.textContent = e2.message;
    } finally {
      btn.disabled = false;
    }
  }

  async function handleDeleteCreditCard(id) {
    if (!confirm('Delete this credit card and all its entries? Wallet balances/transactions from card payments will be restored.')) return;
    try {
      await apiDelete('/api/credit-cards/' + encodeURIComponent(id));
      if (state.editingCreditCardId === id) state.editingCreditCardId = '';
      await loadAll();
      toast('Credit card deleted.');
    } catch (e) { toast(e.message, 'error'); }
  }

  async function handleDeleteCreditCardEntry(id) {
    if (!confirm('Delete this card entry? Limit/wallet effects will be reversed.')) return;
    try {
      await apiDelete('/api/credit-card-entries/' + encodeURIComponent(id));
      await loadAll();
      toast('Card entry deleted.');
    } catch (e) { toast(e.message, 'error'); }
  }

  function renderCreditCardDashboard() {
    // rendered inside financing summary/grid when credit tab active
  }

  // -------------------- Settings --------------------
  function syncCurrencyInputs() {
    $('setting-currency').value = state.currency;
  }

  async function saveSettings() {
    const cur = $('setting-currency').value.trim().toUpperCase() || 'PHP';
    try {
      await apiPost('/api/settings', { currency: cur });
      state.currency = cur;
      localStorage.setItem('st_currency', cur);
      toast('Settings saved.');
      renderDashboard();
      renderTransactions();
      renderWalletsPage();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function loadSettings() {
    try {
      const data = await apiGet('/api/settings');
      if (data.settings?.currency) {
        state.currency = data.settings.currency;
        localStorage.setItem('st_currency', state.currency);
      }
      syncCurrencyInputs();
    } catch { /* non-fatal */ }
  }

  function exportCsv() {
    const params = new URLSearchParams();
    if (state.selectedWalletId) params.set('walletId', state.selectedWalletId);
    const url = apiBase() + '/api/export.csv' + (params.toString() ? '?' + params.toString() : '');
    const a = document.createElement('a');
    a.href = url;
    a.download = 'transactions.csv';
    // Need auth: fetch manually then blob
    fetch(url, { headers: { 'Authorization': 'Bearer ' + state.token } })
      .then(r => { if (!r.ok) throw new Error('Export failed'); return r.blob(); })
      .then(blob => {
        const u = URL.createObjectURL(blob);
        a.href = u;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(u);
      })
      .catch(err => toast(err.message, 'error'));
  }

  async function handleImport() {
    const input = $('import-file');
    const summary = $('import-summary');
    const button = $('import-btn');
    const file = input.files && input.files[0];
    if (!file) {
      toast('Choose a CSV file first.', 'error');
      return;
    }
    summary.textContent = 'Importing...';
    button.disabled = true;
    try {
      const csv = await file.text();
      const data = await apiPost('/api/import', { csv });
      const s = data.summary || data;
      summary.textContent = `Imported ${s.imported} transaction(s), ${s.wallets_created} wallet(s) created, ${s.skipped} duplicate(s) skipped.`;
      toast(`Imported ${s.imported} transaction(s).`);
      input.value = '';
      await loadAll();
    } catch (err) {
      summary.textContent = 'Import failed: ' + err.message;
      toast(err.message, 'error');
    } finally {
      button.disabled = false;
    }
  }

  // -------------------- Event wiring --------------------
  function bindEvents() {
    $('login-form').addEventListener('submit', handleLoginSubmit);
    $('logout-btn').addEventListener('click', () => handleLogout(false));

    // Navigation
    $$('.nav-item[data-page], .mobile-nav-item[data-page]').forEach(btn => {
      btn.addEventListener('click', () => navigateTo(btn.dataset.page));
    });
    const fab = $('fab-add');
    if (fab) fab.addEventListener('click', () => navigateTo('add'));
    $('view-all-tx-btn').addEventListener('click', () => navigateTo('transactions'));

    // Dashboard wallet cards double as a wallet filter
    $('dashboard-wallets').addEventListener('click', (e) => {
      const card = e.target.closest('.wallet-mini-card');
      if (!card) return;
      state.selectedWalletId = card.dataset.walletId || '';
      localStorage.setItem('st_wallet_filter', state.selectedWalletId);
      $('global-wallet-filter').value = state.selectedWalletId;
      $('tx-wallet-filter').value = state.selectedWalletId;
      renderDashboardWallets();
      Promise.allSettled([loadDashboard(), loadTransactions()]);
    });

    // Wallet filter
    $('global-wallet-filter').addEventListener('change', async (e) => {
      state.selectedWalletId = e.target.value;
      localStorage.setItem('st_wallet_filter', state.selectedWalletId);
      // sync tx filter
      $('tx-wallet-filter').value = state.selectedWalletId;
      await Promise.allSettled([loadDashboard(), loadTransactions()]);
    });
    $('tx-wallet-filter').addEventListener('change', async (e) => {
      const v = e.target.value;
      const params = new URLSearchParams();
      if (v) params.set('walletId', v);
      const cf = $('tx-category-filter').value;
      if (cf) params.set('category', cf);
      try {
        const data = await apiGet('/api/transactions?' + params.toString());
        state.transactions = data.transactions || [];
        renderTransactions();
      } catch (err) { toast(err.message, 'error'); }
    });
    $('tx-category-filter').addEventListener('change', () => $('tx-wallet-filter').dispatchEvent(new Event('change')));

    // Period toggle
    $$('.period-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        $$('.period-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        state.periodDays = parseInt(btn.dataset.days, 10) || 30;
        await loadDashboard();
      });
    });

    // Manual form
    $$('#tx-type-seg .seg-btn').forEach(b => b.addEventListener('click', () => setManualType(b.dataset.value)));
    $('tx-wallet').addEventListener('change', syncTxPaymentWalletRow);
    $('manual-form').addEventListener('submit', handleManualSubmit);

    // Chat
    const manualToggle = $('manual-toggle-btn');
    const manualWrap = $('manual-form-wrap');
    if (manualToggle && manualWrap) {
      manualToggle.addEventListener('click', () => {
        const open = manualWrap.classList.toggle('hidden') === false;
        manualToggle.setAttribute('aria-expanded', String(open));
        const lbl = $('manual-toggle-label');
        if (lbl) lbl.textContent = open ? 'Hide manual entry' : 'Manual entry';
      });
    }
    $('chat-send-btn').addEventListener('click', handleChatSend);
    $('chat-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleChatSend();
      }
    });
    $$('.chat-example').forEach(el => {
      el.addEventListener('click', () => {
        $('chat-input').value = el.dataset.msg;
        $('chat-input').focus();
      });
    });

    // Wallets
    $('add-wallet-btn').addEventListener('click', () => openWalletModal(null));
    $('wallet-modal-close').addEventListener('click', closeWalletModal);
    $('wallet-modal-backdrop').addEventListener('click', closeWalletModal);
    $('wallet-cancel-btn').addEventListener('click', closeWalletModal);
    $('wallet-form').addEventListener('submit', handleWalletSubmit);
    $('wallets-grid').addEventListener('click', (e) => {
      const editBtn = e.target.closest('.btn-edit-wallet');
      const delBtn = e.target.closest('.btn-delete-wallet');
      if (editBtn) {
        const w = state.wallets.find(x => x.id === editBtn.dataset.id);
        if (w) openWalletModal(w);
      } else if (delBtn) {
        handleDeleteWallet(delBtn.dataset.id);
      } else if (e.target.closest('.wallet-card-clickable')) {
        const card = e.target.closest('[data-wallet-id]');
        if (card) openWalletDetail(card.dataset.walletId);
      }
    });
    $('wallets-grid').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const card = e.target.closest('.wallet-card-clickable');
      if (!card || e.target.closest('button')) return;
      e.preventDefault();
      openWalletDetail(card.dataset.walletId);
    });
    $('wallet-detail-back').addEventListener('click', () => navigateTo('wallets'));
    $('wallet-detail-category').addEventListener('change', loadWalletDetail);

    // Transactions edit & delete (table + mobile, wallet detail, dashboard recent)
    ['page-transactions', 'page-wallet-detail', 'recent-tx-list'].forEach(id => {
      const page = $(id);
      if (!page) return;
      page.addEventListener('click', (e) => {
        const editBtn = e.target.closest('.btn-edit-tx');
        const delBtn = e.target.closest('.btn-delete-tx');
        if (editBtn) openTxEditModal(editBtn.dataset.id);
        else if (delBtn) handleDeleteTransaction(delBtn.dataset.id);
      });
    });
    $$('#edit-tx-type-seg .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => setEditTxType(btn.dataset.value));
    });
    $('tx-edit-form').addEventListener('submit', handleEditTxSubmit);
    $('tx-edit-modal-close').addEventListener('click', () => closeModal('tx-edit-modal'));
    $('tx-edit-modal-backdrop').addEventListener('click', () => closeModal('tx-edit-modal'));
    $('edit-tx-cancel-btn').addEventListener('click', () => closeModal('tx-edit-modal'));

    // Savings
    $('add-goal-btn').addEventListener('click', () => openGoalModal(null));
    $('savings-grid').addEventListener('click', (e) => {
      const addBtn = e.target.closest('.btn-add-contrib');
      const editBtn = e.target.closest('.btn-edit-goal');
      const delBtn = e.target.closest('.btn-delete-goal');
      const delContrib = e.target.closest('.btn-delete-contrib');
      if (addBtn) openContribModal(addBtn.dataset.id);
      else if (editBtn) {
        const g = state.goals.find(x => x.id === editBtn.dataset.id);
        if (g) openGoalModal(g);
      } else if (delBtn) handleDeleteGoal(delBtn.dataset.id);
      else if (delContrib) handleDeleteContrib(delContrib.dataset.id);
    });
    $('goal-modal-close').addEventListener('click', () => closeModal('goal-modal'));
    $('goal-modal-backdrop').addEventListener('click', () => closeModal('goal-modal'));
    $('goal-cancel-btn').addEventListener('click', () => closeModal('goal-modal'));
    $('goal-form').addEventListener('submit', handleGoalSubmit);
    const goalDateShortcuts = $('goal-date-shortcuts');
    if (goalDateShortcuts) {
      goalDateShortcuts.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-goal-date]');
        if (!btn) return;
        const v = btn.dataset.goalDate;
        if (v === 'clear') { $('goal-date').value = ''; return; }
        $('goal-date').value = dateInputValue(shiftDate(new Date(), v));
      });
    }
    $('contrib-modal-close').addEventListener('click', () => closeModal('contrib-modal'));
    $('contrib-modal-backdrop').addEventListener('click', () => closeModal('contrib-modal'));
    $('contrib-cancel-btn').addEventListener('click', () => closeModal('contrib-modal'));
    $('contrib-form').addEventListener('submit', handleContribSubmit);

    // Financing
    $$('#finance-kind-seg .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.financingKind = btn.dataset.financeKind;
        renderFinancing();
      });
    });
    const financeSort = $('finance-sort');
    if (financeSort) financeSort.addEventListener('change', () => {
      state.financeSort = financeSort.value || 'due_asc';
      renderFinancing();
    });
    $('add-finance-btn').addEventListener('click', () => {
      if (state.financingKind === 'credit') openCcModal(null);
      else openFinRecordModal(null, state.financingKind);
    });
    $$('#fin-kind-seg-modal .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => setFinModalKind(btn.dataset.value));
    });
    $('fin-record-form').addEventListener('submit', handleFinRecordSubmit);
    $('fin-record-modal-close').addEventListener('click', () => closeModal('fin-record-modal'));
    $('fin-record-modal-backdrop').addEventListener('click', () => closeModal('fin-record-modal'));
    $('fin-cancel-btn').addEventListener('click', () => closeModal('fin-record-modal'));
    $('fin-payment-form').addEventListener('submit', handleFinPaymentSubmit);
    $('fin-payment-modal-close').addEventListener('click', () => closeModal('fin-payment-modal'));
    $('fin-payment-modal-backdrop').addEventListener('click', () => closeModal('fin-payment-modal'));
    $('fin-pay-cancel-btn').addEventListener('click', () => closeModal('fin-payment-modal'));
    $('finance-grid').addEventListener('click', (e) => {
      const pay = e.target.closest('.btn-fin-pay');
      const edit = e.target.closest('.btn-fin-edit');
      const del = e.target.closest('.btn-fin-del');
      const delPay = e.target.closest('.btn-delete-fin-pay');
      const ccCharge = e.target.closest('.btn-cc-charge');
      const ccPay = e.target.closest('.btn-cc-pay');
      const ccEdit = e.target.closest('.btn-cc-edit');
      const ccCancel = e.target.closest('.btn-cc-cancel-edit');
      const ccDel = e.target.closest('.btn-cc-del');
      const ccDelEntry = e.target.closest('.btn-delete-cc-entry');
      if (pay) openFinPaymentModal(pay.dataset.id);
      else if (edit) {
        const r = state.financing.records.find(x => x.id === edit.dataset.id);
        if (r) openFinRecordModal(r);
      } else if (del) handleDeleteFinRecord(del.dataset.id);
      else if (delPay) handleDeleteFinPayment(delPay.dataset.id);
      else if (ccCharge) openCcEntryModal(ccCharge.dataset.id, 'charge');
      else if (ccPay) openCcEntryModal(ccPay.dataset.id, 'payment');
      else if (ccEdit) { state.editingCreditCardId = ccEdit.dataset.id; renderFinancing(); }
      else if (ccCancel) { state.editingCreditCardId = ''; renderFinancing(); }
      else if (ccDel) handleDeleteCreditCard(ccDel.dataset.id);
      else if (ccDelEntry) handleDeleteCreditCardEntry(ccDelEntry.dataset.id);
    });

    // Credit card pie breakdown controls
    $('finance-summary').addEventListener('click', (e) => {
      const modeBtn = e.target.closest('[data-cc-pie-mode]');
      if (!modeBtn) return;
      state.ccPieMode = modeBtn.dataset.ccPieMode;
      renderFinancing();
    });
    $('finance-summary').addEventListener('change', (e) => {
      if (e.target.id === 'cc-pie-card-select') {
        state.ccPieCard = e.target.value || '';
        renderFinancing();
      }
    });

    // Credit cards
    $('cc-close').addEventListener('click', () => closeModal('cc-modal'));
    $('cc-modal-backdrop').addEventListener('click', () => closeModal('cc-modal'));
    $('cc-cancel-btn').addEventListener('click', () => closeModal('cc-modal'));
    $('cc-form').addEventListener('submit', handleCcSubmit);
    $('cc-entry-close').addEventListener('click', () => closeModal('cc-entry-modal'));
    $('cc-entry-modal-backdrop').addEventListener('click', () => closeModal('cc-entry-modal'));
    $('cc-entry-cancel-btn').addEventListener('click', () => closeModal('cc-entry-modal'));
    $('cc-entry-form').addEventListener('submit', handleCcEntrySubmit);
    $('finance-grid').addEventListener('submit', async (e) => {
      const form = e.target.closest('.cc-inline-edit');
      if (!form) return;
      e.preventDefault();
      const id = form.dataset.id;
      const fd = new FormData(form);
      const name = String(fd.get('name') || '').trim();
      const limit_amount = Number(fd.get('limit'));
      if (!name || !Number.isFinite(limit_amount) || limit_amount <= 0) { toast('Enter valid card name and limit.', 'error'); return; }
      try {
        await apiPatch('/api/credit-cards/' + encodeURIComponent(id), { name, limit_amount });
        state.editingCreditCardId = '';
        await loadFinancing();
        toast('Credit card updated.');
      } catch (err) { toast(err.message, 'error'); }
    });

    // Settings
    $$('#theme-seg .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => setTheme(btn.dataset.themeValue));
    });
    $('save-settings-btn').addEventListener('click', saveSettings);
    $('add-category-btn').addEventListener('click', handleAddCategory);
    $('new-category-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); handleAddCategory(); }
    });
    $('category-chips').addEventListener('click', (e) => {
      const del = e.target.closest('.category-chip-del');
      if (del) handleDeleteCategory(del.dataset.category);
    });
    $('export-btn').addEventListener('click', exportCsv);
    $('import-btn').addEventListener('click', handleImport);
    $('refresh-btn').addEventListener('click', async () => {
      await loadSettings();
      await loadAll();
      toast('Data refreshed.');
    });

    // Escape closes modal
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!$('wallet-modal').classList.contains('hidden')) closeWalletModal();
        if (!$('goal-modal').classList.contains('hidden')) closeModal('goal-modal');
        if (!$('contrib-modal').classList.contains('hidden')) closeModal('contrib-modal');
        if (!$('fin-record-modal').classList.contains('hidden')) closeModal('fin-record-modal');
        if (!$('fin-payment-modal').classList.contains('hidden')) closeModal('fin-payment-modal');
        if (!$('tx-edit-modal').classList.contains('hidden')) closeModal('tx-edit-modal');
        if ($('cc-modal') && !$('cc-modal').classList.contains('hidden')) closeModal('cc-modal');
        if ($('cc-entry-modal') && !$('cc-entry-modal').classList.contains('hidden')) closeModal('cc-entry-modal');
      }
    });
  }

  // -------------------- Init --------------------
  async function init() {
    applyTheme();
    if (window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      if (mq.addEventListener) mq.addEventListener('change', () => { if (state.themePref === 'system') applyTheme(); });
    }
    bindEvents();
    setDefaultTxDate();
    syncCurrencyInputs();

    // Register service worker for PWA
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('SW registration failed', err));
      });
    }

    if (state.token && apiBase() && !apiBase().includes('REPLACE')) {
      await bootApp();
      await loadSettings();
    } else {
      $('login-screen').classList.remove('hidden');
      $('app').classList.add('hidden');
      if (!window.API_BASE_URL || window.API_BASE_URL.includes('localhost')) {
        setFooterStatus('Configure web/config.js with your Worker URL.');
      }
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
