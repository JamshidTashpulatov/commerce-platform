# Profit distribution

Status: the rule and the choices under "Decisions" were confirmed by the owner on 2026-12-02.

This replaces the earlier direction in `PROFIT-ALLOCATION.md` that all profit goes to the investors
who funded the product. What does **not** change: the cost (principal) of a product returns in full
to the investors who funded it, by the rules already in place, and the initial payment of an
instalment is a principal return with no profit in it.

## The rule

1. **Net profit** of a sale = sale price minus cost. There are no other expenses.
2. **15% is set aside first**, from net profit: Ehson 5%, Buxgalteriya 5%, the seller 5% (called MIB in
   the owner's document; shown as "Sotuvchi (Izzat)").
3. **The other 85%** is divided among the investors who funded the product, in proportion to their
   funding of that product. Each investor's part is then split between the investor and the company
   by that investor's tariff (investor / company):

   | Investor | Tariff |
   |---|---|
   | INV. A'zam, INV. Abdulaziz | 50 / 50 |
   | INV. Abror, INV. Bilol, INV. Davron | 70 / 30 |
   | INV. Izzat 2, INV. Rashid | 80 / 20 |

4. **The company share** is divided equally among the 8 founders: A'zamxon, Abdujabbor, Izzat,
   Bahrom T, Abdurahmon, O'ktam, Mirabzal, Shohjahon.
5. It applies to the profit part of **every monthly instalment receipt** and to **cash sales**.
6. Balances and history of Ehson, Buxgalteriya, MIB, the company share and each founder are visible
   in the Finance section, next to each investor's own profit.
7. Amounts are shown with cents.

**Founders who fund a product (confirmed 2026-12-02, in the owner's words: "Ta'sischilarni puli
to'liq o'zlari olishadi").** Founders are also investors. When a founder funds a product their
tariff is 100 / 0: they keep their whole part of the 85%, and nothing from it goes to the company
share. Example: Abdujabbor funds a $1,000 product sold for $1,400. Ehson, Buxgalteriya and MIB get
$20.00 each, Abdujabbor $340.00, the company $0.00.

## Worked examples

All three reproduce exactly with the rounding rule below.

**A. One investor.** Cost $1,000, sold for $1,400, profit $400.
Ehson, Buxgalteriya, MIB: $20.00 each. Remaining: $340.00.

| Investor's tariff | Investor | Company | Each founder (÷ 8) |
|---|---|---|---|
| 50 / 50 (A'zam) | $170.00 | $170.00 | $21.25 |
| 70 / 30 (Abror) | $238.00 | $102.00 | $12.75 |
| 80 / 20 (Rashid) | $272.00 | $68.00 | $8.50 |

**B. Two investors.** Cost $1,000, sold for $1,400. A funded $600 at 50 / 50, B funded $400 at 80 / 20.
Ehson, Buxgalteriya, MIB: $20.00 each. Remaining $340.00: A's part $204.00, B's part $136.00.

| | Investor | Company |
|---|---|---|
| A (60% of the funding, 50 / 50) | $102.00 | $102.00 |
| B (40% of the funding, 80 / 20) | $108.80 | $27.20 |
| Total | $210.80 | $129.20, each founder $16.15 |

Check: 60.00 + 210.80 + 129.20 = 400.00.

**C. Instalments.** Same sale as A with A'zam (50 / 50), paid as $400 initial and four monthly
payments of $250. The initial $400 is principal only. The existing formula gives each $250 receipt
$150 principal and $100 profit. Each receipt's $100 is distributed:
Ehson, Buxgalteriya, MIB $5.00 each, A'zam $42.50, company $42.50.
$42.50 ÷ 8 founders is $5.3125, which is not a whole number of cents, so the cents are settled
cumulatively:

| After receipt | Company so far | Each founder so far |
|---|---|---|
| 1 | $42.50 | two founders $5.32, six $5.31 |
| 2 | $85.00 | four $10.63, four $10.62 |
| 3 | $127.50 | six $15.94, two $15.93 |
| 4 | $170.00 | all eight **$21.25** |

When the contract is settled the totals are exactly those of example A.

## Rounding (deterministic, in cents)

Everything is computed on the **cumulative** profit received for the order, in cents, and each
receipt posts the difference from what was posted before. That is the same idea the monthly
principal split already uses, and it is what makes the totals reconcile when a contract is settled.

For cumulative profit `P` cents, in this order:

1. Split `P` into four parts by 5 : 5 : 5 : 85 (Ehson, Buxgalteriya, MIB, investors' pool).
2. Split the pool among the funding investors by their funding amounts.
3. Split each investor's part into investor and company by the frozen tariff.
4. Add up the company parts and split the sum equally among the frozen list of founders.

Every split uses the largest remainder method: whole cents first, then the leftover cents one each
to the largest fractional parts. Ties go, in step 1, to the fixed order Ehson, Buxgalteriya, MIB,
pool; in steps 2 and 3 to the smaller investor id (and investor before company); in step 4 to the
founders' fixed order. Every split therefore adds up exactly, and the same inputs always give the
same result.

Because the cumulative result is rounded at each step, one beneficiary's cumulative amount can in
rare cases be a cent lower than after the previous receipt. The posting for that receipt is then
minus one cent for them (an adjustment line in the history). Balances never go below zero for this
reason alone, since the cent was credited one receipt earlier.

## What is frozen at the sale

A later change must not rewrite past sales. When the sale is confirmed the order keeps:

- each funding investor's tariff at that moment (next to the funding amounts that are already frozen),
- the three percentages (5 / 5 / 5),
- the list of founders at that moment.

Receipts of that order always use these frozen values.

## Cash sales

A cash sale with a recorded cost and full funding is posted with the same formula as an instalment
with no initial payment: of each cash receipt, the part `cost / price` is principal returned to the
funding investors and the rest is profit, distributed by this rule. A cash sale paid in parts is
handled the same way, cumulatively. This also closes the gap noted in `PROFIT-ALLOCATION.md`: today a
cash receipt returns nothing to the investors.

A cash sale without a cost or without funding cannot be distributed. It is listed in Finance as
"taqsimlanmagan" until the cost and funding are entered (decision 7).

## Where cents come from, and how to store them

Prices, costs, payments and capital are whole dollars today, in integer columns named `*_uzs`.
Cents appear only when profit is divided. Two ways to store them:

**Option 1 (recommended): cents only where they arise.**
The new distribution ledger and payouts are stored in integer cents (`amount_cents`). Prices, costs,
receipts, schedules and investor capital stay whole dollars, unchanged. The formatter shows two
decimals for ledger amounts ("$21.25") and keeps "$1,250" for whole-dollar amounts.

- No existing amount is rewritten. No API contract of orders, payments, catalog or storefront changes.
- The risk is two units in one database. It is contained by naming (`*_cents` only in the new
  tables) and by converting in one place (`lib/money.ts`).

**Option 2: everything in cents.**
One migration multiplies every stored amount by 100, and every API, form, validation and test moves
to cents.

- Affects 19 money column names in about 25 tables (orders, order items, variants, payment terms,
  manual receipts, instalment contracts, schedule, receipts, funding allocations, initial returns
  and their corrections, monthly allocations, funding weights, capital events, supplier tables,
  stock receipts, checkout tables and the views built on them), every amount field of every admin
  and storefront API, every amount input, and the literal amounts in 32 test files.
- It makes cents possible in prices and payments, which the business does not use.
- It has to be done in one release with production stopped for the migration.

Option 1 delivers what the owner asked for (cents shown wherever a split produces them) with a small
fraction of the risk. Option 2 can still be done later if prices in cents are ever wanted. The owner chose Option 1.

## Data (Option 1)

New, all additive:

- `investor_tariffs`: investor, investor share in basis points, valid from, who set it. History is
  kept; the current tariff is the latest row. Founders are 10000 (100 / 0), as confirmed.
- `investor_profiles.is_founder` and `founder_order`: who shares the company part, in a fixed order.
- `order_profit_terms`: per sold order, the frozen percentages and the frozen list of founders.
  `order_funding_allocations.investor_bps`: the frozen tariff of each funding investor.
- `profit_ledger`: one line per receipt and beneficiary: order, receipt (monthly or cash),
  beneficiary kind (`ehson`, `buxgalteriya`, `mib`, `investor`, `founder`), account when it is a
  person, signed `amount_cents`. Reversing a receipt removes its lines from the balances, exactly as
  reversed receipts are excluded today.
- `profit_payouts` and their reversals: money actually paid out to a fund or a person, in cents,
  with date, method, note, one idempotency key, recorded by.

Changed:

- `lib/server/monthly-posting.ts`: the profit part of a receipt goes through the distribution
  instead of being credited whole to the investors. `investor_monthly_allocations.profit_uzs` keeps
  its old rows; new postings write the investor's profit to the ledger.
- `app/api/admin/orders/[id]/payments`: cash receipts post principal and profit (new).
- Investor summary, activity and portfolio endpoints, the investor portal, the per-investor table on
  the order page: "profit" becomes the investor's own share after the 15% and the tariff.
- `app/api/admin/finance` and the Finance page: balances and history (below).
- The cashbook: payouts are money leaving the fund.
- `lib/money.ts`: `formatCents`.
- Tests: `monthly-allocation.test.mjs`, `investor-allocation.integration.mjs`,
  `staff-api.integration.mjs`, `initial-return.integration.mjs`, `monthly-overpayment.integration.mjs`,
  `optional-initial.integration.mjs`, `order-overview.integration.mjs`,
  `investor-funding-rules.integration.mjs` assert today's "all profit to investors" numbers and get
  new expected values. New: a unit test file for the distribution (the three examples above, ties,
  cumulative reconciliation) and an integration test from sale to payout.

## Finance section

- Four balances at the top: Ehson, Buxgalteriya, MIB, Kompaniya ulushi. Each: credited, paid out,
  balance.
- Founders: one row per founder with credited, paid out, balance.
- Investors: each investor's own profit, paid out, balance (today's "distribution" entries stay as
  their payouts).
- History: every ledger line and payout, newest first, filter by beneficiary and by period, each
  line linked to its order.
- "To‘lab berish" (administrator only): record a payout to a fund, a founder or an investor. It
  cannot exceed the balance. A wrong payout is reversed, not edited.

## Decisions (the owner's answers, 2026-12-02)

1. **Cents:** only for distributed profit ("Foyda taqsimotida"). Prices, costs, payments and capital
   stay whole dollars. Option 1 above.
2. **Crediting is automatic** ("Avtomatik bo'lishi kerak"). Every receipt credits Ehson,
   Buxgalteriya, the seller, the founders and the investors by itself; nobody enters these amounts.
   The Finance section shows the running totals with their history. Recording money actually handed
   over to a fund or a founder is not part of this change.
3. **Tariffs are edited by the administrator** in Settings, with history. A change applies to sales
   whose profit terms are frozen after it.
4. **"MIB" is the seller's 5%**, shown as "Sotuvchi (Izzat)".
5. **The rule applies to everything** ("To'liq qo'llansin"): sales already in the system are
   recomputed, receipt by receipt, by the same cumulative method.
6. **A sale at or below cost** distributes nothing; the loss stays with the funding investors.
7. **Every sale must end up distributed** ("Ha, albatta taqsimlanishi kerak"). A sale that lacks a
   cost, full funding or a tariff is listed in Finance as not yet distributed, and is distributed
   automatically as soon as the missing piece is entered. So that this is always possible, the
   administrator may assign investors to an already sold order that has none, and may add the cost to
   a cash order that was saved without one.

## Order of work after the yes

1. Tariffs, founders and the frozen terms on the order (migration, Settings screen).
2. The distribution function with unit tests for the examples.
3. Posting for monthly receipts, then cash receipts; reversal.
4. Finance balances, history and payouts.
5. Investor-facing numbers.
6. Release with the migration applied first; nothing on production before the owner approves.
