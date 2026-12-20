import { adminRead, cashbook } from "@/lib/server/finance-reports";
import { CashbookView } from "../cashbook/cashbook-view";

// Website orders kept outside the investors' pool. Same report as the main cash book, other ledger.
export default async function PrivateCashbookPage() {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const period = { from: today.slice(0, 7) + "-01", to: today };
  const initial = await adminRead(store => cashbook(store, period.from, period.to, "private"));
  return <CashbookView period={period} initial={initial} ledger="private" />;
}
