import { adminRead, cashbook } from "@/lib/server/finance-reports";
import { CashbookView } from "./cashbook-view";

// The default period (this month, Tashkent time) is read on the server; other periods load through the API.
export default async function CashbookPage() {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const period = { from: today.slice(0, 7) + "-01", to: today };
  const initial = await adminRead(store => cashbook(store, period.from, period.to));
  return <CashbookView period={period} initial={initial} />;
}
