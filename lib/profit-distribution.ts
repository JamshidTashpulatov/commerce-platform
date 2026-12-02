// How the profit of a sale is divided. See docs/PROFIT-DISTRIBUTION.md.
//
// From net profit: 5% Ehson, 5% Buxgalteriya, 5% the seller. The other 85% goes to the investors who
// funded the product, in proportion to their funding; each investor's part is split between the
// investor and the company by that investor's tariff; the company part is shared equally by the
// founders. Everything is in whole cents and every split adds up exactly.
export type ProfitTerms = {
  /** Basis points of net profit for the three funds. 500 each today. */
  ehsonBps: number;
  buxgalteriyaBps: number;
  sellerBps: number;
  /** The funding investors with the tariff frozen for this sale: the investor's own share in basis points. */
  investors: readonly { id: string; invested: bigint; investorBps: number }[];
  /** Founders in their fixed order. The company share is split equally among them. */
  founders: readonly string[];
};
export type Beneficiary = "ehson" | "buxgalteriya" | "seller" | "investor" | "founder";
export type ProfitLine = { beneficiary: Beneficiary; account: string | null; cents: bigint };
const zero = BigInt(0);
const one = BigInt(1);

/** Whole cents by weight; leftover cents one each to the largest fractional parts, ties to the earlier position. */
function split(total: bigint, weights: readonly bigint[]): bigint[] {
  const sum = weights.reduce((n, w) => n + w, zero);
  if (total < zero || sum <= zero || weights.some(w => w < zero)) throw new Error("INVALID_SPLIT");
  const parts = weights.map(w => (total * w) / sum);
  const order = weights.map((w, i) => ({ i, remainder: (total * w) % sum })).sort((a, b) => (a.remainder === b.remainder ? a.i - b.i : a.remainder > b.remainder ? -1 : 1));
  let left = total - parts.reduce((n, p) => n + p, zero);
  for (const { i } of order) {
    if (left === zero) break;
    parts[i] += one;
    left -= one;
  }
  return parts;
}

export function validTerms(t: ProfitTerms) {
  const bps = (n: number) => Number.isInteger(n) && n >= 0 && n <= 10000;
  return bps(t.ehsonBps) && bps(t.buxgalteriyaBps) && bps(t.sellerBps) && t.ehsonBps + t.buxgalteriyaBps + t.sellerBps <= 10000 &&
    t.investors.length > 0 && t.investors.every(i => i.invested > zero && bps(i.investorBps)) && new Set(t.investors.map(i => i.id)).size === t.investors.length &&
    new Set(t.founders).size === t.founders.length &&
    // A company share needs someone to receive it.
    (t.founders.length > 0 || t.investors.every(i => i.investorBps === 10000));
}

/**
 * The division of `profitCents` (the cumulative profit received for the order so far).
 * A receipt posts the difference between this and what earlier receipts posted, so the totals of a
 * settled contract are exactly the division of its whole profit.
 */
export function distributeProfit(profitCents: bigint, terms: ProfitTerms): ProfitLine[] {
  if (profitCents < zero || !validTerms(terms)) throw new Error("INVALID_PROFIT_TERMS");
  const funds = terms.ehsonBps + terms.buxgalteriyaBps + terms.sellerBps;
  const [ehson, buxgalteriya, seller, pool] = split(profitCents, [terms.ehsonBps, terms.buxgalteriyaBps, terms.sellerBps, 10000 - funds].map(BigInt));
  // Investors in id order, so ties in the leftover cents are settled the same way every time.
  const investors = [...terms.investors].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const parts = split(pool, investors.map(i => i.invested));
  const lines: ProfitLine[] = [
    { beneficiary: "ehson", account: null, cents: ehson },
    { beneficiary: "buxgalteriya", account: null, cents: buxgalteriya },
    { beneficiary: "seller", account: null, cents: seller },
  ];
  let company = zero;
  investors.forEach((investor, i) => {
    const [own, toCompany] = split(parts[i], [BigInt(investor.investorBps), BigInt(10000 - investor.investorBps)]);
    lines.push({ beneficiary: "investor", account: investor.id, cents: own });
    company += toCompany;
  });
  if (terms.founders.length) split(company, terms.founders.map(() => one)).forEach((cents, i) => lines.push({ beneficiary: "founder", account: terms.founders[i], cents }));
  return lines;
}
export const lineKey = (line: { beneficiary: string; account: string | null }) => line.beneficiary + ":" + (line.account ?? "");
/** What a receipt posts: the new cumulative division minus what is already posted. Zero lines are left out. */
export function profitDelta(target: readonly ProfitLine[], posted: ReadonlyMap<string, bigint>): ProfitLine[] {
  return target.map(l => ({ ...l, cents: l.cents - (posted.get(lineKey(l)) ?? zero) })).filter(l => l.cents !== zero);
}
/** Of cumulative receipts `received`, how much is principal: round(received × cost / price), whole dollars. The rest is profit. */
export function principalOf(received: bigint, cost: bigint, price: bigint) {
  if (received < zero || cost <= zero || price <= zero || received > price) throw new Error("INVALID_SALE");
  if (cost >= price) return received < cost ? received : cost;
  return (received * cost + price / BigInt(2)) / price;
}
