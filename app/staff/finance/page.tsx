import { adminRead, fundSummary, profitDistribution } from "@/lib/server/finance-reports";
import { FinanceView } from "./finance-view";

// Both reports are read on the server in parallel; the page arrives with its numbers.
export default async function FinancePage() {
  const [summary, distribution] = await Promise.all([adminRead(fundSummary), adminRead(profitDistribution)]);
  return <FinanceView initialSummary={summary} initialDistribution={distribution} />;
}
