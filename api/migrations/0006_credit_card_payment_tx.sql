-- Link wallet transactions created when paying a credit card from a wallet.
ALTER TABLE credit_card_entries ADD COLUMN transaction_id TEXT;
CREATE INDEX IF NOT EXISTS idx_credit_card_entries_tx ON credit_card_entries(transaction_id);
