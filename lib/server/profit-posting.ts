import "server-only";
import type {PoolClient} from "pg";
import {distributeProfit,profitDelta,lineKey,principalOf,validTerms,type ProfitTerms,type ProfitLine} from "../profit-distribution";
import {initialReturnShares} from "../initial-return";

// Crediting is automatic: nobody types these amounts. After anything that can change what an order
// has earned (a receipt, the sale, funding, a tariff), syncOrderProfit brings its postings up to date.
// It only ever adds lines for receipts that have none, so it is safe to call again and again.
export const FUND_BPS={ehson:500,buxgalteriya:500,seller:500} as const;
const zero=BigInt(0);
export type ProfitStatus={state:"none"|"posted"|"pending";reason?:string};

/** The caller holds the order row lock. */
export async function syncOrderProfit(c:PoolClient,store:string,order:string):Promise<ProfitStatus>{
 const o=(await c.query(`SELECT o.sale_status,o.request_status,o.funding_mode,t.payment_type,t.cost_uzs,t.agreed_total_uzs
  FROM orders o LEFT JOIN order_payment_terms t ON t.store_id=o.store_id AND t.order_id=o.id WHERE o.store_id=$1 AND o.id=$2`,[store,order])).rows[0];
 if(!o||o.sale_status!=="sold"||o.request_status==="cancelled"||!o.payment_type)return {state:"none"};
 // The whole of a private order's money stays in the private cash book.
 if(o.funding_mode==="private")return {state:"none"};
 if(!o.cost_uzs)return {state:"pending",reason:"Tan narxi kiritilmagan"};
 const cost=BigInt(o.cost_uzs),price=BigInt(o.agreed_total_uzs);
 const funding=(await c.query("SELECT investor_account_id AS id,amount_uzs FROM order_funding_allocations WHERE store_id=$1 AND order_id=$2 ORDER BY investor_account_id",[store,order])).rows;
 if(funding.reduce((n,f)=>n+BigInt(f.amount_uzs),zero)!==cost)return {state:"pending",reason:"Investorlar biriktirilmagan"};

 if(o.payment_type==="cash"){
  // Each cash receipt returns principal in proportion to funding; the rest of it is profit.
  const receipts=(await c.query(`SELECT r.id,r.amount_uzs,p.principal_uzs,p.profit_uzs FROM order_manual_receipts r
   LEFT JOIN cash_receipt_postings p ON p.store_id=r.store_id AND p.receipt_id=r.id
   WHERE r.store_id=$1 AND r.order_id=$2 AND r.kind='cash'
    AND NOT EXISTS(SELECT 1 FROM order_receipt_reversals v WHERE v.store_id=r.store_id AND v.receipt_id=r.id)
   ORDER BY r.created_at,r.id`,[store,order])).rows;
  let received=zero,principalPosted=zero;
  for(const r of receipts){
   received+=BigInt(r.amount_uzs);
   if(r.principal_uzs!==null){principalPosted+=BigInt(r.principal_uzs);continue;}
   const target=principalOf(received>price?price:received,cost,price);
   let principal=target>principalPosted?target-principalPosted:zero;
   if(principal>BigInt(r.amount_uzs))principal=BigInt(r.amount_uzs);
   const returned=new Map((await c.query(`SELECT i.investor_account_id AS id,COALESCE(SUM(i.amount_uzs),0) AS amount FROM investor_initial_returns i
    WHERE i.store_id=$1 AND i.order_id=$2 AND NOT EXISTS(SELECT 1 FROM order_receipt_reversals v WHERE v.store_id=i.store_id AND v.receipt_id=i.receipt_id)
    GROUP BY 1`,[store,order])).rows.map(x=>[x.id as string,BigInt(x.amount)]));
   const before=[...returned.values()].reduce((n,v)=>n+v,zero);
   if(principal>zero){
    const shares=initialReturnShares(before+principal,funding.map(f=>({id:f.id,invested:BigInt(f.amount_uzs),returned:returned.get(f.id)??zero})));
    for(const s of shares)if(s.share>zero)await c.query("INSERT INTO investor_initial_returns(store_id,order_id,receipt_id,investor_account_id,amount_uzs,recorded_by) SELECT $1,$2,$3,$4,$5,r.recorded_by FROM order_manual_receipts r WHERE r.store_id=$1 AND r.id=$3",[store,order,r.id,s.id,s.share.toString()]);
   }
   await c.query("INSERT INTO cash_receipt_postings(store_id,order_id,receipt_id,principal_uzs,profit_uzs) VALUES($1,$2,$3,$4,$5)",[store,order,r.id,principal.toString(),(BigInt(r.amount_uzs)-principal).toString()]);
   principalPosted+=principal;
  }
 }

 // Receipts that carry profit, oldest first, with the profit each one brought (whole dollars).
 const earned=(await c.query(`
  SELECT 'monthly' AS source,r.id,r.received_at AS at,COALESCE((SELECT SUM(a.profit_uzs) FROM investor_monthly_allocations a WHERE a.store_id=r.store_id AND a.receipt_id=r.id),0) AS profit
   FROM installment_receipts r JOIN installment_schedule s ON s.store_id=r.store_id AND s.id=r.schedule_id
   JOIN installment_contracts k ON k.store_id=s.store_id AND k.id=s.contract_id
   WHERE k.store_id=$1 AND k.order_id=$2 AND NOT EXISTS(SELECT 1 FROM installment_receipt_reversals v WHERE v.store_id=r.store_id AND v.receipt_id=r.id)
  UNION ALL
  SELECT 'cash',r.id,r.created_at,p.profit_uzs FROM cash_receipt_postings p JOIN order_manual_receipts r ON r.store_id=p.store_id AND r.id=p.receipt_id
   WHERE p.store_id=$1 AND p.order_id=$2 AND NOT EXISTS(SELECT 1 FROM order_receipt_reversals v WHERE v.store_id=r.store_id AND v.receipt_id=r.id)
  ORDER BY 3,2`,[store,order])).rows;
 if(!earned.some(e=>BigInt(e.profit)>zero))return {state:"none"};

 let frozen=(await c.query("SELECT ehson_bps,buxgalteriya_bps,seller_bps,investors,founders FROM order_profit_terms WHERE store_id=$1 AND order_id=$2",[store,order])).rows[0];
 if(!frozen){
  // First distribution for this order: freeze today's tariffs and founders on it.
  const founders=(await c.query("SELECT account_id FROM founders WHERE store_id=$1 ORDER BY position",[store])).rows.map(r=>r.account_id as string);
  const tariffs=new Map((await c.query("SELECT DISTINCT ON (investor_account_id) investor_account_id AS id,investor_bps FROM investor_tariffs WHERE store_id=$1 ORDER BY investor_account_id,created_at DESC,id DESC",[store])).rows.map(r=>[r.id as string,r.investor_bps as number]));
  const investors=[];
  for(const f of funding){
   // A founder keeps the whole of their own part.
   const bps=founders.includes(f.id)?10000:tariffs.get(f.id);
   if(bps===undefined)return {state:"pending",reason:"Investor tarifi belgilanmagan"};
   investors.push({id:f.id as string,invested:String(f.amount_uzs),bps});
  }
  if(!founders.length&&investors.some(i=>i.bps<10000))return {state:"pending",reason:"Ta’sischilar belgilanmagan"};
  await c.query("INSERT INTO order_profit_terms(store_id,order_id,ehson_bps,buxgalteriya_bps,seller_bps,investors,founders) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb)",
   [store,order,FUND_BPS.ehson,FUND_BPS.buxgalteriya,FUND_BPS.seller,JSON.stringify(investors),JSON.stringify(founders)]);
  frozen={ehson_bps:FUND_BPS.ehson,buxgalteriya_bps:FUND_BPS.buxgalteriya,seller_bps:FUND_BPS.seller,investors,founders};
 }
 const terms:ProfitTerms={ehsonBps:frozen.ehson_bps,buxgalteriyaBps:frozen.buxgalteriya_bps,sellerBps:frozen.seller_bps,
  investors:(frozen.investors as {id:string;invested:string;bps:number}[]).map(i=>({id:i.id,invested:BigInt(i.invested),investorBps:i.bps})),founders:frozen.founders as string[]};
 if(!validTerms(terms))return {state:"pending",reason:"Taqsimot shartlari noto‘g‘ri"};

 const lines=(await c.query("SELECT source,receipt_id,beneficiary,account_id,amount_cents FROM active_profit_ledger WHERE store_id=$1 AND order_id=$2",[store,order])).rows;
 const done=new Set(lines.map(l=>l.source+":"+l.receipt_id));
 const posted=new Map<string,bigint>();
 for(const l of lines){const k=lineKey({beneficiary:l.beneficiary,account:l.account_id});posted.set(k,(posted.get(k)??zero)+BigInt(l.amount_cents));}
 let cumulative=zero;
 for(const e of earned){
  cumulative+=BigInt(e.profit)*BigInt(100);
  // A receipt that brought no profit (a dollar or two carried into the next month) has nothing to post.
  // Without this it would look undone for ever, and be "corrected" against the later receipts.
  if(BigInt(e.profit)===zero||done.has(e.source+":"+e.id))continue;
  const delta:ProfitLine[]=profitDelta(distributeProfit(cumulative,terms),posted);
  for(const l of delta){
   await c.query("INSERT INTO profit_ledger(store_id,order_id,source,receipt_id,beneficiary,account_id,amount_cents) VALUES($1,$2,$3,$4,$5,$6,$7)",[store,order,e.source,e.id,l.beneficiary,l.account,l.cents.toString()]);
   posted.set(lineKey(l),(posted.get(lineKey(l))??zero)+l.cents);
  }
 }
 return {state:"posted"};
}

/** After a tariff or the founders change, or to apply the rule to sales already in the system. */
export async function syncAllProfit(c:PoolClient,store:string){
 const orders=(await c.query("SELECT id FROM orders WHERE store_id=$1 AND sale_status='sold' AND request_status<>'cancelled' ORDER BY created_at,id LIMIT 2000 FOR UPDATE",[store])).rows;
 const result={posted:0,pending:0};
 for(const o of orders){const s=await syncOrderProfit(c,store,o.id);if(s.state==="posted")result.posted++;else if(s.state==="pending")result.pending++;}
 return result;
}
