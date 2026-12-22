-- Financing: lending (money owed to you) and debt (money you owe)
CREATE TABLE IF NOT EXISTS financing_records (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('lending', 'debt')),
  person TEXT NOT NULL,
  amount REAL NOT NULL CHECK (amount > 0),
  settled_amount REAL NOT NULL DEFAULT 0,
  wallet_id TEXT,
  currency TEXT NOT NULL DEFAULT 'PHP',
  note TEXT NOT NULL DEFAULT '',
  occurred_at TEXT NOT NULL DEFAULT (datetime('now')),
  due_date TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (wallet_id) REFERENCES wallets(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS financing_payments (
  id TEXT PRIMARY KEY,
  record_id TEXT NOT NULL,
  amount REAL NOT NULL CHECK (amount > 0),
  wallet_id TEXT,
  note TEXT NOT NULL DEFAULT '',
  occurred_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (record_id) REFERENCES financing_records(id) ON DELETE CASCADE,
  FOREIGN KEY (wallet_id) REFERENCES wallets(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_financing_records_kind ON financing_records(kind);
CREATE INDEX IF NOT EXISTS idx_financing_payments_record ON financing_payments(record_id, occurred_at DESC);
