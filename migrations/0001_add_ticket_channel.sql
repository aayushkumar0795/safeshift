-- Record where a ticket came from. Nullable with no default, so existing rows are not rewritten.
ALTER TABLE tickets ADD COLUMN channel text;
