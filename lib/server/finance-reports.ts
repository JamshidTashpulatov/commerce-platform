import "server-only";
import { requireStoreRole } from "./auth";
import { configuredStoreId, database } from "./db";
import { maskedSignInPhone } from "./sign-in-phone";

/**
 * Read-only finance queries shared by the admin API routes and the server-rendered staff pages,
 * so a page can show its first data without a second round trip from the browser. Callers check
 * the role first; these functions only read.
 */

export type InvestorBalance = { account_id: string; name: string; contributed: string; withdrawn: string; distributed: string; allocated: string; returned: string; outstanding: string; available: string; phone_masked: string | null; sign_in: "linked" | "pending" | "none"; by_phone: boolean; has_password: boolean };

export async function investorBalances(store: string): Promise<InvestorBalance[]> {
  const { rows } = await database().query(
    `SELECT m.account_id,COALESCE(p.display_name,'Investor '||left(m.account_id::text,8)) AS name,
 COALESCE(e.contributed,0)::text AS contributed,COALESCE(e.withdrawn,0)::text AS withdrawn,COALESCE(e.distributed,0)::text AS distributed,
 COALESCE(a.allocated,0)::text AS allocated,COALESCE(a.returned,0)::text AS returned,COALESCE(a.outstanding,0)::text AS outstanding,(COALESCE(e.contributed,0)-COALESCE(e.withdrawn,0)-COALESCE(a.outstanding,0))::text AS available,
 s.phone_cipher,(acc.telegram_user_id IS NOT NULL) AS telegram_linked,(s.account_id IS NOT NULL) AS by_phone,EXISTS(SELECT 1 FROM investor_credentials k WHERE k.store_id=m.store_id AND k.account_id=m.account_id) AS has_password
 FROM memberships m LEFT JOIN investor_profiles p ON p.store_id=m.store_id AND p.account_id=m.account_id
 JOIN accounts acc ON acc.id=m.account_id
 LEFT JOIN account_sign_in_phones s ON s.store_id=m.store_id AND s.account_id=m.account_id
 LEFT JOIN LATERAL (SELECT SUM(amount_uzs) FILTER(WHERE event_type='contribution') AS contributed,SUM(amount_uzs) FILTER(WHERE event_type='withdrawal') AS withdrawn,SUM(amount_uzs) FILTER(WHERE event_type='distribution') AS distributed FROM investor_capital_events WHERE store_id=m.store_id AND investor_account_id=m.account_id) e ON true
 LEFT JOIN LATERAL (SELECT SUM(amount_uzs) AS allocated,SUM(returned_uzs) AS returned,SUM(outstanding_uzs) AS outstanding FROM investor_funding_balances WHERE store_id=m.store_id AND investor_account_id=m.account_id) a ON true
 WHERE m.store_id=$1 AND m.role='investor' ORDER BY name LIMIT 200`,
    [store]
  );
  // The sign-in phone leaves the server masked only; sign_in tells the admin whether Telegram is linked yet.
  return rows.map(({ phone_cipher, telegram_linked, by_phone, ...row }) => ({
    ...row,
    phone_masked: phone_cipher ? maskedSignInPhone(store, row.account_id, phone_cipher) : null,
    sign_in: telegram_linked ? "linked" : by_phone ? "pending" : "none",
    by_phone,
  })) as InvestorBalance[];
}

export const investorFundingEnabled = () => process.env.INVESTOR_FUNDING_ENABLED === "true";

export type FundSummary = { installment_schedule_balance_uzs: string; overdue_schedule_balance_uzs: string; scheduled_receipts_uzs: string; manual_receipts_uzs: string; net_contributed_capital_uzs: string; allocated_principal_uzs: string; returned_principal_uzs: string; outstanding_principal_uzs: string; available_principal_uzs: string; recorded_distributions_uzs: string; recorded_fund_net_uzs: string };

export async function fundSummary(store: string): Promise<FundSummary> {
  const { rows } = await database().query(
    `
      WITH schedules AS (
        SELECT s.id,s.amount_uzs,s.due_date,COALESCE(SUM(r.amount_uzs) FILTER(WHERE v.receipt_id IS NULL),0) AS received
        FROM installment_schedule s
        JOIN installment_contracts c ON c.store_id=s.store_id AND c.id=s.contract_id
        LEFT JOIN installment_receipts r ON r.store_id=s.store_id AND r.schedule_id=s.id
        LEFT JOIN installment_receipt_reversals v ON v.store_id=r.store_id AND v.receipt_id=r.id
        WHERE s.store_id=$1 AND c.status='active' GROUP BY s.id
      )
      SELECT
      COALESCE((SELECT SUM(amount_uzs-received) FROM schedules),0)::text AS installment_schedule_balance_uzs,
      COALESCE((SELECT SUM(amount_uzs-received) FROM schedules WHERE due_date < (now() AT TIME ZONE 'Asia/Tashkent')::date AND amount_uzs>received),0)::text AS overdue_schedule_balance_uzs,
      COALESCE((SELECT SUM(r.amount_uzs) FROM installment_receipts r LEFT JOIN installment_receipt_reversals v ON v.store_id=r.store_id AND v.receipt_id=r.id WHERE r.store_id=$1 AND v.receipt_id IS NULL),0)::text AS scheduled_receipts_uzs,
      COALESCE((SELECT SUM(r.amount_uzs) FROM order_manual_receipts r LEFT JOIN order_receipt_reversals v ON v.store_id=r.store_id AND v.receipt_id=r.id WHERE r.store_id=$1 AND v.receipt_id IS NULL),0)::text AS manual_receipts_uzs,
      COALESCE((SELECT SUM(CASE event_type WHEN 'contribution' THEN amount_uzs WHEN 'withdrawal' THEN -amount_uzs ELSE 0 END) FROM investor_capital_events WHERE store_id=$1),0)::text AS net_contributed_capital_uzs,
      COALESCE((SELECT SUM(amount_uzs) FROM investor_funding_balances WHERE store_id=$1),0)::text AS allocated_principal_uzs,
      COALESCE((SELECT SUM(returned_uzs) FROM investor_funding_balances WHERE store_id=$1),0)::text AS returned_principal_uzs,
      COALESCE((SELECT SUM(outstanding_uzs) FROM investor_funding_balances WHERE store_id=$1),0)::text AS outstanding_principal_uzs,
      (COALESCE((SELECT SUM(CASE event_type WHEN 'contribution' THEN amount_uzs WHEN 'withdrawal' THEN -amount_uzs ELSE 0 END) FROM investor_capital_events WHERE store_id=$1),0)-COALESCE((SELECT SUM(outstanding_uzs) FROM investor_funding_balances WHERE store_id=$1),0))::text AS available_principal_uzs,
      COALESCE((SELECT SUM(amount_uzs) FROM investor_capital_events WHERE store_id=$1 AND event_type='distribution'),0)::text AS recorded_distributions_uzs,
      COALESCE((SELECT SUM(amount_uzs) FROM recorded_fund_movements WHERE store_id=$1),0)::text AS recorded_fund_net_uzs
    `,
    [store]
  );
  return rows[0] as FundSummary;
}

export type ProfitDistributionData = {
  totals: { ehson_cents: string; buxgalteriya_cents: string; seller_cents: string; investors_cents: string; company_cents: string };
  founders: { account_id: string; name: string; company_cents: string; own_cents: string }[];
  investors: { account_id: string; name: string; cents: string }[];
  history: { order_id: string; source: string; receipt_id: string; at: string; product: string | null; total_cents: string; ehson_cents: string; buxgalteriya_cents: string; seller_cents: string; investors_cents: string; company_cents: string }[];
  truncated: boolean;
  pending: { id: string; reason: string; product: string | null }[];
};

/** Running totals and history of distributed profit, in cents. One read-only snapshot. */
export async function profitDistribution(store: string): Promise<ProfitDistributionData> {
  const c = await database().connect();
  try {
    await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const funds = await c.query("SELECT beneficiary,COALESCE(SUM(amount_cents),0)::text AS cents FROM active_profit_ledger WHERE store_id=$1 GROUP BY 1", [store]);
    const people = await c.query(
      `SELECT l.beneficiary,l.account_id,COALESCE(p.display_name,'Investor '||left(l.account_id::text,8)) AS name,SUM(l.amount_cents)::text AS cents
  FROM active_profit_ledger l LEFT JOIN investor_profiles p ON p.store_id=l.store_id AND p.account_id=l.account_id
  WHERE l.store_id=$1 AND l.account_id IS NOT NULL GROUP BY 1,2,3 ORDER BY 3,2`,
      [store]
    );
    const founders = await c.query("SELECT f.account_id,COALESCE(p.display_name,'Investor '||left(f.account_id::text,8)) AS name FROM founders f LEFT JOIN investor_profiles p ON p.store_id=f.store_id AND p.account_id=f.account_id WHERE f.store_id=$1 ORDER BY f.position", [store]);
    // History: one row per receipt, with what each kind of beneficiary got from it.
    const history = await c.query(
      `SELECT l.order_id,l.source,l.receipt_id,MIN(l.created_at) AS at,
   (SELECT string_agg(pr.name,', ') FROM order_items i JOIN variants v ON v.store_id=i.store_id AND v.id=i.variant_id JOIN products pr ON pr.store_id=v.store_id AND pr.id=v.product_id WHERE i.store_id=l.store_id AND i.order_id=l.order_id) AS product,
   SUM(l.amount_cents)::text AS total_cents,
   COALESCE(SUM(l.amount_cents) FILTER(WHERE l.beneficiary='ehson'),0)::text AS ehson_cents,
   COALESCE(SUM(l.amount_cents) FILTER(WHERE l.beneficiary='buxgalteriya'),0)::text AS buxgalteriya_cents,
   COALESCE(SUM(l.amount_cents) FILTER(WHERE l.beneficiary='seller'),0)::text AS seller_cents,
   COALESCE(SUM(l.amount_cents) FILTER(WHERE l.beneficiary='investor'),0)::text AS investors_cents,
   COALESCE(SUM(l.amount_cents) FILTER(WHERE l.beneficiary='founder'),0)::text AS company_cents
  FROM active_profit_ledger l WHERE l.store_id=$1 GROUP BY l.store_id,l.order_id,l.source,l.receipt_id ORDER BY at DESC,l.receipt_id LIMIT 201`,
      [store]
    );
    // Sold orders that have received money but are not distributed yet, with what is missing.
    const pending = await c.query(
      `SELECT o.id,o.created_at,
   CASE WHEN t.cost_uzs IS NULL THEN 'Tan narxi kiritilmagan'
        WHEN COALESCE((SELECT SUM(a.amount_uzs) FROM order_funding_allocations a WHERE a.store_id=o.store_id AND a.order_id=o.id),0)<>t.cost_uzs THEN 'Investorlar biriktirilmagan'
        ELSE 'Tarif yoki ta’sischilar belgilanmagan' END AS reason,
   (SELECT string_agg(pr.name,', ') FROM order_items i JOIN variants v ON v.store_id=i.store_id AND v.id=i.variant_id JOIN products pr ON pr.store_id=v.store_id AND pr.id=v.product_id WHERE i.store_id=o.store_id AND i.order_id=o.id) AS product
  FROM orders o JOIN order_payment_terms t ON t.store_id=o.store_id AND t.order_id=o.id
  WHERE o.store_id=$1 AND o.sale_status='sold' AND o.request_status<>'cancelled' AND o.funding_mode IS DISTINCT FROM 'private' AND t.agreed_total_uzs>COALESCE(t.cost_uzs,0)
   AND NOT EXISTS(SELECT 1 FROM order_profit_terms x WHERE x.store_id=o.store_id AND x.order_id=o.id)
   AND (EXISTS(SELECT 1 FROM order_manual_receipts r WHERE r.store_id=o.store_id AND r.order_id=o.id AND r.kind='cash' AND NOT EXISTS(SELECT 1 FROM order_receipt_reversals v WHERE v.store_id=r.store_id AND v.receipt_id=r.id))
     OR EXISTS(SELECT 1 FROM installment_contracts k JOIN installment_schedule s ON s.store_id=k.store_id AND s.contract_id=k.id JOIN installment_receipts r ON r.store_id=s.store_id AND r.schedule_id=s.id
        WHERE k.store_id=o.store_id AND k.order_id=o.id AND NOT EXISTS(SELECT 1 FROM installment_receipt_reversals v WHERE v.store_id=r.store_id AND v.receipt_id=r.id)))
  ORDER BY o.created_at DESC LIMIT 100`,
      [store]
    );
    await c.query("COMMIT");
    const fund = (k: string) => funds.rows.find(r => r.beneficiary === k)?.cents ?? "0";
    const of = (kind: string, id: string) => people.rows.find(r => r.beneficiary === kind && r.account_id === id)?.cents ?? "0";
    return {
      totals: { ehson_cents: fund("ehson"), buxgalteriya_cents: fund("buxgalteriya"), seller_cents: fund("seller"), investors_cents: fund("investor"), company_cents: fund("founder") },
      founders: founders.rows.map(f => ({ account_id: f.account_id, name: f.name, company_cents: of("founder", f.account_id), own_cents: of("investor", f.account_id) })),
      investors: people.rows.filter(r => r.beneficiary === "investor").map(r => ({ account_id: r.account_id, name: r.name, cents: r.cents })),
      history: history.rows.slice(0, 200),
      truncated: history.rows.length > 200,
      pending: pending.rows,
    };
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

export type CashbookLedger = "investors" | "private";
export type CashbookData = {
  ledger: CashbookLedger;
  from: string;
  to: string;
  currency: "USD";
  opening_uzs: string;
  incoming_uzs: string;
  outgoing_uzs: string;
  closing_uzs: string;
  groups: { kind: string; count: number; amount_uzs: string }[];
  entries: { source_id: string; kind: string; amount_uzs: string; movement_date: string; recorded_at: string }[];
  reviews: { id: string; order_id: string; reason: string; opened_at: string; resolved_at: string | null; resolution: string | null; amount_uzs: string | null }[];
  truncated: boolean;
  complete: false;
};

/**
 * Recorded money movements for a period (dates already validated by the caller). "investors" is the
 * pool the investors fund; "private" holds only the receipts of website orders kept outside it.
 */
export async function cashbook(store: string, from: string, to: string, ledger: CashbookLedger = "investors"): Promise<CashbookData> {
  const view = ledger === "private" ? "private_fund_movements" : "recorded_fund_movements";
  const c = await database().connect();
  try {
    await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const values = [store, from, to];
    const totals = await c.query(
      `SELECT COALESCE(SUM(amount_uzs) FILTER(WHERE movement_date<$2::date),0)::text AS opening_uzs,
 COALESCE(SUM(amount_uzs) FILTER(WHERE movement_date BETWEEN $2::date AND $3::date AND amount_uzs>0),0)::text AS incoming_uzs,
 COALESCE(-SUM(amount_uzs) FILTER(WHERE movement_date BETWEEN $2::date AND $3::date AND amount_uzs<0),0)::text AS outgoing_uzs,
 COALESCE(SUM(amount_uzs),0)::text AS closing_uzs
 FROM ${view} WHERE store_id=$1 AND movement_date<=$3::date`,
      values
    );
    const groups = await c.query(`SELECT kind,COUNT(*)::int AS count,SUM(amount_uzs)::text AS amount_uzs FROM ${view} WHERE store_id=$1 AND movement_date BETWEEN $2::date AND $3::date GROUP BY kind ORDER BY kind`, values);
    const entries = await c.query(`SELECT source_id,kind,amount_uzs::text,movement_date::text,recorded_at FROM ${view} WHERE store_id=$1 AND movement_date BETWEEN $2::date AND $3::date ORDER BY movement_date DESC,recorded_at DESC,kind,source_id LIMIT 201`, values);
    const reviews = await c.query(
      `SELECT x.id,x.order_id,x.reason,x.opened_at,x.resolved_at,x.resolution,
 COALESCE(m.amount_uzs,r.amount_uzs)::text AS amount_uzs FROM receipt_reviews x
 LEFT JOIN order_manual_receipts m ON m.store_id=x.store_id AND m.id=x.manual_id
 LEFT JOIN installment_receipts r ON r.store_id=x.store_id AND r.id=x.monthly_id
 JOIN orders o ON o.store_id=x.store_id AND o.id=x.order_id
 WHERE x.store_id=$1 AND (o.funding_mode IS NOT DISTINCT FROM 'private')=$4::boolean AND (x.resolved_at IS NULL OR (x.resolved_at AT TIME ZONE 'Asia/Tashkent')::date BETWEEN $2 AND $3)
 ORDER BY (x.resolved_at IS NULL) DESC,x.opened_at DESC`,
      [...values, ledger === "private"]
    );
    await c.query("COMMIT");
    return { ledger, from, to, reviews: reviews.rows, currency: "USD", ...totals.rows[0], groups: groups.rows, entries: entries.rows.slice(0, 200), truncated: entries.rows.length > 200, complete: false };
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** pg returns timestamps as Date objects; server components pass props through JSON-like serialization, so normalise them the way NextResponse.json would. */
export function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * First data for a server-rendered admin page. Null when the visitor is not owner/admin or the
 * read fails: the client then loads through the API as before and shows the usual error state.
 */
export async function adminRead<T>(read: (store: string) => Promise<T>): Promise<T | null> {
  try {
    const store = configuredStoreId();
    if (!(await requireStoreRole(store, ["owner", "admin"]))) return null;
    return plain(await read(store));
  } catch {
    return null;
  }
}
