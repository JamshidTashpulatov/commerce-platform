import "server-only";
import { database } from "./db";
import { postMonthlyAllocation } from "./monthly-posting";

/**
 * After a debt order gets its investors, posts the monthly payments it took while it waited, oldest
 * first, as if they had been funded from the start. Runs after the initial returns are posted,
 * because the monthly split builds on them. Returns null, or why it could not post (nothing is
 * written then; the next settlement attempt or the order page shows it).
 */
export async function catchUpDebtReceipts(store: string, id: string): Promise<string | null> {
  const c = await database().connect();
  try {
    await c.query("BEGIN");
    const o = await c.query("SELECT sale_status,on_debt,debt_settled_at FROM orders WHERE store_id=$1 AND id=$2 FOR UPDATE", [store, id]);
    if (!o.rows[0]?.on_debt || !o.rows[0].debt_settled_at || o.rows[0].sale_status !== "sold") {
      await c.query("ROLLBACK");
      return null;
    }
    const funding = await c.query("SELECT investor_account_id FROM order_funding_allocations WHERE store_id=$1 AND order_id=$2 ORDER BY investor_account_id", [store, id]);
    for (const r of funding.rows) await c.query("SELECT 1 FROM memberships WHERE store_id=$1 AND account_id=$2 FOR UPDATE", [store, r.investor_account_id]);
    const receipts = (
      await c.query(
        `SELECT r.id,r.amount_uzs,EXISTS(SELECT 1 FROM investor_monthly_allocations a WHERE a.store_id=r.store_id AND a.receipt_id=r.id) AS posted
        FROM installment_receipts r JOIN installment_schedule s ON s.store_id=r.store_id AND s.id=r.schedule_id
        JOIN installment_contracts k ON k.store_id=s.store_id AND k.id=s.contract_id
        WHERE k.store_id=$1 AND k.order_id=$2
          AND NOT EXISTS(SELECT 1 FROM installment_receipt_reversals v WHERE v.store_id=r.store_id AND v.receipt_id=r.id)
        ORDER BY r.received_at,r.id`,
        [store, id],
      )
    ).rows;
    let through = BigInt(0);
    for (const r of receipts) {
      const amount = BigInt(r.amount_uzs);
      through += amount;
      if (r.posted) continue;
      // The same frozen weights a receipt of a funded sold order captures when it is recorded.
      await c.query(
        `INSERT INTO installment_receipt_funding_weights(store_id,receipt_id,investor_account_id,invested_uzs)
        SELECT $1,$3,a.investor_account_id,a.amount_uzs FROM order_funding_allocations a WHERE a.store_id=$1 AND a.order_id=$2
        ON CONFLICT DO NOTHING`,
        [store, id, r.id],
      );
      const error = await postMonthlyAllocation(c, store, id, r.id, amount, through);
      if (error) {
        await c.query("ROLLBACK");
        return error;
      }
    }
    await c.query("COMMIT");
    return null;
  } catch {
    await c.query("ROLLBACK");
    return "Oylik tushumlarni investorlarga taqsimlab bo‘lmadi";
  } finally {
    c.release();
  }
}
