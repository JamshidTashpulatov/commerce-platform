BEGIN;
-- Profit distribution (docs/PROFIT-DISTRIBUTION.md). From net profit 5% each goes to Ehson,
-- Buxgalteriya and the seller; the other 85% to the funding investors by funding, each part split
-- between the investor and the company by the investor's tariff; the company part equally to the
-- founders. Distributed amounts are in cents. Prices, payments and capital stay whole dollars.

-- An investor's own share of their part, in basis points. History is kept; the latest row is current.
CREATE TABLE investor_tariffs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 store_id uuid NOT NULL,investor_account_id uuid NOT NULL,
 investor_bps integer NOT NULL CHECK(investor_bps BETWEEN 0 AND 10000),
 set_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(store_id,investor_account_id) REFERENCES memberships(store_id,account_id),
 FOREIGN KEY(store_id,set_by) REFERENCES memberships(store_id,account_id)
);
CREATE INDEX investor_tariffs_current_idx ON investor_tariffs(store_id,investor_account_id,created_at DESC);

-- Who shares the company part, in a fixed order. A founder who funds a product keeps their whole part.
CREATE TABLE founders (
 store_id uuid NOT NULL,account_id uuid NOT NULL,position integer NOT NULL CHECK(position>0),
 added_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(store_id,account_id),UNIQUE(store_id,position),
 FOREIGN KEY(store_id,account_id) REFERENCES memberships(store_id,account_id),
 FOREIGN KEY(store_id,added_by) REFERENCES memberships(store_id,account_id)
);

-- Frozen for a sold order when its profit is first distributed: percentages, each funding investor's
-- tariff and the founders at that moment. Later changes of tariffs or founders do not touch it.
CREATE TABLE order_profit_terms (
 store_id uuid NOT NULL,order_id uuid NOT NULL,
 ehson_bps integer NOT NULL CHECK(ehson_bps BETWEEN 0 AND 10000),
 buxgalteriya_bps integer NOT NULL CHECK(buxgalteriya_bps BETWEEN 0 AND 10000),
 seller_bps integer NOT NULL CHECK(seller_bps BETWEEN 0 AND 10000),
 investors jsonb NOT NULL CHECK(jsonb_typeof(investors)='array' AND jsonb_array_length(investors)>0),
 founders jsonb NOT NULL CHECK(jsonb_typeof(founders)='array'),
 frozen_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(store_id,order_id),
 CHECK(ehson_bps+buxgalteriya_bps+seller_bps<=10000),
 FOREIGN KEY(store_id,order_id) REFERENCES orders(store_id,id)
);

-- How each receipt of a cash sale divides into returned principal and profit (whole dollars).
-- The principal part is written to investor_initial_returns, like an instalment's initial payment.
CREATE TABLE cash_receipt_postings (
 store_id uuid NOT NULL,order_id uuid NOT NULL,receipt_id uuid NOT NULL,
 principal_uzs bigint NOT NULL CHECK(principal_uzs>=0),
 profit_uzs bigint NOT NULL CHECK(profit_uzs>=0),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(store_id,receipt_id),
 FOREIGN KEY(store_id,order_id,receipt_id) REFERENCES order_manual_receipts(store_id,order_id,id)
);

-- One line per receipt and beneficiary, in cents. A line can be minus one cent when the cumulative
-- rounding moves a cent from one beneficiary to another.
CREATE TABLE profit_ledger (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 store_id uuid NOT NULL,order_id uuid NOT NULL,
 source text NOT NULL CHECK(source IN ('monthly','cash')),
 receipt_id uuid NOT NULL,
 beneficiary text NOT NULL CHECK(beneficiary IN ('ehson','buxgalteriya','seller','investor','founder')),
 account_id uuid,
 amount_cents bigint NOT NULL CHECK(amount_cents<>0),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK((beneficiary IN ('investor','founder'))=(account_id IS NOT NULL)),
 FOREIGN KEY(store_id,order_id) REFERENCES orders(store_id,id),
 FOREIGN KEY(store_id,account_id) REFERENCES memberships(store_id,account_id)
);
CREATE UNIQUE INDEX profit_ledger_line_idx ON profit_ledger(store_id,source,receipt_id,beneficiary,COALESCE(account_id,'00000000-0000-0000-0000-000000000000'::uuid));
CREATE INDEX profit_ledger_order_idx ON profit_ledger(store_id,order_id);
CREATE INDEX profit_ledger_account_idx ON profit_ledger(store_id,account_id) WHERE account_id IS NOT NULL;
-- A reversed receipt drops out of every balance, as reversed receipts do everywhere else.
CREATE VIEW active_profit_ledger AS
 SELECT l.* FROM profit_ledger l
 WHERE (l.source='monthly' AND NOT EXISTS(SELECT 1 FROM installment_receipt_reversals v WHERE v.store_id=l.store_id AND v.receipt_id=l.receipt_id))
    OR (l.source='cash' AND NOT EXISTS(SELECT 1 FROM order_receipt_reversals v WHERE v.store_id=l.store_id AND v.receipt_id=l.receipt_id));

-- Investor movements no longer carry profit: the profit an investor receives is in the ledger, in cents.
CREATE OR REPLACE VIEW investor_report_movements AS
 SELECT store_id,investor_account_id,id,event_type,amount_uzs,created_at FROM investor_capital_events
 UNION ALL
 SELECT i.store_id,i.investor_account_id,i.receipt_id,'principal_return',i.amount_uzs,i.created_at FROM investor_initial_returns i
 UNION ALL
 SELECT i.store_id,i.investor_account_id,i.receipt_id,'principal_correction',-i.amount_uzs,v.created_at
 FROM investor_initial_returns i JOIN order_receipt_reversals v ON v.store_id=i.store_id AND v.receipt_id=i.receipt_id
 UNION ALL
 SELECT a.store_id,a.investor_account_id,a.receipt_id,e.kind,e.amount,e.at FROM investor_monthly_allocations a
 JOIN installment_receipts r ON r.store_id=a.store_id AND r.id=a.receipt_id
 LEFT JOIN installment_receipt_reversals v ON v.store_id=a.store_id AND v.receipt_id=a.receipt_id
 CROSS JOIN LATERAL (VALUES ('principal_return',a.principal_uzs,r.received_at),('principal_correction',-a.principal_uzs,v.created_at)) e(kind,amount,at)
 WHERE e.amount<>0 AND e.at IS NOT NULL;
COMMIT;
