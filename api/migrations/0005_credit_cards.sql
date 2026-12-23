-- Credit cards: charges use limit only; payments can optionally deduct a wallet.
CREATE TABLE IF NOT EXISTS credit_cards (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  limit_amount REAL NOT NULL CHECK (limit_amount > 0),
  currency TEXT NOT NULL DEFAULT 'PHP',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS credit_card_entries (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('charge', 'payment')),
  amount REAL NOT NULL CHECK (amount > 0),
  wallet_id TEXT,
  note TEXT NOT NULL DEFAULT '',
  occurred_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (card_id) REFERENCES credit_cards(id) ON DELETE CASCADE,
  FOREIGN KEY (wallet_id) REFERENCES wallets(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_credit_card_entries_card ON credit_card_entries(card_id, occurred_at DESC);
