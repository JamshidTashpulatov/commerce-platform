import { adminRead } from "@/lib/server/finance-reports";
import { openDebts, overduePayments } from "@/lib/server/debts-report";
import { DebtsView, type DebtsData } from "./debts-view";

export default async function DebtsPage() {
  const initial = await adminRead(async store => {
    const [debts, overdue] = await Promise.all([openDebts(store), overduePayments(store)]);
    return { debts, overdue, enabled: process.env.INVESTOR_FUNDING_ENABLED === "true" } satisfies DebtsData;
  });
  return <DebtsView initial={initial} />;
}
