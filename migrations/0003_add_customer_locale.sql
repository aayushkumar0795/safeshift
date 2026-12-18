-- Customers pick a language for replies. Nullable, filled in later by the app.
ALTER TABLE customers ADD COLUMN locale text;
