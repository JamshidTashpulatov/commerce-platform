import { adminRead, investorBalances, investorFundingEnabled } from "@/lib/server/finance-reports";
import { InvestorsView } from "./investors-view";

// First data is read on the server, so the list is on screen with the HTML; later changes reload through the API.
export default async function InvestorsPage() {
  const items = await adminRead(investorBalances);
  return <InvestorsView initial={items ? { items, enabled: investorFundingEnabled() } : null} />;
}
