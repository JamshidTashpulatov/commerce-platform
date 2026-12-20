BEGIN;
-- A website order is paid for either from the investors' pool or privately. A private order has no
-- investors: its receipts (initial, full and monthly payments) go to the private cash book and nothing
-- is distributed. NULL is the old behaviour (investors) for orders that existed before the choice.
ALTER TABLE orders ADD COLUMN funding_mode text CHECK(funding_mode IN ('investors','private'));
ALTER TABLE orders ADD CONSTRAINT private_funding_website_only CHECK(funding_mode IS DISTINCT FROM 'private' OR source='website');

-- No investor can be put on a private order, whatever path writes the allocation.
CREATE FUNCTION reject_private_funding() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM orders WHERE store_id=NEW.store_id AND id=NEW.order_id AND funding_mode='private') THEN
  RAISE EXCEPTION 'private order cannot be funded by investors' USING ERRCODE='check_violation';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER order_funding_not_private BEFORE INSERT OR UPDATE ON order_funding_allocations
 FOR EACH ROW EXECUTE FUNCTION reject_private_funding();

-- Receipts that belong to private orders, manual and monthly.
CREATE VIEW private_receipt_ids AS
 SELECT r.store_id,r.id FROM order_manual_receipts r JOIN orders o ON o.store_id=r.store_id AND o.id=r.order_id WHERE o.funding_mode='private'
 UNION ALL
 SELECT r.store_id,r.id FROM installment_receipts r
 JOIN installment_schedule s ON s.store_id=r.store_id AND s.id=r.schedule_id
 JOIN installment_contracts k ON k.store_id=s.store_id AND k.id=s.contract_id
 JOIN orders o ON o.store_id=k.store_id AND o.id=k.order_id WHERE o.funding_mode='private';

-- Every recorded movement stays in all_fund_movements; the investors' cash book leaves out private
-- receipts, which make up the private cash book.
ALTER VIEW recorded_fund_movements RENAME TO all_fund_movements;
CREATE VIEW recorded_fund_movements AS
 SELECT m.* FROM all_fund_movements m
 WHERE NOT (m.kind IN ('initial_receipt','cash_sale_receipt','manual_receipt_reversal','monthly_receipt','monthly_receipt_reversal')
  AND EXISTS(SELECT 1 FROM private_receipt_ids p WHERE p.store_id=m.store_id AND p.id=m.source_id));
CREATE VIEW private_fund_movements AS
 SELECT m.* FROM all_fund_movements m
 WHERE m.kind IN ('initial_receipt','cash_sale_receipt','manual_receipt_reversal','monthly_receipt','monthly_receipt_reversal')
  AND EXISTS(SELECT 1 FROM private_receipt_ids p WHERE p.store_id=m.store_id AND p.id=m.source_id);
COMMIT;
