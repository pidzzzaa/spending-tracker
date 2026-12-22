-- User-editable categories
CREATE TABLE IF NOT EXISTS categories (
  name TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO categories (name) VALUES
  ('Food'), ('Transport'), ('Bills'), ('Shopping'), ('Health'),
  ('Entertainment'), ('Groceries'), ('Education'), ('Travel'),
  ('Personal'), ('Income'), ('Other');
