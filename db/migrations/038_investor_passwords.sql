BEGIN;
-- Investors can also sign in at /investor with their sign-in phone and a password the system
-- generates. Only the owner or an administrator issues one; issuing a new one replaces the old one
-- (nobody needs the previous password) and ends the investor's password sessions.
CREATE TABLE investor_credentials (
 store_id uuid NOT NULL, account_id uuid NOT NULL,
 salt bytea NOT NULL CHECK(octet_length(salt)=16),
 password_hash bytea NOT NULL CHECK(octet_length(password_hash)=64),
 attempts integer NOT NULL DEFAULT 0, window_start timestamptz NOT NULL DEFAULT now(),
 set_by uuid NOT NULL, set_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(store_id,account_id),
 FOREIGN KEY(store_id,account_id) REFERENCES memberships(store_id,account_id),
 FOREIGN KEY(store_id,set_by) REFERENCES memberships(store_id,account_id)
);
-- A store-wide budget of attempts, like admin_login_limits.
CREATE TABLE investor_login_limits (
 store_id uuid PRIMARY KEY REFERENCES stores(id), attempts integer NOT NULL, window_start timestamptz NOT NULL
);
COMMIT;
