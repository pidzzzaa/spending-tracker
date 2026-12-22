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
        if (request.method === 'DELETE') return await deleteTransaction(txMatch[1], env, cors);
        if (request.method === 'GET') return await getTransaction(txMatch[1], env, cors);
      }

      // Dashboard
      if (path === '/api/dashboard' && request.method === 'GET') return await dashboard(url, env, cors);

      // Settings
      if (path === '/api/settings' && request.method === 'GET') return await getSettings(env, cors);
      if (path === '/api/settings' && request.method === 'POST') return await saveSettings(request, env, cors);

      // AI parse
      if (path === '/api/ai/parse' && request.method === 'POST') return await aiParse(request, env, cors);

      // Export
      if (path === '/api/export.csv' && request.method === 'GET') return await exportCsv(url, env, cors);

      // Import
      if (path === '/api/import' && request.method === 'POST') return await importCsv(request, env, cors);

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

async function deleteTransaction(id, env, cors) {
  const tx = await env.DB.prepare(`SELECT * FROM transactions WHERE id = ?`).bind(id).first();
  if (!tx) return json({ error: 'Transaction not found' }, 404, cors);
  const wallet = await env.DB.prepare(`SELECT * FROM wallets WHERE id = ?`).bind(tx.wallet_id).first();
  // reverse the effect
  if (wallet) {
    const delta = tx.type === 'income' ? -num(tx.amount) : num(tx.amount);
    const newBalance = num(wallet.current_balance, 0) + delta;
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM transactions WHERE id = ?`).bind(id),
      env.DB.prepare(`UPDATE wallets SET current_balance = ? WHERE id = ?`).bind(newBalance, wallet.id),
    ]);
    return json({ ok: true, wallet_balance: newBalance }, 200, cors);
  }
  await env.DB.prepare(`DELETE FROM transactions WHERE id = ?`).bind(id).run();
  return json({ ok: true }, 200, cors);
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
    const balance = num(wallet.starting_balance, 0) + num(sums?.delta, 0);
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

/* -------------------- AI parse -------------------- */
const CATEGORIES = ['Food', 'Transport', 'Bills', 'Shopping', 'Health', 'Entertainment', 'Groceries', 'Education', 'Travel', 'Personal', 'Income', 'Other'];

async function aiParse(request, env, cors) {
  const body = await readJson(request);
  const message = sanitizeText(body.message, 1000);
  if (!message) return json({ error: 'message is required' }, 400, cors);

  // gather wallets for context
  const { results: wallets } = await env.DB.prepare(`SELECT id, name, currency, current_balance FROM wallets ORDER BY created_at ASC`).all();
  if (!wallets.length) {
    return json({ error: 'No wallets found. Create a wallet first so the expense can be deducted.' }, 400, cors);
  }

  const provider = (env.AI_PROVIDER || 'groq').toLowerCase();
  const apiKey = env.AI_API_KEY;
  if (!apiKey) {
    return json({ error: 'AI_API_KEY is not configured on the server. Set it with: wrangler secret put AI_API_KEY (or use the manual form).' }, 500, cors);
  }

  const walletNames = wallets.map(w => w.name);
  const today = new Date().toISOString().slice(0, 10);
  const system = `You extract a spending transaction from a user's message.
Return ONLY a JSON object (no markdown, no explanation) with these keys:
{
  "type": "expense" or "income",
  "amount": number (positive),
  "category": one of ${JSON.stringify(CATEGORIES)} or a short custom category,
  "walletName": one of ${JSON.stringify(walletNames)} or null if not mentioned,
  "note": short description,
  "occurredAt": ISO 8601 datetime string (use ${today} if no date mentioned),
  "confidence": number from 0 to 1
}
Rules:
- amount must be a number, no currency symbols.
- If the message says "received", "salary", "income", "top up", "deposit" => type income. Otherwise expense.
- If wallet not mentioned, set walletName to null.
- category should best match the purchase.
- note should be concise (what was bought/paid).
- If you cannot extract an amount, set amount to null and confidence to 0.`;

  const user = `Message: ${message}\nKnown wallets: ${walletNames.join(', ')}\nToday: ${today}`;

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

  // normalize + resolve wallet
  const result = normalizeParsed(parsed, wallets);
  result.raw_message = message;
  result.provider = provider;
  return json({ parsed: result, wallets }, 200, cors);
}

function normalizeParsed(p, wallets) {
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

  // wallet resolution
  const name = sanitizeText(p?.walletName || '', 60).toLowerCase();
  let matched = null;
  if (name) {
    matched = wallets.find(w => w.name.toLowerCase() === name)
      || wallets.find(w => w.name.toLowerCase().includes(name) || name.includes(w.name.toLowerCase()));
  }
  // fallback to single wallet
  if (!matched && wallets.length === 1) matched = wallets[0];
  out.wallet_id = matched ? matched.id : null;
  out.wallet_name = matched ? matched.name : (p?.walletName || null);
  out.wallet_match = matched ? (name && matched.name.toLowerCase() === name ? 'exact' : (name ? 'fuzzy' : 'only')) : (name ? 'not_found' : 'missing');
  out.needs_review = !out.amount || !out.wallet_id || out.confidence < 0.6;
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
