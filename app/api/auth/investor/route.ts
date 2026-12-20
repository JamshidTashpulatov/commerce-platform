import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { database, configuredStoreId } from "../../../../lib/server/db";
import { cookieOptions, sessionCookie } from "../../../../lib/server/auth";
import { privateHeaders, sameOrigin, smallJson } from "../../../../lib/server/http";
import { adminPhone, signInPhoneLookup } from "../../../../lib/server/sign-in-phone";
import { derivePassword, normalizedPassword } from "../../../../lib/server/password";
export const runtime = "nodejs";

const reply = (error: string, status: number) => NextResponse.json({ error }, { status, headers: privateHeaders });
const denied = () => reply("Telefon raqam yoki parol noto‘g‘ri.", 401);
const slowDown = () => reply("Urinishlar soni ko‘paydi. Keyinroq qayta urinib ko‘ring.", 429);
const week = 7 * 24 * 60 * 60;

/** Investor sign-in at /investor: the sign-in phone and the password the administrator issued. */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return reply("Ruxsat yo‘q", 403);
  const b = await smallJson(request);
  const phone = adminPhone(b?.phone);
  const password = typeof b?.password === "string" ? normalizedPassword(b.password) : "";
  if (!phone || !password || password.length > 64) return reply("Telefon raqam va parolni tekshiring.", 400);
  try {
    const store = configuredStoreId();
    const pool = database();
    const budget = await pool.query(
      `INSERT INTO investor_login_limits(store_id,attempts,window_start) VALUES($1,1,now())
      ON CONFLICT (store_id) DO UPDATE SET
      attempts=CASE WHEN investor_login_limits.window_start<=now()-interval '1 minute' THEN 1 ELSE investor_login_limits.attempts+1 END,
      window_start=CASE WHEN investor_login_limits.window_start<=now()-interval '1 minute' THEN now() ELSE investor_login_limits.window_start END
      WHERE investor_login_limits.attempts<60 OR investor_login_limits.window_start<=now()-interval '1 minute' RETURNING store_id`,
      [store]
    );
    if (!budget.rowCount) return slowDown();
    const lookup = signInPhoneLookup(store, phone);
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      const row = (
        await c.query(
          `SELECT k.account_id,k.salt,k.password_hash,k.attempts,k.window_start<=now()-interval '15 minutes' AS expired
        FROM account_sign_in_phones p JOIN memberships m ON m.store_id=p.store_id AND m.account_id=p.account_id AND m.role='investor'
        JOIN investor_credentials k ON k.store_id=p.store_id AND k.account_id=p.account_id
        WHERE p.store_id=$1 AND p.phone_lookup=$2 FOR UPDATE OF k`,
          [store, lookup]
        )
      ).rows[0];
      if (row && !row.expired && row.attempts >= 10) {
        await c.query("ROLLBACK");
        return slowDown();
      }
      // An unknown phone costs the same work as a wrong password.
      const key = await derivePassword(password, row?.salt ?? Buffer.alloc(16));
      if (!row || !timingSafeEqual(key, row.password_hash)) {
        if (row)
          await c.query(
            `UPDATE investor_credentials SET attempts=CASE WHEN $3 THEN 1 ELSE attempts+1 END,
          window_start=CASE WHEN $3 THEN now() ELSE window_start END WHERE store_id=$1 AND account_id=$2`,
            [store, row.account_id, row.expired]
          );
        await c.query("COMMIT");
        return denied();
      }
      await c.query("UPDATE investor_credentials SET attempts=0,window_start=now() WHERE store_id=$1 AND account_id=$2", [store, row.account_id]);
      const token = randomBytes(32).toString("base64url");
      await c.query(`INSERT INTO sessions(token_hash,account_id,password_store_id,expires_at) VALUES($1,$2,$3,now()+interval '7 days')`, [createHash("sha256").update(token).digest("hex"), row.account_id, store]);
      await c.query("INSERT INTO audit_events(store_id,actor_id,action,entity_type,entity_id) VALUES($1,$2,'investor_password_sign_in','account',$2)", [store, row.account_id]);
      await c.query("COMMIT");
      const res = NextResponse.json({ ok: true }, { headers: privateHeaders });
      res.cookies.set(sessionCookie, token, { ...cookieOptions, maxAge: week });
      return res;
    } catch {
      await c.query("ROLLBACK");
      throw new Error("LOGIN_FAILED");
    } finally {
      c.release();
    }
  } catch {
    return reply("Kirish xizmati vaqtincha mavjud emas.", 503);
  }
}
