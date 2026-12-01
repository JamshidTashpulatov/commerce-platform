BEGIN;
-- A product's attributes can now change while it has variants. A variant that no longer fits is
-- switched off and keeps its old combination, so only active variants must be unique per combination.
DROP INDEX variant_dynamic_combination;
CREATE UNIQUE INDEX variant_dynamic_combination ON variants(store_id,product_id,option_values) WHERE active AND option_values <> '{}'::jsonb;
COMMIT;
