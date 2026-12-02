import test from "node:test";
import assert from "node:assert/strict";
import {distributeProfit,profitDelta,lineKey,principalOf,validTerms} from "../lib/profit-distribution.ts";
const founders=["f1","f2","f3","f4","f5","f6","f7","f8"];
const terms=(investors,f=founders)=>({ehsonBps:500,buxgalteriyaBps:500,sellerBps:500,investors:investors.map(([id,invested,investorBps])=>({id,invested:BigInt(invested),investorBps})),founders:f});
const dollars=c=>(Number(c)/100).toFixed(2);
const of=(lines,beneficiary,account=null)=>dollars(lines.find(l=>l.beneficiary===beneficiary&&l.account===account).cents);
const total=lines=>lines.reduce((n,l)=>n+l.cents,0n);

test("the owner's example: cost 1000, sold 1400, one investor at each tariff",()=>{
 for(const [bps,investor,founder] of [[5000,"170.00","21.25"],[7000,"238.00","12.75"],[8000,"272.00","8.50"]]){
  const lines=distributeProfit(40000n,terms([["inv",1000,bps]]));
  assert.deepEqual([of(lines,"ehson"),of(lines,"buxgalteriya"),of(lines,"seller")],["20.00","20.00","20.00"]);
  assert.equal(of(lines,"investor","inv"),investor);
  assert.deepEqual(founders.map(f=>of(lines,"founder",f)),Array(8).fill(founder));
  assert.equal(total(lines),40000n);
 }
});
test("two investors: 600 at 50/50 and 400 at 80/20",()=>{
 const lines=distributeProfit(40000n,terms([["a",600,5000],["b",400,8000]]));
 assert.equal(of(lines,"investor","a"),"102.00");
 assert.equal(of(lines,"investor","b"),"108.80");
 assert.deepEqual(founders.map(f=>of(lines,"founder",f)),Array(8).fill("16.15"));
 assert.equal(total(lines),40000n);
});
test("a founder who funds the product keeps the whole part",()=>{
 const lines=distributeProfit(40000n,terms([["f2",1000,10000]]));
 assert.equal(of(lines,"investor","f2"),"340.00");
 assert.ok(founders.every(f=>of(lines,"founder",f)==="0.00"));
});
test("instalments: four receipts of 100 profit reconcile to the cent when settled",()=>{
 const t=terms([["inv",1000,5000]]);
 const posted=new Map();const perReceipt=[];
 for(const cumulative of [10000n,20000n,30000n,40000n]){
  const delta=profitDelta(distributeProfit(cumulative,t),posted);
  assert.equal(total(delta),10000n);
  for(const l of delta)posted.set(lineKey(l),(posted.get(lineKey(l))??0n)+l.cents);
  perReceipt.push(founders.map(f=>dollars(posted.get("founder:"+f))));
 }
 // 42.50 a receipt over eight founders is 5.3125 each: the cents are settled cumulatively.
 assert.deepEqual(perReceipt[0],["5.32","5.32","5.31","5.31","5.31","5.31","5.31","5.31"]);
 assert.deepEqual(perReceipt[1],["10.63","10.63","10.63","10.63","10.62","10.62","10.62","10.62"]);
 assert.deepEqual(perReceipt[2],["15.94","15.94","15.94","15.94","15.94","15.94","15.93","15.93"]);
 assert.deepEqual(perReceipt[3],Array(8).fill("21.25"));
 assert.equal(dollars(posted.get("investor:inv")),"170.00");
 assert.deepEqual(["ehson:","buxgalteriya:","seller:"].map(k=>dollars(posted.get(k))),["20.00","20.00","20.00"]);
});
test("every amount adds up exactly, whatever the profit and the mix of investors",()=>{
 const t=terms([["a",333,5000],["b",1,7000],["c",666,8000],["f1",250,10000]]);
 for(let cents=0n;cents<=2500n;cents+=7n){
  const lines=distributeProfit(cents,t);
  assert.equal(total(lines),cents);
  assert.ok(lines.every(l=>l.cents>=0n));
 }
 // The same inputs always give the same lines, whatever order the investors are passed in.
 const shuffled={...t,investors:[...t.investors].reverse()};
 assert.deepEqual(distributeProfit(12345n,shuffled),distributeProfit(12345n,t));
});
test("a cent can move between beneficiaries from one receipt to the next; totals still add up",()=>{
 const t=terms([["a",1,5000],["b",1,5000],["c",1,5000]]);
 const posted=new Map();
 for(let cumulative=1n;cumulative<=300n;cumulative++){
  const delta=profitDelta(distributeProfit(cumulative,t),posted);
  assert.equal(total(delta),1n);
  for(const l of delta)posted.set(lineKey(l),(posted.get(lineKey(l))??0n)+l.cents);
  assert.ok([...posted.values()].every(v=>v>=0n));
 }
});
test("principal and profit of a cash sale paid in parts",()=>{
 assert.equal(principalOf(1400n,1000n,1400n),1000n);
 assert.equal(principalOf(700n,1000n,1400n),500n);
 assert.equal(principalOf(100n,1000n,1400n),71n);
 // Sold at or below cost: everything received is principal, there is no profit.
 assert.equal(principalOf(900n,1000n,900n),900n);
 assert.equal(principalOf(1000n,1000n,1000n),1000n);
});
test("terms that cannot be applied are refused",()=>{
 assert.equal(validTerms(terms([["a",1,5000]],[])),false);
 assert.equal(validTerms(terms([["a",1,10000]],[])),true);
 assert.equal(validTerms(terms([])),false);
 assert.equal(validTerms(terms([["a",1,5000],["a",2,5000]])),false);
 assert.throws(()=>distributeProfit(-1n,terms([["a",1,5000]])));
});
