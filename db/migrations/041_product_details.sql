BEGIN;
-- A product's long description, formatted in the admin editor, and its specifications.
-- The description is a closed list of blocks (paragraphs, headings, lists, bold, italic, links),
-- never HTML; lib/product-content.ts is the rule. Specifications are titled sections of
-- label/value rows. The short `description` stays for cards, search and the page summary.
ALTER TABLE products ADD COLUMN body jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE products ADD COLUMN specs jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE products ADD CONSTRAINT products_body_array CHECK (jsonb_typeof(body)='array');
ALTER TABLE products ADD CONSTRAINT products_specs_array CHECK (jsonb_typeof(specs)='array');
-- Where the product stands on its category page: 1 comes first. Empty keeps the old order
-- (newest first) after the numbered ones.
ALTER TABLE products ADD COLUMN position integer CHECK (position BETWEEN 1 AND 9999);
COMMIT;
