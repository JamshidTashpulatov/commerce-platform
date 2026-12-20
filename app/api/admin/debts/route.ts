import { NextResponse } from "next/server";
import { configuredStoreId } from "../../../../lib/server/db";
import { requireStoreRole } from "../../../../lib/server/auth";
import { privateHeaders } from "../../../../lib/server/http";
import { openDebts, overduePayments } from "../../../../lib/server/debts-report";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: privateHeaders });

/** The Qarzlar page: open "Qarzga" orders and overdue instalment payments. Owner and admin only. */
export async function GET() {
  try {
    const store = configuredStoreId();
    if (!(await requireStoreRole(store, ["owner", "admin"]))) return reply({ error: "Ruxsat yo‘q" }, 403);
    const [debts, overdue] = await Promise.all([openDebts(store), overduePayments(store)]);
    return reply({ debts, overdue, enabled: process.env.INVESTOR_FUNDING_ENABLED === "true" });
  } catch {
    return reply({ error: "Xizmat vaqtincha ishlamayapti" }, 503);
  }
}
