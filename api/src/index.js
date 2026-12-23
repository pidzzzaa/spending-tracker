/**
 * Spending Tracker API - Cloudflare Worker + D1
 * Single-user app protected by a PIN (APP_PIN secret).
 */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const cors = corsHeaders(origin, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    try {
      const path = url.pathname.replace(/\/+$/, '') || '/';
      // Public
      if (path === '/api/health' && request.method === 'GET') {
        return json({ ok: true, time: new Date().toISOString() }, 200, cors);
      }
      if (path === '/api/auth/login' && request.method === 'POST') {
        return await handleLogin(request, env, cors);
      }

      // Auth required
      const authErr = await requireAuth(request, env);
      if (authErr) return json({ error: authErr }, 401, cors);

      // Routes
      if (path === '/api/me' && request.method === 'GET') {
        return json({ ok: true }, 200, cors);
      }

      // Wallets
      if (path === '/api/wallets' && request.method === 'GET') return await listWallets(env, cors);
      if (path === '/api/wallets' && request.method === 'POST') return await createWallet(request, env, cors);
      const walletMatch = path.match(/^\/api\/wallets\/([^/]+)$/);
      if (walletMatch) {
        const id = walletMatch[1];
        if (request.method === 'PATCH') return await updateWallet(id, request, env, cors);
        if (request.method === 'DELETE') return await deleteWallet(id, env, cors);
        if (request.method === 'GET') return await getWallet(id, env, cors);
      }

      // Transactions
      if (path === '/api/transactions' && request.method === 'GET') return await listTransactions(url, env, cors);
      if (path === '/api/transactions' && request.method === 'POST') return await createTransaction(request, env, cors);
      const txMatch = path.match(/^\/api\/transactions\/([^/]+)$/);
      if (txMatch) {
        if (request.method === 'PATCH') return await updateTransaction(txMatch[1], request, env, cors);
        if (request.method === 'DELETE') return await deleteTransaction(txMatch[1], env, cors);
        if (request.method === 'GET') return await getTransaction(txMatch[1], env, cors);
      }

      // Dashboard
      if (path === '/api/dashboard' && request.method === 'GET') return await dashboard(url, env, cors);

      // Categories
      if (path === '/api/categories' && request.method === 'GET') return await listCategories(env, cors);
      if (path === '/api/categories' && request.method === 'POST') return await createCategory(request, env, cors);
      const categoryMatch = path.match(/^\/api\/categories\/([^/]+)$/);
      if (categoryMatch && request.method === 'DELETE') {
        return await deleteCategory(decodeURIComponent(categoryMatch[1]), env, cors);
      }

      // Settings
      if (path === '/api/settings' && request.method === 'GET') return await getSettings(env, cors);
      if (path === '/api/settings' && request.method === 'POST') return await saveSettings(request, env, cors);

      // AI parse
      if (path === '/api/ai/parse' && request.method === 'POST') return await aiParse(request, env, cors);

      // Export
      if (path === '/api/export.csv' && request.method === 'GET') return await exportCsv(url, env, cors);

      // Import
      if (path === '/api/import' && request.method === 'POST') return await importCsv(request, env, cors);

      // Savings
      if (path === '/api/savings' && request.method === 'GET') return await listSavings(env, cors);
      if (path === '/api/savings' && request.method === 'POST') return await createSavingsGoal(request, env, cors);
      const contribDeleteMatch = path.match(/^\/api\/savings\/contributions\/([^/]+)$/);
      if (contribDeleteMatch && request.method === 'DELETE') return await deleteSavingsContribution(contribDeleteMatch[1], env, cors);
      const contribCreateMatch = path.match(/^\/api\/savings\/([^/]+)\/contributions$/);
      if (contribCreateMatch && request.method === 'POST') return await createSavingsContribution(contribCreateMatch[1], request, env, cors);
      const goalMatch = path.match(/^\/api\/savings\/([^/]+)$/);
      if (goalMatch) {
        const id = goalMatch[1];
        if (request.method === 'GET') return await getSavingsGoal(id, env, cors);
        if (request.method === 'PATCH') return await updateSavingsGoal(id, request, env, cors);
        if (request.method === 'DELETE') return await deleteSavingsGoal(id, env, cors);
      }

      // Financing (lending & debt)
      if (path === '/api/financing' && request.method === 'GET') return await listFinancing(env, cors);
      if (path === '/api/financing' && request.method === 'POST') return await createFinancing(request, env, cors);
      const finPayDeleteMatch = path.match(/^\/api\/financing\/payments\/([^/]+)$/);
      if (finPayDeleteMatch && request.method === 'DELETE') {
        return await deleteFinancingPayment(finPayDeleteMatch[1], env, cors);
      }
      const finPayCreateMatch = path.match(/^\/api\/financing\/([^/]+)\/payments$/);
      if (finPayCreateMatch && request.method === 'POST') {
        return await createFinancingPayment(finPayCreateMatch[1], request, env, cors);
      }
      const finMatch = path.match(/^\/api\/financing\/([^/]+)$/);
      if (finMatch) {
        if (request.method === 'GET') return await getFinancingRecord(finMatch[1], env, cors);
        if (request.method === 'PATCH') return await updateFinancing(finMatch[1], request, env, cors);
        if (request.method === 'DELETE') return await deleteFinancing(finMatch[1], env, cors);
      }

      // Credit cards
      if (path === '/api/credit-cards' && request.method === 'GET') return await listCreditCards(env, cors);
      if (path === '/api/credit-cards' && request.method === 'POST') return await createCreditCard(request, env, cors);
      const ccEntryDelete = path.match(/^\/api\/credit-card-entries\/([^/]+)$/);
      if (ccEntryDelete && request.method === 'DELETE') return await deleteCreditCardEntry(ccEntryDelete[1], env, cors);
      const ccEntryCreate = path.match(/^\/api\/credit-cards\/([^/]+)\/entries$/);
      if (ccEntryCreate && request.method === 'POST') return await createCreditCardEntry(ccEntryCreate[1], request, env, cors);
      const ccMatch = path.match(/^\/api\/credit-cards\/([^/]+)$/);
      if (ccMatch) {
        if (request.method === 'PATCH') return await updateCreditCard(ccMatch[1], request, env, cors);
        if (request.method === 'DELETE') return await deleteCreditCard(ccMatch[1], env, cors);
      }

      return json({ error: 'Not found' }, 404, cors);
    } catch (err) {
      console.error(err);
      return json({ error: err.message || 'Internal error' }, 500, cors);
    }
  },
};

/* -------------------- helpers -------------------- */
function corsHeaders(origin, env) {
  const allowed = (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  // Allow configured origins; also allow *.github.io convenience if no explicit match but origin is github.io
  let allowOrigin = '';
  if (origin && allowed.includes(origin)) allowOrigin = origin;
  else if (origin && allowed.length === 0) allowOrigin = origin;
  else if (origin && origin.endsWith('.github.io') && allowed.some(a => a.includes('github.io'))) allowOrigin = origin;
  else if (origin && allowed.includes('*')) allowOrigin = origin;
  // default: if none matched but origin exists, allow github.io and localhost patterns for ease
  if (!allowOrigin && origin) {
    if (/^https:\/\/[a-z0-9-]+\.github\.io$/i.test(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
      allowOrigin = origin;
    }
  }
  const h = {
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    'Access-Control-Max-Age': '86400',
  };
  if (allowOrigin) h['Access-Control-Allow-Origin'] = allowOrigin;
  return h;
}

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders },
  });
}

async function readJson(request) {
  try { return await request.json(); } catch { return {}; }
}

function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : (Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
}

function nowIso() { return new Date().toISOString(); }

function num(v, def = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
}

function sanitizeText(v, max = 200) {
  return String(v == null ? '' : v).trim().slice(0, max);
}

/* -------------------- auth -------------------- */
async function tokenForPin(pin, env) {
  const secret = env.APP_PIN || '';
  const data = new TextEncoder().encode(`st::${pin}::${secret}`);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('');
}

async function handleLogin(request, env, cors) {
  const body = await readJson(request);
  const pin = String(body.pin || '');
  if (!env.APP_PIN) {
    return json({ error: 'APP_PIN is not configured on the server. Set it with: wrangler secret put APP_PIN' }, 500, cors);
  }
  if (!pin) return json({ error: 'PIN is required' }, 400, cors);
  if (pin !== env.APP_PIN) return json({ error: 'Invalid PIN' }, 401, cors);
  const token = await tokenForPin(pin, env);
  return json({ ok: true, token }, 200, cors);
}

async function requireAuth(request, env) {
  if (!env.APP_PIN) return 'Server not configured (missing APP_PIN)';
  const hdr = request.headers.get('Authorization') || '';
  const m = hdr.match(/^Bearer\s+(.+)$/i);
  if (!m) return 'Missing authorization token';
  const expected = await tokenForPin(env.APP_PIN, env);
  if (m[1] !== expected) return 'Invalid or expired token';
  return null;
}

/* -------------------- wallets -------------------- */
async function listWallets(env, cors) {
  const { results } = await env.DB.prepare(
    `SELECT id, name, currency, starting_balance, current_balance, created_at
     FROM wallets ORDER BY created_at ASC`
  ).all();
  return json({ wallets: results }, 200, cors);
}

async function getWallet(id, env, cors) {
  const row = await env.DB.prepare(`SELECT * FROM wallets WHERE id = ?`).bind(id).first();
  if (!row) return json({ error: 'Wallet not found' }, 404, cors);
  return json({ wallet: row }, 200, cors);
}

async function createWallet(request, env, cors) {
  const body = await readJson(request);
  const name = sanitizeText(body.name, 60);
  if (!name) return json({ error: 'Wallet name is required' }, 400, cors);
  const currency = sanitizeText(body.currency || 'PHP', 10).toUpperCase() || 'PHP';
  const starting = num(body.starting_balance, 0);
  const current = body.current_balance == null ? starting : num(body.current_balance, starting);
  const id = uid();
  const created_at = nowIso();
  await env.DB.prepare(
    `INSERT INTO wallets (id, name, currency, starting_balance, current_balance, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).bind(id, name, currency, starting, current, created_at).run();
  const wallet = { id, name, currency, starting_balance: starting, current_balance: current, created_at };
  return json({ wallet }, 201, cors);
}

async function updateWallet(id, request, env, cors) {
  const existing = await env.DB.prepare(`SELECT * FROM wallets WHERE id = ?`).bind(id).first();
  if (!existing) return json({ error: 'Wallet not found' }, 404, cors);
  const body = await readJson(request);
  const name = body.name != null ? sanitizeText(body.name, 60) : existing.name;
  if (!name) return json({ error: 'Wallet name is required' }, 400, cors);
  const currency = body.currency != null ? sanitizeText(body.currency, 10).toUpperCase() : existing.currency;
  const starting = body.starting_balance != null ? num(body.starting_balance, existing.starting_balance) : existing.starting_balance;
  const current = body.current_balance != null ? num(body.current_balance, existing.current_balance) : existing.current_balance;
  await env.DB.prepare(
    `UPDATE wallets SET name=?, currency=?, starting_balance=?, current_balance=? WHERE id=?`
  ).bind(name, currency, starting, current, id).run();
  const wallet = await env.DB.prepare(`SELECT * FROM wallets WHERE id=?`).bind(id).first();
  return json({ wallet }, 200, cors);
}

async function deleteWallet(id, env, cors) {
  const existing = await env.DB.prepare(`SELECT id FROM wallets WHERE id = ?`).bind(id).first();
  if (!existing) return json({ error: 'Wallet not found' }, 404, cors);
  await env.DB.prepare(`DELETE FROM transactions WHERE wallet_id = ?`).bind(id).run();
  await env.DB.prepare(`DELETE FROM wallets WHERE id = ?`).bind(id).run();
  return json({ ok: true }, 200, cors);
}

/* -------------------- transactions -------------------- */
function normalizeType(t) {
  const v = String(t || '').toLowerCase();
  return v === 'income' ? 'income' : 'expense';
}

function normalizeDate(input) {
  if (!input) return nowIso();
  const d = new Date(input);
  if (isNaN(d.getTime())) return nowIso();
  return d.toISOString();
}

async function listTransactions(url, env, cors) {
  const walletId = url.searchParams.get('walletId');
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');
  const category = url.searchParams.get('category');
  const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') || '200', 10) || 200, 1), 1000);
  const offset = Math.max(parseInt(url.searchParams.get('offset') || '0', 10) || 0, 0);

  const where = [];
  const args = [];
  if (walletId) { where.push('t.wallet_id = ?'); args.push(walletId); }
  if (from) { where.push('t.occurred_at >= ?'); args.push(new Date(from).toISOString()); }
  if (to) { where.push('t.occurred_at <= ?'); args.push(new Date(to).toISOString()); }
  if (category) { where.push('t.category = ?'); args.push(category); }
  const whereSql = where.length ? ('WHERE ' + where.join(' AND ')) : '';

  const sql = `SELECT t.id, t.wallet_id, w.name as wallet_name, t.type, t.amount, t.category, t.note,
                      t.occurred_at, t.source, t.raw_message, t.created_at
               FROM transactions t
               JOIN wallets w ON w.id = t.wallet_id
               ${whereSql}
               ORDER BY t.occurred_at DESC, t.created_at DESC
               LIMIT ? OFFSET ?`;
  const { results } = await env.DB.prepare(sql).bind(...args, limit, offset).all();
  return json({ transactions: results }, 200, cors);
}

async function getTransaction(id, env, cors) {
  const row = await env.DB.prepare(
    `SELECT t.*, w.name as wallet_name FROM transactions t JOIN wallets w ON w.id=t.wallet_id WHERE t.id=?`
  ).bind(id).first();
  if (!row) return json({ error: 'Transaction not found' }, 404, cors);
  return json({ transaction: row }, 200, cors);
}

async function createTransaction(request, env, cors) {
  const body = await readJson(request);
  const wallet_id = String(body.wallet_id || '');
  if (!wallet_id) return json({ error: 'wallet_id is required' }, 400, cors);
  const wallet = await env.DB.prepare(`SELECT * FROM wallets WHERE id = ?`).bind(wallet_id).first();
  if (!wallet) return json({ error: 'Wallet not found' }, 404, cors);

  const type = normalizeType(body.type);
  const amount = Math.abs(num(body.amount, NaN));
  if (!Number.isFinite(amount) || amount <= 0) return json({ error: 'amount must be a positive number' }, 400, cors);
  const category = sanitizeText(body.category || (type === 'income' ? 'Income' : 'Other'), 60) || 'Other';
  const note = sanitizeText(body.note || '', 300);
  const occurred_at = normalizeDate(body.occurred_at);
  const source = body.source === 'ai' ? 'ai' : 'manual';
  const raw_message = body.raw_message ? sanitizeText(body.raw_message, 1000) : null;
  const id = uid();
  const created_at = nowIso();

  const delta = type === 'income' ? amount : -amount;
  const newBalance = num(wallet.current_balance, 0) + delta;

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO transactions (id, wallet_id, type, amount, category, note, occurred_at, source, raw_message, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(id, wallet_id, type, amount, category, note, occurred_at, source, raw_message, created_at),
    env.DB.prepare(`UPDATE wallets SET current_balance = ? WHERE id = ?`).bind(newBalance, wallet_id),
  ]);

  const tx = await env.DB.prepare(
    `SELECT t.*, w.name as wallet_name FROM transactions t JOIN wallets w ON w.id=t.wallet_id WHERE t.id=?`
  ).bind(id).first();
  return json({ transaction: tx, wallet_balance: newBalance }, 201, cors);
}

async function updateTransaction(id, request, env, cors) {
  const old = await env.DB.prepare(`SELECT * FROM transactions WHERE id = ?`).bind(id).first();
  if (!old) return json({ error: 'Transaction not found' }, 404, cors);
  const body = await readJson(request);

  const type = body.type !== undefined ? normalizeType(body.type) : old.type;
  const amount = body.amount !== undefined ? Math.abs(num(body.amount, NaN)) : num(old.amount, NaN);
  if (!Number.isFinite(amount) || amount <= 0) return json({ error: 'amount must be a positive number' }, 400, cors);
  const category = body.category !== undefined ? (sanitizeText(body.category, 60) || 'Other') : old.category;
  const note = body.note !== undefined ? sanitizeText(body.note, 300) : old.note;
  const occurred_at = body.occurred_at !== undefined ? normalizeDate(body.occurred_at) : old.occurred_at;
  const wallet_id = body.wallet_id !== undefined ? String(body.wallet_id || '') : old.wallet_id;
  if (!wallet_id) return json({ error: 'wallet_id is required' }, 400, cors);
  if (!(await getWalletById(env, wallet_id))) return json({ error: 'Wallet not found' }, 404, cors);

  const linked = await env.DB.prepare(`SELECT * FROM savings_contributions WHERE transaction_id = ?`).bind(id).first();
  if (linked && type !== old.type) {
    return json({ error: 'Type cannot be changed on a transaction linked to a savings contribution' }, 400, cors);
  }
  let linkedCard = null;
  try { linkedCard = await env.DB.prepare(`SELECT * FROM credit_card_entries WHERE transaction_id = ?`).bind(id).first(); } catch (_) {}
  if (linkedCard) {
    // Keep card entry in sync for simple edits; safest to require delete/recreate for complex cases.
    // But we'll sync amount/wallet/date/note.
    if (type !== 'expense') return json({ error: 'Credit card payment transactions must remain an expense' }, 400, cors);
  }

  const oldDelta = old.type === 'income' ? num(old.amount, 0) : -num(old.amount, 0);
  const newDelta = type === 'income' ? amount : -amount;
  const statements = [
    env.DB.prepare(
      `UPDATE transactions SET wallet_id=?, type=?, amount=?, category=?, note=?, occurred_at=? WHERE id=?`
    ).bind(wallet_id, type, amount, category, note, occurred_at, id),
    ...(await walletUpdateStmts(env, [[old.wallet_id, -oldDelta], [wallet_id, newDelta]])),
  ];
  if (linked && (amount !== num(old.amount, 0) || wallet_id !== old.wallet_id)) {
    statements.push(env.DB.prepare(`UPDATE savings_contributions SET amount=?, wallet_id=? WHERE id=?`)
      .bind(amount, wallet_id, linked.id));
  }
  if (linkedCard) {
    // ensure card not overpaid after edit
    const { results: cardEntries } = await env.DB.prepare(`SELECT kind, amount, id FROM credit_card_entries WHERE card_id = ?`).bind(linkedCard.card_id).all();
    let used = 0;
    for (const e of cardEntries) { if (e.id === linkedCard.id) continue; used += (e.kind === 'charge' ? num(e.amount,0) : -num(e.amount,0)); }
    used = Math.max(0, used);
    // this entry is a payment; increasing payment means used decreases
    if (amount - used > 0.005) return json({ error: `Payment exceeds used balance (${used.toFixed(2)} used)` }, 400, cors);
    statements.push(env.DB.prepare(`UPDATE credit_card_entries SET amount=?, wallet_id=?, note=?, occurred_at=? WHERE id=?`)
      .bind(amount, wallet_id, note, occurred_at, linkedCard.id));
  }
  await env.DB.batch(statements);
  if (linked) await recalcGoal(env, linked.goal_id);

  const tx = await env.DB.prepare(
    `SELECT t.*, w.name as wallet_name FROM transactions t JOIN wallets w ON w.id=t.wallet_id WHERE t.id=?`
  ).bind(id).first();
  return json({ transaction: tx }, 200, cors);
}

async function deleteTransaction(id, env, cors) {
  const tx = await env.DB.prepare(`SELECT * FROM transactions WHERE id = ?`).bind(id).first();
  if (!tx) return json({ error: 'Transaction not found' }, 404, cors);

  const linkedContrib = await env.DB.prepare(
    `SELECT id, goal_id FROM savings_contributions WHERE transaction_id = ?`
  ).bind(id).first();
  let linkedCardEntry = null;
  try {
    linkedCardEntry = await env.DB.prepare(`SELECT id FROM credit_card_entries WHERE transaction_id = ?`).bind(id).first();
  } catch (_) { /* migration not applied yet */ }

  const statements = [env.DB.prepare(`DELETE FROM transactions WHERE id = ?`).bind(id)];
  let walletBalance = null;

  if (tx.wallet_id) {
    const wallet = await env.DB.prepare(`SELECT current_balance FROM wallets WHERE id = ?`).bind(tx.wallet_id).first();
    if (wallet) {
      const delta = tx.type === 'income' ? -num(tx.amount, 0) : num(tx.amount, 0);
      walletBalance = num(wallet.current_balance, 0) + delta;
      statements.push(env.DB.prepare(`UPDATE wallets SET current_balance = ? WHERE id = ?`).bind(walletBalance, tx.wallet_id));
    }
  }

  if (linkedContrib) {
    statements.push(env.DB.prepare(`DELETE FROM savings_contributions WHERE id = ?`).bind(linkedContrib.id));
  }
  if (linkedCardEntry) {
    statements.push(env.DB.prepare(`DELETE FROM credit_card_entries WHERE id = ?`).bind(linkedCardEntry.id));
  }

  await env.DB.batch(statements);

  if (linkedContrib) await recalcGoal(env, linkedContrib.goal_id);

  return json({ ok: true, wallet_balance: walletBalance, savings_reversed: Boolean(linkedContrib), credit_card_reversed: Boolean(linkedCardEntry) }, 200, cors);
}

/* -------------------- dashboard -------------------- */
async function dashboard(url, env, cors) {
  const walletId = url.searchParams.get('walletId');
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');

  // Wallet scope
  let wallets;
  if (walletId) {
    const w = await env.DB.prepare(`SELECT * FROM wallets WHERE id=?`).bind(walletId).first();
    wallets = w ? [w] : [];
  } else {
    const res = await env.DB.prepare(`SELECT * FROM wallets ORDER BY created_at ASC`).all();
    wallets = res.results;
  }
  const currentMoney = wallets.reduce((s, w) => s + num(w.current_balance, 0), 0);

  const where = [];
  const args = [];
  if (walletId) { where.push('wallet_id = ?'); args.push(walletId); }
  if (from) { where.push('occurred_at >= ?'); args.push(new Date(from).toISOString()); }
  if (to) { where.push('occurred_at <= ?'); args.push(new Date(to).toISOString()); }
  const whereSql = where.length ? ('WHERE ' + where.join(' AND ')) : '';
  const andSql = where.length ? ('AND ' + where.join(' AND ')) : '';

  // totals
  const totals = await env.DB.prepare(
    `SELECT
       COALESCE(SUM(CASE WHEN type='expense' THEN amount ELSE 0 END), 0) as total_spent,
       COALESCE(SUM(CASE WHEN type='income' THEN amount ELSE 0 END), 0) as total_income,
       COUNT(*) as tx_count
     FROM transactions ${whereSql}`
  ).bind(...args).first();

  // category breakdown (expenses only)
  const catRes = await env.DB.prepare(
    `SELECT category, COALESCE(SUM(amount),0) as total
     FROM transactions
     WHERE type='expense' ${andSql}
     GROUP BY category
     ORDER BY total DESC`
  ).bind(...args).all();

  // history by day (expenses)
  const histRes = await env.DB.prepare(
    `SELECT substr(occurred_at,1,10) as day, COALESCE(SUM(amount),0) as total
     FROM transactions
     WHERE type='expense' ${andSql}
     GROUP BY day
     ORDER BY day ASC
     LIMIT 120`
  ).bind(...args).all();

  // recent transactions
  const recentRes = await env.DB.prepare(
    `SELECT t.id, t.wallet_id, w.name as wallet_name, t.type, t.amount, t.category, t.note, t.occurred_at, t.source
     FROM transactions t JOIN wallets w ON w.id=t.wallet_id
     ${whereSql}
     ORDER BY t.occurred_at DESC, t.created_at DESC
     LIMIT 10`
  ).bind(...args).all();

  // all wallets list for filter (always return full list)
  const allWalletsRes = await env.DB.prepare(`SELECT id, name, currency, current_balance FROM wallets ORDER BY created_at ASC`).all();

  return json({
    scope: { walletId: walletId || null, from: from || null, to: to || null },
    current_money: currentMoney,
    total_spent: num(totals?.total_spent, 0),
    total_income: num(totals?.total_income, 0),
    tx_count: num(totals?.tx_count, 0),
    by_category: catRes.results,
    history: histRes.results,
    recent: recentRes.results,
    wallets: allWalletsRes.results,
  }, 200, cors);
}

/* -------------------- settings -------------------- */
async function getSettings(env, cors) {
  const { results } = await env.DB.prepare(`SELECT key, value FROM settings`).all();
  const obj = {};
  for (const r of results) obj[r.key] = r.value;
  if (!obj.currency) obj.currency = 'PHP';
  return json({ settings: obj }, 200, cors);
}

async function saveSettings(request, env, cors) {
  const body = await readJson(request);
  const allowed = ['currency'];
  const stmts = [];
  for (const k of allowed) {
    if (body[k] != null) {
      const v = sanitizeText(body[k], 40);
      stmts.push(env.DB.prepare(`INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`).bind(k, v));
    }
  }
  if (stmts.length) await env.DB.batch(stmts);
  return getSettings(env, cors);
}

/* -------------------- export -------------------- */
async function exportCsv(url, env, cors) {
  const walletId = url.searchParams.get('walletId');
  const where = [];
  const args = [];
  if (walletId) { where.push('t.wallet_id = ?'); args.push(walletId); }
  const whereSql = where.length ? ('WHERE ' + where.join(' AND ')) : '';
  const { results } = await env.DB.prepare(
    `SELECT t.occurred_at, t.type, t.amount, t.category, w.name as wallet, t.note, t.source
     FROM transactions t JOIN wallets w ON w.id=t.wallet_id
     ${whereSql}
     ORDER BY t.occurred_at DESC`
  ).bind(...args).all();
  const header = ['occurred_at','type','amount','category','wallet','note','source'];
  const esc = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const lines = [header.join(',')].concat(results.map(r => header.map(h => esc(r[h])).join(',')));
  return new Response(lines.join('\n'), {
    status: 200,
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="transactions.csv"', ...cors },
  });
}

/* -------------------- Import -------------------- */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const src = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; }
        else quoted = false;
      } else {
        field += c;
      }
    } else if (c === '"' && field === '') {
      quoted = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (c !== '\r') {
      field += c;
    }
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter(r => r.some(v => String(v).trim() !== ''));
}

function dedupeKey(walletId, occurredAt, type, amount, category, note) {
  return [
    walletId,
    occurredAt,
    type,
    Number(amount).toFixed(2),
    String(category || '').toLowerCase(),
    String(note || '').toLowerCase(),
  ].join('|');
}

async function importCsv(request, env, cors) {
  const body = await readJson(request);
  const csv = String(body.csv || '');
  if (!csv.trim()) return json({ error: 'csv is required' }, 400, cors);

  const rows = parseCsv(csv);
  if (rows.length < 2) return json({ error: 'CSV has no transaction rows' }, 400, cors);

  const header = rows[0].map(h => h.trim().toLowerCase());
  const required = ['occurred_at', 'type', 'amount', 'category', 'wallet', 'note', 'source'];
  const missing = required.filter(h => !header.includes(h));
  if (missing.length) return json({ error: 'Missing CSV columns: ' + missing.join(', ') }, 400, cors);
  const idx = Object.fromEntries(header.map((h, i) => [h, i]));

  const { results: wallets } = await env.DB.prepare(`SELECT * FROM wallets`).all();
  const walletByName = new Map(wallets.map(w => [w.name.trim().toLowerCase(), w]));

  const { results: existingTx } = await env.DB.prepare(
    `SELECT wallet_id, occurred_at, type, amount, category, note FROM transactions`
  ).all();
  const seen = new Set(existingTx.map(t => dedupeKey(
    t.wallet_id, t.occurred_at, t.type, t.amount, t.category, t.note
  )));

  const currencyRow = await env.DB.prepare(`SELECT value FROM settings WHERE key='currency'`).first();
  const defaultCurrency = sanitizeText(currencyRow?.value || 'PHP', 10).toUpperCase() || 'PHP';

  const inserts = [];
  const touchedWallets = new Map();
  let imported = 0;
  let skipped = 0;
  let wallets_created = 0;
  const createdAt = nowIso();

  for (const row of rows.slice(1)) {
    const get = key => String(row[idx[key]] == null ? '' : row[idx[key]]).trim();
    const walletName = sanitizeText(get('wallet'), 60);
    if (!walletName) { skipped++; continue; }

    let wallet = walletByName.get(walletName.toLowerCase());
    if (!wallet) {
      const id = uid();
      wallet = {
        id,
        name: walletName,
        currency: defaultCurrency,
        starting_balance: 0,
        current_balance: 0,
      };
      await env.DB.prepare(
        `INSERT INTO wallets (id, name, currency, starting_balance, current_balance, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).bind(id, wallet.name, wallet.currency, 0, 0, createdAt).run();
      walletByName.set(walletName.toLowerCase(), wallet);
      wallets_created++;
    }

    const type = normalizeType(get('type'));
    const amount = Math.abs(num(get('amount'), NaN));
    if (!Number.isFinite(amount) || amount <= 0) { skipped++; continue; }

    const occurred_at = normalizeDate(get('occurred_at'));
    const category = sanitizeText(get('category'), 60) || (type === 'income' ? 'Income' : 'Other');
    const note = sanitizeText(get('note'), 300);
    const source = get('source').toLowerCase() === 'ai' ? 'ai' : 'manual';
    const key = dedupeKey(wallet.id, occurred_at, type, amount, category, note);
    if (seen.has(key)) { skipped++; continue; }
    seen.add(key);

    inserts.push(env.DB.prepare(
      `INSERT INTO transactions (id, wallet_id, type, amount, category, note, occurred_at, source, raw_message, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(uid(), wallet.id, type, amount, category, note, occurred_at, source, null, createdAt));
    touchedWallets.set(wallet.id, wallet);
    imported++;
  }

  if (inserts.length) await env.DB.batch(inserts);

  for (const wallet of touchedWallets.values()) {
    const sums = await env.DB.prepare(
      `SELECT COALESCE(SUM(CASE WHEN type='income' THEN amount ELSE -amount END), 0) AS delta
       FROM transactions WHERE wallet_id = ?`
    ).bind(wallet.id).first();
    const finDelta = await financingWalletDelta(env, wallet.id);
    const balance = num(wallet.starting_balance, 0) + num(sums?.delta, 0) + finDelta;
    await env.DB.prepare(`UPDATE wallets SET current_balance = ? WHERE id = ?`).bind(balance, wallet.id).run();
  }

  const summary = {
    imported,
    skipped,
    wallets_created,
    total: rows.length - 1,
  };
  return json({ summary }, 200, cors);
}

/* -------------------- Categories -------------------- */
const DEFAULT_CATEGORIES = ['Food', 'Transport', 'Bills', 'Shopping', 'Health', 'Entertainment', 'Groceries', 'Education', 'Travel', 'Personal', 'Income', 'Other'];

async function getCategories(env) {
  try {
    const { results } = await env.DB.prepare(`SELECT name FROM categories ORDER BY name COLLATE NOCASE ASC`).all();
    if (results.length) return results.map(r => r.name);
  } catch (e) {
    console.warn('categories table unavailable, using defaults:', e.message);
  }
  return [...DEFAULT_CATEGORIES];
}

async function listCategories(env, cors) {
  return json({ categories: await getCategories(env) }, 200, cors);
}

async function createCategory(request, env, cors) {
  const body = await readJson(request);
  const name = sanitizeText(body.name, 60);
  if (!name) return json({ error: 'Category name is required' }, 400, cors);
  const categories = await getCategories(env);
  if (categories.some(c => c.toLowerCase() === name.toLowerCase())) {
    return json({ error: 'Category already exists' }, 409, cors);
  }
  if (categories.length >= 50) return json({ error: 'Maximum 50 categories' }, 400, cors);
  try {
    await env.DB.prepare(`INSERT INTO categories (name) VALUES (?)`).bind(name).run();
  } catch (e) {
    return json({ error: e.message || 'Could not add category' }, 400, cors);
  }
  return json({ categories: await getCategories(env) }, 201, cors);
}

async function deleteCategory(name, env, cors) {
  const categories = await getCategories(env);
  const match = categories.find(c => c.toLowerCase() === name.toLowerCase());
  if (!match) return json({ error: 'Category not found' }, 404, cors);
  if (categories.length <= 1) return json({ error: 'Keep at least one category' }, 400, cors);
  await env.DB.prepare(`DELETE FROM categories WHERE name = ?`).bind(match).run();
  return json({ categories: await getCategories(env) }, 200, cors);
}

/* -------------------- AI parse -------------------- */

async function aiParse(request, env, cors) {
  const body = await readJson(request);
  const message = sanitizeText(body.message, 1000);
  if (!message) return json({ error: 'message is required' }, 400, cors);

  // gather wallets/cards for context
  const { results: wallets } = await env.DB.prepare(`SELECT id, name, currency, current_balance FROM wallets ORDER BY created_at ASC`).all();
  let creditCards = [];
  try {
    const cc = await env.DB.prepare(`SELECT id, name, currency, limit_amount FROM credit_cards ORDER BY created_at ASC`).all();
    creditCards = cc.results || [];
  } catch (_) { /* migration not applied yet */ }
  if (!wallets.length && !creditCards.length) {
    return json({ error: 'No wallets or credit cards found. Create one first.' }, 400, cors);
  }

  const provider = (env.AI_PROVIDER || 'groq').toLowerCase();
  const apiKey = env.AI_API_KEY;
  if (!apiKey) {
    return json({ error: 'AI_API_KEY is not configured on the server. Set it with: wrangler secret put AI_API_KEY (or use the manual form).' }, 500, cors);
  }

  const walletNames = wallets.map(w => w.name);
  const cardNames = creditCards.map(c => c.name);
  const today = new Date().toISOString().slice(0, 10);
  const system = `You extract a spending/credit-card transaction from a user's message.
Return ONLY a JSON object (no markdown, no explanation) with these keys:
{
  "type": "expense" or "income",
  "amount": number (positive),
  "category": one of ${JSON.stringify(await getCategories(env))} or a short custom category,
  "walletName": one of ${JSON.stringify(walletNames)} or one of ${JSON.stringify(cardNames)} or null if not mentioned,
  "note": short description,
  "occurredAt": ISO 8601 datetime string (use ${today} if no date mentioned),
  "confidence": number from 0 to 1
}
Rules:
- amount must be a number, no currency symbols.
- If the message says "received", "salary", "income", "top up", "deposit" => type income. Otherwise expense.
- Credit card spending/charge uses type "expense" and walletName should be the credit card name.
- Credit card payment / "pay credit card" / "paid my card" / "bayad credit card" uses type "income" and walletName should be the credit card name (this means paying the card / adding back available credit). Use category "Bills" or "Payment".
- If wallet/card not mentioned, set walletName to null.
- category should best match the purchase.
- note should be concise.
- If you cannot extract an amount, set amount to null and confidence to 0.`;

  const user = `Message: ${message}\nKnown wallets: ${walletNames.join(', ') || '(none)'}\nKnown credit cards: ${cardNames.join(', ') || '(none)'}\nToday: ${today}`;

  let parsed;
  try {
    if (provider === 'gemini') {
      parsed = await callGemini(env, apiKey, system, user);
    } else {
      parsed = await callGroq(env, apiKey, system, user);
    }
  } catch (e) {
    return json({ error: 'AI parse failed: ' + (e.message || String(e)) }, 502, cors);
  }

  const result = normalizeParsed(parsed, wallets, creditCards);

  // Fallback: infer credit card when message clearly refers to a card.
  if ((!result.wallet_id || result.target_kind !== 'credit_card') && creditCards.length) {
    const msg = message.toLowerCase();
    const cardIntent = /(credit\s*card|\bcard payment\b|\bpay\b.*\bcard\b|\bcard\b.*\bpay\b|\bbayad\b.*\bcard\b|\bcc\b)/.test(msg);
    let inferred = null;
    if (cardIntent) {
      // try name match from message words
      inferred = creditCards.find(c => msg.includes(c.name.toLowerCase()));
      if (!inferred && creditCards.length === 1) inferred = creditCards[0];
    }
    if (inferred) {
      result.wallet_id = 'cc:' + inferred.id;
      result.wallet_name = inferred.name;
      result.wallet_match = result.wallet_match === 'missing' ? 'inferred' : result.wallet_match;
      result.target_kind = 'credit_card';
      const isPayment = /(pay|paid|bayad|payment|settle|bayaran)/.test(msg);
      const isCharge = /(charge|spent|spend|purchase|bili|gastos|use|used)/.test(msg);
      if (isPayment && !isCharge) {
        result.type = 'income';
        if (!result.category || result.category === 'Other') result.category = 'Payment';
      } else if (isCharge) {
        result.type = 'expense';
      }
      result.needs_review = !result.amount || result.confidence < 0.45;
      result.auto_apply = !!(result.amount && !result.needs_review);
    }
  }

  result.raw_message = message;
  result.provider = provider;
  return json({ parsed: result, wallets, creditCards }, 200, cors);
}

function normalizeParsed(p, wallets, creditCards = []) {
  const out = {};
  out.type = (String(p?.type || 'expense').toLowerCase() === 'income') ? 'income' : 'expense';
  const amt = Number(p?.amount);
  out.amount = (Number.isFinite(amt) && amt > 0) ? Math.round(amt * 100) / 100 : null;
  out.category = sanitizeText(p?.category || (out.type === 'income' ? 'Income' : 'Other'), 60) || 'Other';
  out.note = sanitizeText(p?.note || '', 200);
  // date
  let dt = p?.occurredAt ? new Date(p.occurredAt) : new Date();
  if (isNaN(dt.getTime())) dt = new Date();
  out.occurredAt = dt.toISOString();
  out.confidence = Math.max(0, Math.min(1, Number(p?.confidence) || 0));

  // wallet/card resolution
  const name = sanitizeText(p?.walletName || '', 60).toLowerCase();
  let matchedWallet = null;
  let matchedCard = null;
  if (name) {
    matchedCard = creditCards.find(c => c.name.toLowerCase() === name)
      || creditCards.find(c => c.name.toLowerCase().includes(name) || name.includes(c.name.toLowerCase()));
    if (!matchedCard) {
      matchedWallet = wallets.find(w => w.name.toLowerCase() === name)
        || wallets.find(w => w.name.toLowerCase().includes(name) || name.includes(w.name.toLowerCase()));
    }
  }
  // fallback to single wallet only when no card mentioned/matched and no wallets ambiguity
  if (!matchedWallet && !matchedCard && !name && wallets.length === 1 && creditCards.length === 0) matchedWallet = wallets[0];

  if (matchedCard) {
    out.wallet_id = 'cc:' + matchedCard.id;
    out.wallet_name = matchedCard.name;
    out.wallet_match = (name && matchedCard.name.toLowerCase() === name) ? 'exact' : 'fuzzy';
    out.target_kind = 'credit_card';
  } else if (matchedWallet) {
    out.wallet_id = matchedWallet.id;
    out.wallet_name = matchedWallet.name;
    out.wallet_match = (name && matchedWallet.name.toLowerCase() === name) ? 'exact' : (name ? 'fuzzy' : 'only');
    out.target_kind = 'wallet';
  } else {
    out.wallet_id = null;
    out.wallet_name = p?.walletName || null;
    out.wallet_match = name ? 'not_found' : 'missing';
    out.target_kind = null;
  }
  // credit card actions are safe to auto-apply when amount+card are clear
  const cardAuto = out.target_kind === 'credit_card' && out.amount && out.confidence >= 0.55;
  out.needs_review = !out.amount || !out.wallet_id || (out.target_kind === 'credit_card' ? out.confidence < 0.55 : out.confidence < 0.6);
  out.auto_apply = !!cardAuto;
  return out;
}

// Groq exposes different models to different accounts. Ask the API which models
// this key can use, then try them in order instead of relying on one hardcoded id.
let groqModelsCache = null;
let cachedGroqModel = null;

const GROQ_PREFERRED_MODELS = [
  'llama-3.1-8b-instant',
  'llama-3.3-70b-versatile',
  'openai/gpt-oss-20b',
  'openai/gpt-oss-120b',
  'llama-4-scout',
  'llama-4-maverick',
  'qwen/qwen3-32b',
  'moonshotai/kimi-k2-instruct',
  'gemma2-9b-it',
];

async function groqModelCandidates(env, apiKey) {
  const configured = env.AI_MODEL && env.AI_MODEL !== 'auto' ? [env.AI_MODEL] : [];
  let available = [];
  try {
    if (!groqModelsCache) {
      const resp = await fetch('https://api.groq.com/openai/v1/models', {
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      if (resp.ok) {
        const data = await resp.json();
        available = (data?.data || [])
          .map(m => m.id)
          .filter(id => typeof id === 'string' && !/(embed|whisper|tts|transcrib|guard)/i.test(id));
        groqModelsCache = available;
      }
    } else {
      available = groqModelsCache;
    }
  } catch {}
  const ordered = [
    ...configured,
    ...GROQ_PREFERRED_MODELS.filter(m => available.includes(m)),
    ...available,
  ];
  return [...new Set(ordered)];
}

async function groqChat(apiKey, model, system, user, jsonMode) {
  const body = {
    model,
    temperature: 0.1,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  };
  if (jsonMode) body.response_format = { type: 'json_object' };
  const resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify(body),
  });
  const data = await resp.json();
  if (!resp.ok) throw new Error(data?.error?.message || JSON.stringify(data));
  const content = data.choices?.[0]?.message?.content || '{}';
  return safeJsonParse(content);
}

async function callGroq(env, apiKey, system, user) {
  const candidates = await groqModelCandidates(env, apiKey);
  let lastError = null;
  for (const model of candidates) {
    for (const jsonMode of [true, false]) {
      try {
        const parsed = await groqChat(apiKey, model, system, user, jsonMode);
        cachedGroqModel = model;
        return parsed;
      } catch (e) {
        lastError = e;
        const msg = String(e?.message || e);
        // Model unsupported/inaccessible: try the next model.
        if (/does not exist|do not have access|not found|model.*not|invalid.*model/i.test(msg)) break;
        // Some models reject json mode; retry the same model without it.
        if (/response_format|json_object|not supported|unsupported/i.test(msg)) continue;
        // Auth/rate-limit/network errors should not be masked by model fallback.
        throw e;
      }
    }
  }
  throw lastError || new Error('No available Groq model');
}

async function callGemini(env, apiKey, system, user) {
  const model = env.AI_MODEL && env.AI_MODEL !== 'auto' ? env.AI_MODEL : 'gemini-1.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ parts: [{ text: user }] }],
      generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
    }),
  });
  const data = await resp.json();
  if (!resp.ok) throw new Error(data?.error?.message || JSON.stringify(data));
  const content = data.candidates?.[0]?.content?.parts?.map(p => p.text).join('') || '{}';
  return safeJsonParse(content);
}

function safeJsonParse(str) {
  try { return JSON.parse(str); } catch {
    // try to extract JSON object
    const m = String(str).match(/\{[\s\S]*\}/);
    if (m) { try { return JSON.parse(m[0]); } catch {} }
    return {};
  }
}

/* -------------------- Savings -------------------- */
function fmtAmount(value, currency) {
  const n = Math.round(num(value, 0) * 100) / 100;
  return `${currency || ''} ${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`.trim();
}

function fmtInterval(days) {
  if (days < 1) {
    const hours = Math.max(1, Math.round(days * 24));
    return `${hours} hour${hours === 1 ? '' : 's'}`;
  }
  const d = Math.round(days * 10) / 10;
  return `${d} day${d === 1 ? '' : 's'}`;
}

function computeForecast(goal, contributions) {
  const target = num(goal.target_amount, 0);
  const current = num(goal.current_amount, 0);
  const remaining = Math.max(0, target - current);
  const base = {
    status: 'empty',
    message: 'Add money to estimate when you will reach this target.',
    count: contributions.length,
    avg_amount: 0,
    avg_interval_days: null,
    daily_rate: 0,
    pace_per_week: 0,
    days_left: null,
    eta: null,
    completed_at: goal.completed_at || null,
  };
  if (remaining <= 0) return { ...base, status: 'completed', message: 'Target reached!' };
  if (!contributions.length) return base;

  const avgAmount = contributions.reduce((s, c) => s + num(c.amount, 0), 0) / contributions.length;
  base.avg_amount = Math.round(avgAmount * 100) / 100;
  if (contributions.length < 2) {
    return {
      ...base,
      status: 'need_more',
      message: `Average ${fmtAmount(base.avg_amount, goal.currency)} per deposit. Add one more contribution to estimate your completion date.`,
    };
  }

  const first = new Date(contributions[0].occurred_at).getTime();
  const last = new Date(contributions[contributions.length - 1].occurred_at).getTime();
  const spanDays = Math.max((last - first) / 86400000, 0.25);
  const intervalDays = Math.max(spanDays / (contributions.length - 1), 0.25);
  const dailyRate = avgAmount / intervalDays;
  const daysLeft = Math.max(1, Math.ceil(remaining / dailyRate));
  const eta = new Date(Date.now() + daysLeft * 86400000).toISOString().slice(0, 10);
  const pacePerWeek = Math.round(dailyRate * 7 * 100) / 100;
  const message =
    `At your recent pace (${fmtAmount(base.avg_amount, goal.currency)} every ${fmtInterval(intervalDays)}), ` +
    `you'll reach ${fmtAmount(target, goal.currency)} on ${eta} — about ${daysLeft} day${daysLeft === 1 ? '' : 's'} left.`;

  return {
    ...base,
    status: 'on_track',
    avg_interval_days: Math.round(intervalDays * 10) / 10,
    daily_rate: dailyRate,
    pace_per_week: pacePerWeek,
    days_left: daysLeft,
    eta,
    message,
  };
}

function buildSavingsChart(goal, contributions, forecast) {
  const target = num(goal.target_amount, 0);
  const current = num(goal.current_amount, 0);
  const actual = [];
  let cum = 0;
  for (const c of contributions) {
    cum += num(c.amount, 0);
    const d = String(c.occurred_at || nowIso()).slice(0, 10);
    actual.push({ d, v: Math.round(cum * 100) / 100 });
  }

  const projected = [];
  if (forecast && forecast.status === 'on_track' && forecast.eta && forecast.daily_rate > 0 && current < target) {
    const start = new Date();
    const startDay = start.toISOString().slice(0, 10);
    const etaDay = forecast.eta;
    const etaDate = new Date(etaDay + 'T00:00:00Z');
    const totalMs = Math.max(86400000, etaDate.getTime() - start.getTime());
    const totalDays = Math.max(1, Math.round(totalMs / 86400000));
    const steps = Math.min(10, Math.max(2, Math.ceil(totalDays / 7)));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const dt = new Date(start.getTime() + t * totalMs);
      const d = dt.toISOString().slice(0, 10);
      const v = Math.min(target, Math.round((current + (target - current) * t) * 100) / 100);
      projected.push({ d, v });
    }
    // ensure endpoints are exact
    if (projected.length) {
      projected[0] = { d: startDay, v: Math.round(current * 100) / 100 };
      projected[projected.length - 1] = { d: etaDay, v: target };
    }
  }

  return { actual, projected, target, current };
}

async function defaultCurrency(env) {
  const row = await env.DB.prepare(`SELECT value FROM settings WHERE key='currency'`).first();
  return sanitizeText(row?.value || 'PHP', 10).toUpperCase() || 'PHP';
}

async function recalcGoal(env, goalId) {
  const goal = await env.DB.prepare(`SELECT * FROM savings_goals WHERE id = ?`).bind(goalId).first();
  if (!goal) return null;
  const sum = await env.DB.prepare(
    `SELECT COALESCE(SUM(amount), 0) AS total FROM savings_contributions WHERE goal_id = ?`
  ).bind(goalId).first();
  const current = num(sum?.total, 0);
  const completedAt = current >= num(goal.target_amount, 0) ? (goal.completed_at || nowIso()) : null;
  await env.DB.prepare(`UPDATE savings_goals SET current_amount = ?, completed_at = ? WHERE id = ?`)
    .bind(current, completedAt, goalId).run();
  return { ...goal, current_amount: current, completed_at: completedAt };
}

async function listSavings(env, cors) {
  const cur = await defaultCurrency(env);
  const { results: goals } = await env.DB.prepare(`SELECT * FROM savings_goals ORDER BY created_at ASC`).all();
  const { results: contribs } = await env.DB.prepare(
    `SELECT c.*, w.name AS wallet_name
     FROM savings_contributions c
     LEFT JOIN wallets w ON w.id = c.wallet_id
     ORDER BY c.occurred_at ASC`
  ).all();
  const byGoal = new Map();
  for (const c of contribs) {
    if (!byGoal.has(c.goal_id)) byGoal.set(c.goal_id, []);
    byGoal.get(c.goal_id).push(c);
  }
  const out = goals.map(g => {
    const list = byGoal.get(g.id) || [];
    const recentPace = list.slice(-5);
    const forecast = computeForecast({ ...g, currency: g.currency || cur }, recentPace);
    return {
      ...g,
      currency: g.currency || cur,
      forecast,
      chart: buildSavingsChart({ ...g, currency: g.currency || cur }, list, forecast),
      contributions: recentPace.slice().reverse().map(c => ({
        id: c.id,
        amount: c.amount,
        wallet_id: c.wallet_id,
        wallet_name: c.wallet_name || null,
        note: c.note,
        occurred_at: c.occurred_at,
      })),
    };
  });
  return json({ goals: out }, 200, cors);
}

async function getSavingsGoal(id, env, cors) {
  const data = await listSavings(env, cors);
  const goals = await data.json();
  const g = (goals.goals || []).find(x => x.id === id);
  if (!g) return json({ error: 'Goal not found' }, 404, cors);
  return json({ goal: g }, 200, cors);
}

async function createSavingsGoal(request, env, cors) {
  const body = await readJson(request);
  const name = sanitizeText(body.name, 80);
  const target = num(body.target_amount, NaN);
  if (!name) return json({ error: 'Goal name is required' }, 400, cors);
  if (!Number.isFinite(target) || target <= 0) return json({ error: 'target_amount must be positive' }, 400, cors);
  const currency = sanitizeText(body.currency || await defaultCurrency(env), 10).toUpperCase() || 'PHP';
  const target_date = body.target_date ? sanitizeText(body.target_date, 10) : null;
  const id = uid();
  const created_at = nowIso();
  const goal = { id, name, target_amount: target, current_amount: 0, currency, target_date, created_at, completed_at: null };
  await env.DB.prepare(
    `INSERT INTO savings_goals (id, name, target_amount, current_amount, currency, target_date, created_at, completed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(id, name, target, 0, currency, target_date, created_at, null).run();
  return json({ goal }, 201, cors);
}

async function updateSavingsGoal(id, request, env, cors) {
  const existing = await env.DB.prepare(`SELECT * FROM savings_goals WHERE id = ?`).bind(id).first();
  if (!existing) return json({ error: 'Goal not found' }, 404, cors);
  const body = await readJson(request);
  const name = body.name != null ? sanitizeText(body.name, 80) : existing.name;
  if (!name) return json({ error: 'Goal name is required' }, 400, cors);
  const target = body.target_amount != null ? num(body.target_amount, NaN) : num(existing.target_amount, 0);
  if (!Number.isFinite(target) || target <= 0) return json({ error: 'target_amount must be positive' }, 400, cors);
  const target_date = body.target_date !== undefined ? (body.target_date ? sanitizeText(body.target_date, 10) : null) : existing.target_date;
  const completed_at = num(existing.current_amount, 0) >= target ? (existing.completed_at || nowIso()) : null;
  await env.DB.prepare(
    `UPDATE savings_goals SET name = ?, target_amount = ?, target_date = ?, completed_at = ? WHERE id = ?`
  ).bind(name, target, target_date, completed_at, id).run();
  return json({ goal: { ...existing, name, target_amount: target, target_date, completed_at } }, 200, cors);
}

async function deleteSavingsGoal(id, env, cors) {
  const existing = await env.DB.prepare(`SELECT id FROM savings_goals WHERE id = ?`).bind(id).first();
  if (!existing) return json({ error: 'Goal not found' }, 404, cors);
  await env.DB.prepare(`DELETE FROM savings_goals WHERE id = ?`).bind(id).run();
  return json({ ok: true }, 200, cors);
}

async function createSavingsContribution(goalId, request, env, cors) {
  const goal = await env.DB.prepare(`SELECT * FROM savings_goals WHERE id = ?`).bind(goalId).first();
  if (!goal) return json({ error: 'Goal not found' }, 404, cors);
  const body = await readJson(request);
  const amount = num(body.amount, NaN);
  if (!Number.isFinite(amount) || amount <= 0) return json({ error: 'amount must be positive' }, 400, cors);

  const walletId = body.wallet_id ? String(body.wallet_id) : null;
  let wallet = null;
  if (walletId) {
    wallet = await env.DB.prepare(`SELECT * FROM wallets WHERE id = ?`).bind(walletId).first();
    if (!wallet) return json({ error: 'Wallet not found' }, 404, cors);
  }

  const note = sanitizeText(body.note, 300);
  const occurred_at = normalizeDate(body.occurred_at);
  const id = uid();
  const txId = wallet ? uid() : null;
  const created_at = nowIso();

  const statements = [
    env.DB.prepare(
      `INSERT INTO savings_contributions (id, goal_id, amount, wallet_id, transaction_id, note, occurred_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(id, goalId, amount, walletId, txId, note, occurred_at, created_at),
  ];
  if (wallet) {
    statements.push(env.DB.prepare(
      `INSERT INTO transactions (id, wallet_id, type, amount, category, note, occurred_at, source, raw_message, created_at)
       VALUES (?, ?, 'expense', ?, 'Savings', ?, ?, 'manual', NULL, ?)`
    ).bind(txId, wallet.id, amount, `Savings: ${goal.name}`, occurred_at, created_at));
    statements.push(env.DB.prepare(
      `UPDATE wallets SET current_balance = ? WHERE id = ?`
    ).bind(num(wallet.current_balance, 0) - amount, wallet.id));
  }
  await env.DB.batch(statements);
  const updated = await recalcGoal(env, goalId);
  return json({ contribution: { id, goal_id: goalId, amount, wallet_id: walletId, note, occurred_at }, goal: updated }, 201, cors);
}

async function deleteSavingsContribution(id, env, cors) {
  const c = await env.DB.prepare(`SELECT * FROM savings_contributions WHERE id = ?`).bind(id).first();
  if (!c) return json({ error: 'Contribution not found' }, 404, cors);
  const statements = [env.DB.prepare(`DELETE FROM savings_contributions WHERE id = ?`).bind(id)];
  if (c.transaction_id) {
    const tx = await env.DB.prepare(`SELECT * FROM transactions WHERE id = ?`).bind(c.transaction_id).first();
    if (tx && tx.wallet_id) {
      statements.push(env.DB.prepare(
        `UPDATE wallets SET current_balance = ? WHERE id = ?`
      ).bind(num((await env.DB.prepare(`SELECT current_balance FROM wallets WHERE id = ?`).bind(tx.wallet_id).first())?.current_balance, 0) + num(tx.amount, 0), tx.wallet_id));
    }
    statements.push(env.DB.prepare(`DELETE FROM transactions WHERE id = ?`).bind(c.transaction_id));
  }
  await env.DB.batch(statements);
  await recalcGoal(env, c.goal_id);
  return json({ ok: true }, 200, cors);
}

/* -------------------- Financing (lending & debt) -------------------- */
// A lending record means money left your wallet (negative wallet effect);
// a debt record means money entered your wallet (positive wallet effect).
// Repayments move in the opposite direction. Setting wallet_id to null
// means no wallet balance is touched.
function recordWalletDelta(kind, amount) {
  return (kind === 'lending' ? -1 : 1) * num(amount, 0);
}

function paymentWalletDelta(kind, amount) {
  return -recordWalletDelta(kind, amount);
}

async function getWalletById(env, id) {
  if (!id) return null;
  return await env.DB.prepare(`SELECT * FROM wallets WHERE id = ?`).bind(id).first();
}

async function walletUpdateStmt(env, walletId, delta) {
  if (!walletId || !delta) return null;
  const w = await getWalletById(env, walletId);
  if (!w) return null;
  return env.DB.prepare(`UPDATE wallets SET current_balance = ? WHERE id = ?`)
    .bind(num(w.current_balance, 0) + delta, walletId);
}

async function walletUpdateStmts(env, pairs) {
  const totals = new Map();
  for (const [walletId, delta] of pairs) {
    if (!walletId || !delta) continue;
    totals.set(walletId, (totals.get(walletId) || 0) + delta);
  }
  const stmts = [];
  for (const [walletId, delta] of totals) {
    const stmt = await walletUpdateStmt(env, walletId, delta);
    if (stmt) stmts.push(stmt);
  }
  return stmts;
}

async function financingWalletDelta(env, walletId) {
  try {
    const rec = await env.DB.prepare(
      `SELECT COALESCE(SUM(CASE WHEN kind='lending' THEN -amount ELSE amount END), 0) AS delta
       FROM financing_records WHERE wallet_id = ?`
    ).bind(walletId).first();
    const pay = await env.DB.prepare(
      `SELECT COALESCE(SUM(CASE WHEN r.kind='lending' THEN p.amount ELSE -p.amount END), 0) AS delta
       FROM financing_payments p JOIN financing_records r ON r.id = p.record_id
       WHERE p.wallet_id = ?`
    ).bind(walletId).first();
    return num(rec?.delta, 0) + num(pay?.delta, 0);
  } catch {
    return 0;
  }
}

async function getFinancingRecord(id, env, cors) {
  const r = await env.DB.prepare(
    `SELECT r.*, w.name as wallet_name FROM financing_records r LEFT JOIN wallets w ON w.id = r.wallet_id WHERE r.id = ?`
  ).bind(id).first();
  if (!r) return json({ error: 'Financing record not found' }, 404, cors);
  return json({ record: r }, 200, cors);
}

async function listFinancing(env, cors) {
  const [{ results: records }, { results: payments }] = await Promise.all([
    env.DB.prepare(
      `SELECT r.*, w.name as wallet_name FROM financing_records r
       LEFT JOIN wallets w ON w.id = r.wallet_id
       ORDER BY r.created_at DESC, r.occurred_at DESC`
    ).all(),
    env.DB.prepare(
      `SELECT p.*, w.name as wallet_name FROM financing_payments p
       LEFT JOIN wallets w ON w.id = p.wallet_id
       ORDER BY p.occurred_at DESC, p.created_at DESC`
    ).all(),
  ]);
  return json({ records, payments }, 200, cors);
}

async function resolveFinancingWallet(env, value) {
  const walletId = value ? String(value) : null;
  if (walletId && !(await getWalletById(env, walletId))) {
    return { error: 'Wallet not found' };
  }
  return { walletId };
}

async function createFinancing(request, env, cors) {
  const body = await readJson(request);
  const kind = body.kind === 'debt' ? 'debt' : 'lending';
  const person = sanitizeText(body.person, 100);
  if (!person) return json({ error: 'Person name is required' }, 400, cors);
  const amount = Math.abs(num(body.amount, NaN));
  if (!Number.isFinite(amount) || amount <= 0) return json({ error: 'amount must be a positive number' }, 400, cors);

  const { walletId, error } = await resolveFinancingWallet(env, body.wallet_id);
  if (error) return json({ error }, 404, cors);

  const curRow = await env.DB.prepare(`SELECT value FROM settings WHERE key='currency'`).first();
  const currency = sanitizeText(body.currency || curRow?.value || 'PHP', 10).toUpperCase() || 'PHP';
  const note = sanitizeText(body.note || '', 300);
  const occurred_at = normalizeDate(body.occurred_at);
  const due_date = body.due_date ? sanitizeText(body.due_date, 10) : null;
  const id = uid();
  const created_at = nowIso();

  const statements = [
    env.DB.prepare(
      `INSERT INTO financing_records (id, kind, person, amount, settled_amount, wallet_id, currency, note, occurred_at, due_date, created_at)
       VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`
    ).bind(id, kind, person, amount, walletId, currency, note, occurred_at, due_date, created_at),
  ];
  const u = await walletUpdateStmt(env, walletId, recordWalletDelta(kind, amount));
  if (u) statements.push(u);
  await env.DB.batch(statements);

  const record = await env.DB.prepare(
    `SELECT r.*, w.name as wallet_name FROM financing_records r LEFT JOIN wallets w ON w.id = r.wallet_id WHERE r.id = ?`
  ).bind(id).first();
  return json({ record }, 201, cors);
}

async function updateFinancing(id, request, env, cors) {
  const old = await env.DB.prepare(`SELECT * FROM financing_records WHERE id = ?`).bind(id).first();
  if (!old) return json({ error: 'Financing record not found' }, 404, cors);
  const body = await readJson(request);

  const person = body.person !== undefined ? sanitizeText(body.person, 100) : old.person;
  if (!person) return json({ error: 'Person name is required' }, 400, cors);
  const amount = body.amount !== undefined ? Math.abs(num(body.amount, NaN)) : num(old.amount, NaN);
  if (!Number.isFinite(amount) || amount <= 0) return json({ error: 'amount must be a positive number' }, 400, cors);
  if (amount + 0.005 < num(old.settled_amount, 0)) {
    return json({ error: 'Amount cannot be less than already repaid' }, 400, cors);
  }
  let walletId = old.wallet_id;
  if (body.wallet_id !== undefined) {
    const resolved = await resolveFinancingWallet(env, body.wallet_id);
    if (resolved.error) return json({ error: resolved.error }, 404, cors);
    walletId = resolved.walletId;
  }
  const note = body.note !== undefined ? sanitizeText(body.note, 300) : old.note;
  const due_date = body.due_date !== undefined ? (body.due_date ? sanitizeText(body.due_date, 10) : null) : old.due_date;

  const statements = [
    env.DB.prepare(
      `UPDATE financing_records SET person=?, amount=?, wallet_id=?, note=?, due_date=? WHERE id=?`
    ).bind(person, amount, walletId, note, due_date, id),
  ];
  // Reverse old wallet effect, apply new one
  const updates = await walletUpdateStmts(env, [
    [old.wallet_id, -recordWalletDelta(old.kind, old.amount)],
    [walletId, recordWalletDelta(old.kind, amount)],
  ]);
  statements.push(...updates);
  await env.DB.batch(statements);

  const record = await env.DB.prepare(
    `SELECT r.*, w.name as wallet_name FROM financing_records r LEFT JOIN wallets w ON w.id = r.wallet_id WHERE r.id = ?`
  ).bind(id).first();
  return json({ record }, 200, cors);
}

async function deleteFinancing(id, env, cors) {
  const r = await env.DB.prepare(`SELECT * FROM financing_records WHERE id = ?`).bind(id).first();
  if (!r) return json({ error: 'Financing record not found' }, 404, cors);
  const { results: payments } = await env.DB.prepare(`SELECT * FROM financing_payments WHERE record_id = ?`).bind(id).all();

  const pairs = [[r.wallet_id, -recordWalletDelta(r.kind, r.amount)]];
  for (const p of payments) pairs.push([p.wallet_id, recordWalletDelta(r.kind, p.amount)]);
  const statements = [
    env.DB.prepare(`DELETE FROM financing_payments WHERE record_id = ?`).bind(id),
    env.DB.prepare(`DELETE FROM financing_records WHERE id = ?`).bind(id),
    ...(await walletUpdateStmts(env, pairs)),
  ];
  await env.DB.batch(statements);
  return json({ ok: true }, 200, cors);
}

async function createFinancingPayment(recordId, request, env, cors) {
  const r = await env.DB.prepare(`SELECT * FROM financing_records WHERE id = ?`).bind(recordId).first();
  if (!r) return json({ error: 'Financing record not found' }, 404, cors);
  const body = await readJson(request);
  const amount = Math.abs(num(body.amount, NaN));
  if (!Number.isFinite(amount) || amount <= 0) return json({ error: 'amount must be a positive number' }, 400, cors);
  const remaining = num(r.amount, 0) - num(r.settled_amount, 0);
  if (amount > remaining + 0.005) return json({ error: 'Payment exceeds remaining balance' }, 400, cors);

  const { walletId, error } = await resolveFinancingWallet(env, body.wallet_id);
  if (error) return json({ error }, 404, cors);

  const note = sanitizeText(body.note || '', 300);
  const occurred_at = normalizeDate(body.occurred_at);
  const id = uid();
  const created_at = nowIso();

  const statements = [
    env.DB.prepare(
      `INSERT INTO financing_payments (id, record_id, amount, wallet_id, note, occurred_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(id, recordId, amount, walletId, note, occurred_at, created_at),
    env.DB.prepare(`UPDATE financing_records SET settled_amount = settled_amount + ? WHERE id = ?`).bind(amount, recordId),
  ];
  const u = await walletUpdateStmt(env, walletId, paymentWalletDelta(r.kind, amount));
  if (u) statements.push(u);
  await env.DB.batch(statements);

  const payment = await env.DB.prepare(
    `SELECT p.*, w.name as wallet_name FROM financing_payments p LEFT JOIN wallets w ON w.id = p.wallet_id WHERE p.id = ?`
  ).bind(id).first();
  const record = await env.DB.prepare(`SELECT * FROM financing_records WHERE id = ?`).bind(recordId).first();
  return json({ payment, record }, 201, cors);
}

async function deleteFinancingPayment(id, env, cors) {
  const p = await env.DB.prepare(`SELECT * FROM financing_payments WHERE id = ?`).bind(id).first();
  if (!p) return json({ error: 'Payment not found' }, 404, cors);
  const r = await env.DB.prepare(`SELECT * FROM financing_records WHERE id = ?`).bind(p.record_id).first();
  if (!r) return json({ error: 'Financing record not found' }, 404, cors);

  const statements = [
    env.DB.prepare(`DELETE FROM financing_payments WHERE id = ?`).bind(id),
    env.DB.prepare(`UPDATE financing_records SET settled_amount = MAX(0, settled_amount - ?) WHERE id = ?`).bind(p.amount, p.record_id),
  ];
  const u = await walletUpdateStmt(env, p.wallet_id, -paymentWalletDelta(r.kind, p.amount));
  if (u) statements.push(u);
  await env.DB.batch(statements);
  return json({ ok: true }, 200, cors);
}

/* -------------------- Credit cards -------------------- */

function creditCardUsed(entries) {
  let used = 0;
  for (const e of entries || []) {
    const amt = num(e.amount, 0);
    if (e.kind === 'charge') used += amt;
    else if (e.kind === 'payment') used -= amt;
  }
  return Math.max(0, Math.round(used * 100) / 100);
}

async function listCreditCards(env, cors) {
  const { results: cards } = await env.DB.prepare(`SELECT * FROM credit_cards ORDER BY created_at DESC`).all();
  const { results: entries } = await env.DB.prepare(`
    SELECT e.*, w.name AS wallet_name, w.currency AS wallet_currency
    FROM credit_card_entries e
    LEFT JOIN wallets w ON w.id = e.wallet_id
    ORDER BY datetime(e.occurred_at) DESC, e.created_at DESC
  `).all();
  const byCard = new Map();
  for (const e of entries) {
    if (!byCard.has(e.card_id)) byCard.set(e.card_id, []);
    byCard.get(e.card_id).push(e);
  }
  const out = cards.map(c => {
    const list = byCard.get(c.id) || [];
    const used = creditCardUsed(list);
    const limit = num(c.limit_amount, 0);
    return { ...c, used_amount: used, available_amount: Math.max(0, Math.round((limit - used) * 100) / 100) };
  });
  return json({ cards: out, entries }, 200, cors);
}

async function createCreditCard(request, env, cors) {
  const body = await readJson(request);
  const name = sanitizeText(body.name, 80);
  const limitAmount = num(body.limit_amount, NaN);
  const currency = sanitizeText(body.currency, 10) || 'PHP';
  if (!name) return json({ error: 'Card name is required' }, 400, cors);
  if (!Number.isFinite(limitAmount) || limitAmount <= 0) return json({ error: 'Limit must be a positive number' }, 400, cors);
  const id = uid();
  await env.DB.prepare(`INSERT INTO credit_cards (id, name, limit_amount, currency) VALUES (?, ?, ?, ?)`)
    .bind(id, name, limitAmount, currency).run();
  const row = await env.DB.prepare(`SELECT * FROM credit_cards WHERE id = ?`).bind(id).first();
  return json({ card: { ...row, used_amount: 0, available_amount: limitAmount } }, 201, cors);
}

async function updateCreditCard(id, request, env, cors) {
  const existing = await env.DB.prepare(`SELECT * FROM credit_cards WHERE id = ?`).bind(id).first();
  if (!existing) return json({ error: 'Credit card not found' }, 404, cors);
  const body = await readJson(request);
  const name = sanitizeText(body.name ?? existing.name, 80);
  const limitAmount = body.limit_amount === undefined ? num(existing.limit_amount, 0) : num(body.limit_amount, NaN);
  if (!name) return json({ error: 'Card name is required' }, 400, cors);
  if (!Number.isFinite(limitAmount) || limitAmount <= 0) return json({ error: 'Limit must be a positive number' }, 400, cors);
  const { results: entries } = await env.DB.prepare(`SELECT kind, amount FROM credit_card_entries WHERE card_id = ?`).bind(id).all();
  const used = creditCardUsed(entries);
  if (limitAmount + 0.005 < used) return json({ error: `Limit cannot be lower than used amount (${used.toFixed(2)})` }, 400, cors);
  await env.DB.prepare(`UPDATE credit_cards SET name = ?, limit_amount = ? WHERE id = ?`).bind(name, limitAmount, id).run();
  const row = await env.DB.prepare(`SELECT * FROM credit_cards WHERE id = ?`).bind(id).first();
  return json({ card: { ...row, used_amount: used, available_amount: Math.max(0, Math.round((limitAmount - used) * 100) / 100) } }, 200, cors);
}

async function deleteCreditCard(id, env, cors) {
  const existing = await env.DB.prepare(`SELECT * FROM credit_cards WHERE id = ?`).bind(id).first();
  if (!existing) return json({ error: 'Credit card not found' }, 404, cors);
  const { results: entries } = await env.DB.prepare(`SELECT * FROM credit_card_entries WHERE card_id = ?`).bind(id).all();
  const stmts = [];
  const affectedWallets = new Set();
  for (const e of entries) {
    if (e.transaction_id) {
      stmts.push(env.DB.prepare(`DELETE FROM transactions WHERE id = ?`).bind(e.transaction_id));
      if (e.wallet_id) affectedWallets.add(e.wallet_id);
    } else if (e.kind === 'payment' && e.wallet_id) {
      stmts.push(...walletDeltaStatements(env, e.wallet_id, num(e.amount, 0)));
    }
  }
  for (const wid of affectedWallets) {
    stmts.push(env.DB.prepare(
      `UPDATE wallets
       SET current_balance = starting_balance + (
         SELECT COALESCE(SUM(CASE WHEN type='income' THEN amount ELSE -amount END), 0)
         FROM transactions WHERE wallet_id = ?
       )
       WHERE id = ?`
    ).bind(wid, wid));
  }
  stmts.push(env.DB.prepare(`DELETE FROM credit_card_entries WHERE card_id = ?`).bind(id));
  stmts.push(env.DB.prepare(`DELETE FROM credit_cards WHERE id = ?`).bind(id));
  await env.DB.batch(stmts);
  return json({ ok: true }, 200, cors);
}

async function createCreditCardEntry(cardId, request, env, cors) {
  const card = await env.DB.prepare(`SELECT * FROM credit_cards WHERE id = ?`).bind(cardId).first();
  if (!card) return json({ error: 'Credit card not found' }, 404, cors);
  const body = await readJson(request);
  const kind = body.kind === 'payment' ? 'payment' : (body.kind === 'charge' ? 'charge' : null);
  if (!kind) return json({ error: 'kind must be charge or payment' }, 400, cors);
  const amount = num(body.amount, NaN);
  const note = sanitizeText(body.note, 200);
  const occurredAt = normalizeDate(body.occurred_at);
  const walletId = kind === 'payment' ? await resolveWalletId(body.wallet_id, env) : null;
  if (!Number.isFinite(amount) || amount <= 0) return json({ error: 'Amount must be a positive number' }, 400, cors);

  const { results: entries } = await env.DB.prepare(`SELECT kind, amount FROM credit_card_entries WHERE card_id = ?`).bind(cardId).all();
  const used = creditCardUsed(entries);
  const limit = num(card.limit_amount, 0);
  if (kind === 'charge') {
    if (used + amount - limit > 0.005) return json({ error: `Charge exceeds available credit (${Math.max(0, limit - used).toFixed(2)} available)` }, 400, cors);
  } else {
    if (amount - used > 0.005) return json({ error: `Payment exceeds used balance (${used.toFixed(2)} used)` }, 400, cors);
  }

  const id = uid();
  const txId = (kind === 'payment' && walletId) ? uid() : null;
  const stmts = [];
  if (txId && walletId) {
    const txNote = note || `Credit card payment - ${card.name}`;
    stmts.push(env.DB.prepare(
      `INSERT INTO transactions (id, wallet_id, type, amount, category, note, occurred_at, source, raw_message)
       VALUES (?, ?, 'expense', ?, 'Credit Card expenses', ?, ?, 'credit_card', ?)`
    ).bind(txId, walletId, amount, txNote, occurredAt, JSON.stringify({ credit_card_entry_id: id, credit_card_id: cardId, kind: 'payment' })));
    // Recalc wallet from transactions source-of-truth (includes this tx).
    stmts.push(env.DB.prepare(
      `UPDATE wallets
       SET current_balance = starting_balance + (
         SELECT COALESCE(SUM(CASE WHEN type='income' THEN amount ELSE -amount END), 0)
         FROM transactions WHERE wallet_id = ?
       )
       WHERE id = ?`
    ).bind(walletId, walletId));
  }
  stmts.push(env.DB.prepare(`INSERT INTO credit_card_entries (id, card_id, kind, amount, wallet_id, note, occurred_at, transaction_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(id, cardId, kind, amount, walletId, note, occurredAt, txId));
  try {
    await env.DB.batch(stmts);
  } catch (e) {
    // Fallback for DBs missing migration 0006 (transaction_id column).
    if (txId && walletId && /no such column|transaction_id/i.test(String(e && e.message))) {
      const fallback = [
        env.DB.prepare(
          `INSERT INTO transactions (id, wallet_id, type, amount, category, note, occurred_at, source, raw_message)
           VALUES (?, ?, 'expense', ?, 'Credit Card expenses', ?, ?, 'credit_card', ?)`
        ).bind(txId, walletId, amount, note || `Credit card payment - ${card.name}`, occurredAt, JSON.stringify({ credit_card_entry_id: id, credit_card_id: cardId, kind: 'payment' })),
        env.DB.prepare(
          `UPDATE wallets
           SET current_balance = starting_balance + (
             SELECT COALESCE(SUM(CASE WHEN type='income' THEN amount ELSE -amount END), 0)
             FROM transactions WHERE wallet_id = ?
           )
           WHERE id = ?`
        ).bind(walletId, walletId),
        env.DB.prepare(`INSERT INTO credit_card_entries (id, card_id, kind, amount, wallet_id, note, occurred_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
          .bind(id, cardId, kind, amount, walletId, note, occurredAt),
      ];
      await env.DB.batch(fallback);
    } else if (!txId && /no such column|transaction_id/i.test(String(e && e.message))) {
      await env.DB.batch([
        env.DB.prepare(`INSERT INTO credit_card_entries (id, card_id, kind, amount, wallet_id, note, occurred_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
          .bind(id, cardId, kind, amount, walletId, note, occurredAt),
      ]);
    } else {
      throw e;
    }
  }
  const row = await env.DB.prepare(`
    SELECT e.*, w.name AS wallet_name, w.currency AS wallet_currency
    FROM credit_card_entries e LEFT JOIN wallets w ON w.id = e.wallet_id WHERE e.id = ?
  `).bind(id).first();
  return json({ entry: row }, 201, cors);
}

async function deleteCreditCardEntry(id, env, cors) {
  const row = await env.DB.prepare(`SELECT * FROM credit_card_entries WHERE id = ?`).bind(id).first();
  if (!row) return json({ error: 'Credit card entry not found' }, 404, cors);
  const stmts = [env.DB.prepare(`DELETE FROM credit_card_entries WHERE id = ?`).bind(id)];
  if (row.transaction_id) {
    stmts.push(env.DB.prepare(`DELETE FROM transactions WHERE id = ?`).bind(row.transaction_id));
    if (row.wallet_id) {
      stmts.push(env.DB.prepare(
        `UPDATE wallets
         SET current_balance = starting_balance + (
           SELECT COALESCE(SUM(CASE WHEN type='income' THEN amount ELSE -amount END), 0)
           FROM transactions WHERE wallet_id = ?
         )
         WHERE id = ?`
      ).bind(row.wallet_id, row.wallet_id));
    }
  } else if (row.kind === 'payment' && row.wallet_id) {
    // legacy payment entry (no linked transaction)
    stmts.push(...walletDeltaStatements(env, row.wallet_id, num(row.amount, 0)));
  }
  await env.DB.batch(stmts);
  return json({ ok: true }, 200, cors);
}

