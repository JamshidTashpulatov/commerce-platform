export type PricingPolicy={minimumInitialBps:number;monthlyMarkupBps:number};
const BPS=BigInt(10000);
export function validPolicy(p:PricingPolicy){
 return Number.isInteger(p.minimumInitialBps)&&p.minimumInitialBps>0&&p.minimumInitialBps<10000&&Number.isInteger(p.monthlyMarkupBps)&&p.monthlyMarkupBps>=0&&p.monthlyMarkupBps<=10000;
}
export function minimumInitial(cost:bigint,policy:PricingPolicy){
 if(cost<=BigInt(0)||!validPolicy(policy))throw new Error("INVALID_COST_OR_POLICY");
 return (cost*BigInt(policy.minimumInitialBps)+BPS-BigInt(1))/BPS;
}
export function priceInstallment(cost:bigint,initial:bigint,months:number,policy:PricingPolicy){
 const minimum=minimumInitial(cost,policy);
 // The minimum is a suggestion for the seller, not a limit: any initial from 0 up to less than the cost is valid.
 if(initial<BigInt(0)||initial>=cost||!Number.isSafeInteger(months)||months<1||months>60)throw new Error("INVALID_TERMS");
 const principal=cost-initial;
 // Flat markup on original financed principal, rounded once to whole UZS.
 const exact=(principal*BigInt(policy.monthlyMarkupBps)*BigInt(months)+BPS/BigInt(2))/BPS;
 // Every month is the same whole amount: the balance over the months, rounded to the nearest unit
 // with an exact half going down (227.5 → 227, 227.6 → 228). The markup absorbs the difference,
 // never more than half a unit per month, and is never negative.
 const count=BigInt(months);const balance=principal+exact;
 let monthly=balance/count;const rest=balance%count;
 if(rest*BigInt(2)>count)monthly+=BigInt(1);
 if(monthly*count<principal)monthly+=BigInt(1);
 const markup=monthly*count-principal;
 const total=cost+markup;
 if(total>BigInt("999999999999")||total-initial<BigInt(months))throw new Error("INVALID_TOTAL");
 return {cost:cost.toString(),initial:initial.toString(),minimum:minimum.toString(),principal:principal.toString(),markup:markup.toString(),total:total.toString(),monthly:monthly.toString(),months,...policy};
}
