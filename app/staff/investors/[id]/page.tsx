import { adminRead, investorBalances, investorFundingEnabled } from "@/lib/server/finance-reports";
import { InvestorView } from "./investor-view";

export default async function InvestorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const items = await adminRead(investorBalances);
  return <InvestorView id={id} initial={items ? { items, enabled: investorFundingEnabled() } : null} />;
}
