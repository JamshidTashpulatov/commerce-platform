BEGIN;
-- A product can have several pictures. The first one is the cover and is also kept in image_url,
-- which the storefront already reads. An empty list means: only the cover in image_url, if any.
ALTER TABLE products ADD COLUMN media jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(media)='array' AND jsonb_array_length(media)<=12);
COMMIT;
