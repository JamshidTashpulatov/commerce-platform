# Investor-only allocation — corrected business direction

> **Superseded for profit (2026-12-02).** The owner confirmed a new rule: from net profit 15% goes to
> Ehson, Buxgalteriya and MIB (5% each), and the other 85% is shared between the funding investors
> and the company by each investor's tariff, the company share going equally to the founders. See
> `PROFIT-DISTRIBUTION.md` (design, not built yet). Until it is built the application still behaves as
> described below. What stays true afterwards: principal returns in full to the funding investors,
> the cumulative principal formula, and the rules for assigning investors to orders.
The business has no separate profit share. Each financed sale is associated with the investors who funded it. Incoming customer repayments attributable to that sale must be attributed only to those participating investors, rather than the entire investor pool. Recovered principal and profit must be recorded separately. The confirmed initial payment is also a return of investor principal, not profit. The intended workflow funds the acquisition cost first, then credits the actual initial receipt to the participating investors. Markup continues to use the remaining financed cost; the acquisition funding and outstanding principal are distinct. Confirmed rule: recovered principal can fund subsequent purchases before the original installment contract is settled. Once the actual receipt is recorded and its principal allocation is posted to the relevant investor, that amount is released from outstanding allocated capital into available capital. Scheduled or unreceived payments do not release capital. The previous proposed business-share model is superseded; historical coefficients must not be interpreted as a business share.
## Monthly receipts

The system determines principal and profit. Only investors who financed the purchased product participate, in proportion to their original invested amounts. Repayments and subsequent use of recovered capital do not change these weights.

For new monthly receipts on fully funded, sold orders, the receipt transaction stores the original funding amount per participating investor. Retrying the receipt preserves the same snapshot. A reversal retains the evidence. Existing receipts and incomplete funding histories require reconciliation before posting. The current order creation workflow has one SKU line per order. Multi-product ordering will require funding attribution per line.

For cumulative receipts R, financed principal P and markup M, the cumulative principal credit is round(R × P / (P + M)) in whole UZS. The rest is realized profit. Each posting records the increase since the previous cumulative credits in the same transaction as the receipt. The final payment reconciles exactly. Recovered principal becomes available capital. Profit remains separate from external contributions and distributions.

The implementation uses highest averages with stable investor-ID ties for cumulative whole-UZS shares. It never reduces a previous credit when a small payment arrives. Each principal credit is capped by the capital still due to that investor. The initial manually posted shares must agree with original weights to within one UZS; material differences and unreconciled historical monthly receipts require review. The supported path starts with a sold, fully funded order and fully posted initial returns. Admin reversal verifies remaining capital and cumulative allocations under locks. Recorded distributions require review because their source receipt is not tracked. Reversals post dated counter-entries. A discrepancy can stay open until an actual recovery or authorized correction is documented. Closing a review does not transfer money or change a ledger. Legacy unallocated receipts retain their existing correction flow.

## Capital availability (confirmed direction)
Available principal = contributed principal - external capital withdrawals - original allocated principal + posted, unreversed recovered principal. Outstanding allocated principal = original allocated principal - posted, unreversed recovered principal. Keep profit separate until its reinvestment policy is approved. Reusing recovered principal must not count as a new external capital contribution. Reversals and subsequent reservations must be reconciled atomically to prevent double spending; Confirmed on 2026-11-25: when the recovered principal has already been reused, or the investor has a recorded profit distribution, the reversal stays blocked. The admin opens a discrepancy and closes it with documented evidence. The system does not post a negative investor balance or withhold from later receipts.

## Assigning investors to orders (confirmed by the owner, 2026-11-25)
The owner's answers, in their words: "1. Ikkalasiga ham. 2. to'liq taqsimlanadi. 3. faqat admin".

1. **Cash and instalment sales are both attributed to investors.** A cash order records the product's cost with its payment terms (`cost_uzs`, migration 024; the instalment quote columns stay empty for cash), and investors are assigned against that cost exactly as for instalments. A cash order saved without a cost has nothing to fund against.
2. **Funding covers the full cost.** `PUT /api/admin/orders/[id]/funding` accepts either an empty list (which clears the allocation, needed before terms can change) or amounts that add up to the cost exactly. A partial allocation is refused with 400. The form does the same: "Teng taqsimlash" and manual entry both have to end with nothing left over.
3. **Only the administrator (or owner) assigns investors.** Sellers get 403 on saving funding. They can still read the allocation, create orders and record payments, and the form tells them the administrator assigns investors.

Equal split (`lib/funding-split.ts`): whole so'm, leftover so'm one each to the first investors in list order, so the parts always add up. If an equal share is more than an investor has free, nothing is shifted to the others; the form names who is short and by how much.

### Not confirmed: what a cash receipt returns to investors
Only the assignment of investors to cash sales is confirmed. How a cash receipt is turned into returned principal and profit is **not**, and nothing posts it: `capital-returns` handles initial instalment receipts only, monthly posting handles instalment schedules only, and an integration test asserts that paying and confirming a funded cash sale leaves the investor ledgers untouched.

Consequence until a rule is confirmed: capital assigned to a cash order stays outstanding after the sale and keeps reducing that investor's free capital, with no way in the application to return it.

Open question for the owner, with an example. Cost 10 000 000, sold for cash at 11 000 000, A funded 6 000 000 and B 4 000 000. The natural extension of the approved instalment formula would be: principal returned = cost (A 6 000 000, B 4 000 000), profit = 11 000 000 − 10 000 000 = 1 000 000 shared in proportion to funding (A 600 000, B 400 000). This is a proposal, not a rule: it must not be built until the owner says yes, including when it is posted (on receipt or on sale) and what happens with a partial cash payment.
