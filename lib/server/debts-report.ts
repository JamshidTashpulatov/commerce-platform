import "server-only";
import { database } from "./db";
import { customerConfig } from "./customers";
import { fieldContext, unseal } from "./customer-crypto";

export type OpenDebt = {
  order_id: string; number: number; name: string; product: string | null; customer_name: string | null;
  sale_status: string; unfinished: boolean; cost_uzs: string; agreed_total_uzs: string; waiting_uzs: string; marked_at: string | null;
};
export type OverduePayment = {
  order_id: string; number: number; product: string | null; customer_name: string | null; customer_phone: string | null;
  sequence_no: number; term_months: number | null; due_date: string; days_late: number; amount_uzs: string; paid_uzs: string; remaining_uzs: string;
};

// The first product of an order, with "+N" when there are more, as in the orders list.
const productOf = `(SELECT p.name||CASE WHEN count(*) OVER ()>1 THEN ' +'||(count(*) OVER ()-1) ELSE '' END FROM order_items i
  JOIN variants v ON v.store_id=i.store_id AND v.id=i.variant_id JOIN products p ON p.store_id=v.store_id AND p.id=v.product_id
  WHERE i.store_id=o.store_id AND i.order_id=o.id ORDER BY i.id LIMIT 1)`;

// Buyer names and phones are sealed; they are opened only when the customer module is on.
function opener(store: string) {
  let key: Buffer | null = null;
  try { key = customerConfig().encryption; } catch {}
  return (cipher: string | null, id: string | null, field: "name" | "phone") => {
    if (!key || !cipher || !id) return null;
    try { return unseal(key, cipher, fieldContext(store, id, field)); } catch { return null; }
  };
}

// A settled debt whose waiting monthly payments could not all be posted to its investors yet.
const unfinished = `EXISTS(SELECT 1 FROM installment_contracts k JOIN installment_schedule s ON s.store_id=k.store_id AND s.contract_id=k.id
  JOIN installment_receipts x ON x.store_id=s.store_id AND x.schedule_id=s.id WHERE k.store_id=o.store_id AND k.order_id=o.id
  AND NOT EXISTS(SELECT 1 FROM installment_receipt_reversals v WHERE v.store_id=x.store_id AND v.receipt_id=x.id)
  AND NOT EXISTS(SELECT 1 FROM investor_monthly_allocations a WHERE a.store_id=x.store_id AND a.receipt_id=x.id))`;

/** Instalment orders marked "Qarzga" with no investors yet, and settled ones still to finish posting. */
export async function openDebts(store: string): Promise<OpenDebt[]> {
  const { rows } = await database().query(
    `SELECT o.id AS order_id,o.number,o.sale_status,(o.debt_settled_at IS NOT NULL) AS unfinished,o.debt_marked_at AS marked_at,t.cost_uzs::text,t.agreed_total_uzs::text,${productOf} AS product,
      cu.id AS customer_id,cu.name_cipher AS customer_cipher,wc.id AS checkout_id,wc.name_cipher AS checkout_cipher,
      (COALESCE((SELECT SUM(r.amount_uzs) FROM order_manual_receipts r WHERE r.store_id=o.store_id AND r.order_id=o.id AND r.kind='initial'
        AND NOT EXISTS(SELECT 1 FROM order_receipt_reversals v WHERE v.store_id=r.store_id AND v.receipt_id=r.id)),0)
      +COALESCE((SELECT SUM(x.amount_uzs) FROM installment_contracts k JOIN installment_schedule s ON s.store_id=k.store_id AND s.contract_id=k.id
        JOIN installment_receipts x ON x.store_id=s.store_id AND x.schedule_id=s.id WHERE k.store_id=o.store_id AND k.order_id=o.id
        AND NOT EXISTS(SELECT 1 FROM installment_receipt_reversals v WHERE v.store_id=x.store_id AND v.receipt_id=x.id)),0))::text AS waiting_uzs
    FROM orders o JOIN order_payment_terms t ON t.store_id=o.store_id AND t.order_id=o.id
    LEFT JOIN customers cu ON cu.store_id=o.store_id AND cu.id=o.customer_record_id
    LEFT JOIN website_checkouts wc ON wc.store_id=o.store_id AND wc.id=o.website_checkout_id
    WHERE o.store_id=$1 AND o.on_debt AND o.request_status<>'cancelled' AND (o.debt_settled_at IS NULL OR ${unfinished})
    ORDER BY o.debt_marked_at NULLS LAST,o.number LIMIT 500`,
    [store],
  );
  const open = opener(store);
  return rows.map(({ customer_id, customer_cipher, checkout_id, checkout_cipher, ...r }) => {
    const customer_name = open(customer_cipher, customer_id, "name") ?? open(checkout_cipher, checkout_id, "name");
    // The debt's name is made from the order, so nobody has to type one.
    const name = ["#" + r.number, r.product, customer_name].filter(Boolean).join(" · ");
    return { ...r, customer_name, name } as OpenDebt;
  });
}

/** Every instalment payment past its due date and not fully paid, oldest first. */
export async function overduePayments(store: string): Promise<OverduePayment[]> {
  const { rows } = await database().query(
    `WITH due AS (
      SELECT s.id,s.contract_id,s.sequence_no,s.due_date,s.amount_uzs,
        COALESCE((SELECT SUM(x.amount_uzs) FROM installment_receipts x WHERE x.store_id=s.store_id AND x.schedule_id=s.id
          AND NOT EXISTS(SELECT 1 FROM installment_receipt_reversals v WHERE v.store_id=x.store_id AND v.receipt_id=x.id)),0) AS paid
      FROM installment_schedule s WHERE s.store_id=$1 AND s.due_date<(now() AT TIME ZONE 'Asia/Tashkent')::date)
    SELECT o.id AS order_id,o.number,${productOf} AS product,d.sequence_no,t.term_months,d.due_date::text,
      ((now() AT TIME ZONE 'Asia/Tashkent')::date-d.due_date) AS days_late,d.amount_uzs::text,d.paid::text,(d.amount_uzs-d.paid)::text AS remaining_uzs,
      cu.id AS customer_id,cu.name_cipher AS customer_cipher,cu.phone_cipher AS customer_phone_cipher
    FROM due d JOIN installment_contracts k ON k.store_id=$1 AND k.id=d.contract_id AND k.status='active'
    JOIN orders o ON o.store_id=k.store_id AND o.id=k.order_id AND o.request_status<>'cancelled'
    LEFT JOIN order_payment_terms t ON t.store_id=o.store_id AND t.order_id=o.id
    LEFT JOIN customers cu ON cu.store_id=o.store_id AND cu.id=o.customer_record_id
    WHERE d.paid<d.amount_uzs ORDER BY d.due_date,o.number,d.sequence_no LIMIT 1000`,
    [store],
  );
  const open = opener(store);
  return rows.map(({ customer_id, customer_cipher, customer_phone_cipher, ...r }) => {
    const phone = open(customer_phone_cipher, customer_id, "phone");
    // Masked as everywhere in the workspace; the full number is on the customer's page.
    return { ...r, customer_name: open(customer_cipher, customer_id, "name"), customer_phone: phone ? phone.slice(0, 4) + " ••• •• " + phone.slice(-2) : null } as OverduePayment;
  });
}
