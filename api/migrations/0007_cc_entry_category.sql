-- Categorize credit card charges so card spending can be broken down by category.
ALTER TABLE credit_card_entries ADD COLUMN category TEXT NOT NULL DEFAULT 'Other';
