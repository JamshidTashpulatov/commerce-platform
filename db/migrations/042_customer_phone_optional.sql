-- A customer may be saved before their phone is known (older contracts have none on paper).
-- The phone stays unique per store when it is there, and its two columns are filled together.
BEGIN;
ALTER TABLE customers ALTER COLUMN phone_cipher DROP NOT NULL;
ALTER TABLE customers ALTER COLUMN phone_lookup DROP NOT NULL;
ALTER TABLE customers ADD CONSTRAINT customer_phone_pair CHECK((phone_cipher IS NULL)=(phone_lookup IS NULL));
COMMIT;
