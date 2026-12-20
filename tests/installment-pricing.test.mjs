import test from "node:test";
import assert from "node:assert/strict";
import {priceInstallment,minimumInitial} from "../lib/installment-pricing.ts";
const policy={minimumInitialBps:2500,monthlyMarkupBps:400};
test("flat markup is based on financed cost",()=>{
 const q=priceInstallment(1000n,300n,3,policy);
 // 784 / 3 = 261.33 → 261 a month, so the markup is 83.
 assert.equal(q.principal,"700");assert.equal(q.markup,"83");assert.equal(q.total,"1083");
});
test("minimum is rounded up and markup rounded once",()=>{
 assert.equal(minimumInitial(101n,policy),26n);
 // 26 is the suggested minimum, not a limit: 25 and 0 are valid terms too.
 assert.equal(priceInstallment(101n,25n,3,policy).minimum,"26");
 assert.equal(priceInstallment(101n,25n,3,policy).principal,"76");
 assert.equal(priceInstallment(101n,26n,3,policy).total,"110");
 assert.throws(()=>priceInstallment(1000n,1000n,3,policy));
});
test("the initial payment is optional: zero finances the whole cost",()=>{
 const q=priceInstallment(1000n,0n,3,policy);
 assert.equal(q.initial,"0");assert.equal(q.principal,"1000");assert.equal(q.markup,"119");assert.equal(q.total,"1119");
 assert.throws(()=>priceInstallment(1000n,-1n,3,policy));
 assert.throws(()=>priceInstallment(1000n,1001n,3,policy));
});
test("every month is the same amount, an exact half rounds down",()=>{
 // 1000 at 4% for 3 months: 1120 / 3 = 373.33 → 373 × 3, markup 119.
 const a=priceInstallment(1000n,0n,3,policy);
 assert.equal(a.monthly,"373");assert.equal(a.markup,"119");assert.equal(a.total,"1119");
 // 1365 / 6 = 227.5 → 227; balance 1365 comes from principal 1050 and markup 315.
 const half=priceInstallment(1050n,0n,6,{minimumInitialBps:2500,monthlyMarkupBps:500});
 assert.equal(half.monthly,"227");assert.equal(half.total,"1362");
 // 227.67 → 228.
 const up=priceInstallment(1052n,0n,6,{minimumInitialBps:2500,monthlyMarkupBps:500});
 assert.equal(BigInt(up.total)%6n,0n);assert.equal(up.monthly,"228");
 // No markup: the months still split evenly without dropping below the financed principal.
 const flat=priceInstallment(100n,0n,3,{minimumInitialBps:2500,monthlyMarkupBps:0});
 assert.equal(flat.monthly,"34");assert.equal(flat.total,"102");
});
