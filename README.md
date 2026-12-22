# Spending Tracker (PWA + Cloudflare Workers/D1)

Personal spending tracker with a responsive PWA frontend (GitHub Pages) and a shared Cloudflare Workers + D1 (SQLite) backend.

## Features
- Dashboard: current money, spending history, category pie chart, wallet filter
- Wallets: multiple wallets, balances update on transactions
- Transactions: category, cost, wallet deducted, filters
- Add expense via in-app AI chat (free-tier LLM) with manual fallback
- Import transactions from an exported CSV (duplicates skipped; missing wallets created)
- Savings goals with contributions and recent-pace completion forecasts
- Light / Dark / System appearance setting (per device) with its own Settings tab
- Installable PWA (Add to Home Screen), shared data across devices

## Repo layout
- `web/` — static PWA frontend (deploy to GitHub Pages)
- `api/` — Cloudflare Worker + D1 migrations

## Setup

### 1. Backend (Cloudflare)
Prereqs: a Cloudflare account, Node.js, `npm`.

```bash
cd api
npm install
npx wrangler login
# create the D1 database (copy the database_id into wrangler.toml)
npx wrangler d1 create spending-tracker-db
# apply migrations (remote)
npx wrangler d1 migrations apply spending-tracker-db --remote
# set secrets
npx wrangler secret put APP_PIN          # your PIN for the app
npx wrangler secret put AI_API_KEY       # Groq (or Gemini) API key
npx wrangler secret put AI_PROVIDER      # "groq" (default) or "gemini"
# deploy
npx wrangler deploy
```

Before deploying, also edit `api/wrangler.toml` and set `ALLOWED_ORIGINS` to your GitHub Pages URL (and keep localhost for dev). Example:
`ALLOWED_ORIGINS = "https://<user>.github.io,http://localhost:5173"`.

Note the Worker URL (e.g. `https://spending-tracker-api.<you>.workers.dev`).

### 2. Frontend (GitHub Pages)
1. Edit `web/config.js` and set `API_BASE_URL` to your Worker URL.
2. Push this repo to GitHub.
3. In GitHub repo Settings → Pages → Source: GitHub Actions (or "Deploy from a branch" / `main` / `/web`).
   The included workflow deploys `web/` automatically on push to `main`.

### 3. Use
- Open the GitHub Pages URL on desktop or phone.
- On phone: browser menu → **Add to Home Screen** to install the PWA.
- Log in with your PIN. Add wallets, then log expenses via chat or the manual form.

## AI chat
The chat sends your message to the Worker, which calls a free-tier LLM to parse it into
`{type, amount, category, wallet, note, date}`. You confirm before saving.
- **Groq** (default): get a free key at https://console.groq.com
- **Gemini**: get a free key at https://aistudio.google.com

If AI is unavailable, use the manual Add form.

## Local dev
```bash
# backend
cd api
npm install
cp .dev.vars.example .dev.vars   # set APP_PIN (e.g. 1234); AI key optional
npx wrangler d1 migrations apply spending-tracker-db --local
npx wrangler dev

# frontend: serve web/ (any static server)
cd web && python3 -m http.server 5173
```
`web/config.js` already defaults to `http://localhost:8787` for local dev. Open `http://localhost:5173`.
The local Worker test used PIN `1234` in `.dev.vars`; the AI chat needs a real key (or use the manual form).

## Notes
- Single-user app protected by a PIN. Data is stored in your D1 database.
- "Current money" = sum of wallet balances. Expenses deduct; income/top-ups add.
- Default currency: PHP (change in Settings).
- UI font: Corbel (Regular/Light/Bold) bundled in `web/fonts/`. Only redistribute if you have the rights to do so.
