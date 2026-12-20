BEGIN;
-- An instalment order sold "on debt" ("Qarzga"): no investor pays for it at sale time. Its initial
-- and monthly payments wait undistributed until the administrator later assigns investors from the
-- "Qarzlar" page, when those payments go to them as if they had funded it from the start.
ALTER TABLE orders ADD COLUMN on_debt boolean NOT NULL DEFAULT false,
 ADD COLUMN debt_marked_at timestamptz, ADD COLUMN debt_settled_at timestamptz;
-- A private order never comes back to investors, so it cannot wait for them either.
ALTER TABLE orders ADD CONSTRAINT debt_not_private CHECK(NOT on_debt OR funding_mode IS DISTINCT FROM 'private');
CREATE INDEX orders_open_debts_idx ON orders(store_id) WHERE on_debt AND debt_settled_at IS NULL;
COMMIT;
