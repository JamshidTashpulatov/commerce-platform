BEGIN;
-- Orders get a short sequential number per store (№1, №2, …) for contracts and lists.
-- Existing orders are numbered by creation time; new ones get the next number from a trigger, so the
-- staff form and the website checkout both receive one without passing it.
ALTER TABLE orders ADD COLUMN number integer;
UPDATE orders o SET number=n.rn
  FROM (SELECT id,row_number() OVER (PARTITION BY store_id ORDER BY created_at,id) AS rn FROM orders) n
  WHERE n.id=o.id;
ALTER TABLE orders ALTER COLUMN number SET NOT NULL;
ALTER TABLE orders ADD CONSTRAINT order_number_positive CHECK(number>0);
ALTER TABLE orders ADD CONSTRAINT order_number_unique UNIQUE(store_id,number);

CREATE FUNCTION assign_order_number() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- One writer per store at a time, so two orders never take the same number.
  PERFORM pg_advisory_xact_lock(hashtext('order_number:'||NEW.store_id::text));
  SELECT coalesce(max(number),0)+1 INTO NEW.number FROM orders WHERE store_id=NEW.store_id;
  RETURN NEW;
END $$;
CREATE TRIGGER order_number_assign BEFORE INSERT ON orders FOR EACH ROW EXECUTE FUNCTION assign_order_number();

-- How the buyer came to the shop ("Izzatning tanishi"): optional, sealed like the name and phone.
ALTER TABLE customers ADD COLUMN relation_cipher text;
COMMIT;
