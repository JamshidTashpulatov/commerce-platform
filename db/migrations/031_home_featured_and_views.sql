BEGIN;
-- The four product tiles under the home page banner, chosen in the staff workspace.
-- One row per store. Order is the tile order. Fewer than four, or a product that is no
-- longer published, is filled with the automatic choice on the home page.
CREATE TABLE home_featured (
 store_id uuid PRIMARY KEY REFERENCES stores(id),
 product_ids uuid[] NOT NULL DEFAULT '{}' CHECK(cardinality(product_ids)<=4 AND array_position(product_ids,NULL) IS NULL),
 revision integer NOT NULL DEFAULT 0 CHECK(revision>=0),
 updated_by uuid NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(store_id,updated_by) REFERENCES memberships(store_id,account_id)
);

-- Product page views for the "Mashhur mahsulotlar" shelf. A visitor counts once per product per
-- day: visitor_hash is HMAC(daily salt, address + user agent). No address is ever stored, and a
-- day's salt is deleted soon after, so hashes cannot be linked across days.
CREATE TABLE product_view_salts (
 store_id uuid NOT NULL REFERENCES stores(id),
 day date NOT NULL,
 salt bytea NOT NULL CHECK(octet_length(salt)=32),
 PRIMARY KEY(store_id,day)
);
CREATE TABLE product_views (
 store_id uuid NOT NULL,
 product_id uuid NOT NULL,
 day date NOT NULL,
 visitor_hash text NOT NULL CHECK(visitor_hash ~ '^[0-9a-f]{64}$'),
 PRIMARY KEY(store_id,product_id,day,visitor_hash),
 FOREIGN KEY(store_id) REFERENCES stores(id),
 FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE CASCADE
);
CREATE INDEX product_views_day_idx ON product_views(store_id,day,product_id);
COMMIT;
