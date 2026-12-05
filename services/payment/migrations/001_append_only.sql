-- Database-level guarantee of the append-only ledger (PostgreSQL).
-- Run once after the tables exist:
--   psql "$DATABASE_URL" -f migrations/001_append_only.sql
CREATE OR REPLACE FUNCTION forbid_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'table % is append-only: % is forbidden', TG_TABLE_NAME, TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS payments_append_only ON payments;
CREATE TRIGGER payments_append_only
  BEFORE UPDATE OR DELETE ON payments
  FOR EACH ROW EXECUTE FUNCTION forbid_change();

DROP TRIGGER IF EXISTS payment_status_append_only ON payment_status_events;
CREATE TRIGGER payment_status_append_only
  BEFORE UPDATE OR DELETE ON payment_status_events
  FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- The application user can only read and insert.
REVOKE UPDATE, DELETE, TRUNCATE ON payments, payment_status_events FROM PUBLIC;
