# Rotating CUSTOMER_DATA_KEY

Customer names, phones, passports, checkout contacts, investor sign-in phones and customer session
details are sealed with keys derived from `CUSTOMER_DATA_KEY`; phone lookups are HMACs from the same
root. Vercel stores the key as a sensitive value that cannot be read back, so keep a copy somewhere
safe when it is created.

Rotation without downtime:
1. Generate a new 64-character hex key and store it safely.
2. Set `CUSTOMER_DATA_KEY_NEXT` (new key) and `REKEY_TOKEN` (32+ random characters) in production and
   deploy. New data is now sealed with the next key; existing rows still use the current one.
3. `POST /api/maintenance/rekey` with header `x-rekey-token`. It moves every row to the next key in one
   transaction, recomputes phone lookups, checks that every value opens with the next key, and answers
   with counts only. Safe to repeat.
4. Overwrite `CUSTOMER_DATA_KEY` with the new key, delete `CUSTOMER_DATA_KEY_NEXT` and `REKEY_TOKEN`, and
   deploy. Then remove the maintenance route.

Rate-limit buckets in `website_checkout_attempts` are HMACs that cannot be moved; they expire within a day.

Last rotation: 2026-12-01. Three customer records moved; the maintenance route was removed afterwards.
The current key is kept in the owner's macOS Keychain as "Techs CUSTOMER_DATA_KEY".
