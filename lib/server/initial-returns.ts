import type {PoolClient} from "pg";
import {database} from "./db";
import {initialReturnShares} from "../initial-return";

const zero=BigInt(0);

export type Funding={id:string;name:string;invested:bigint;outstanding:bigint};
export type Receipt={id:string;amount:bigint;received_on:string;rows:Map<string,bigint>;created_at:Date|null};
export type State={sold:boolean;cancelled:boolean;installment:boolean;cost:bigint|null;funding:Funding[];receipts:Receipt[];monthly:number};

// Everything the return rules look at, read in one place so GET and POST decide the same way.
export async function readState(c:PoolClient,store:string,id:string,lock:boolean):Promise<State|null>{
 const o=await c.query("SELECT sale_status,request_status FROM orders WHERE store_id=$1 AND id=$2"+(lock?" FOR UPDATE":""),[store,id]);
 if(!o.rowCount)return null;
 const t=await c.query("SELECT cost_uzs,payment_type FROM order_payment_terms WHERE store_id=$1 AND order_id=$2",[store,id]);
 const funding=await c.query("SELECT a.investor_account_id AS id,COALESCE(p.display_name,'Investor '||left(a.investor_account_id::text,8)) AS name,a.amount_uzs,a.outstanding_uzs FROM investor_funding_balances a LEFT JOIN investor_profiles p ON p.store_id=a.store_id AND p.account_id=a.investor_account_id WHERE a.store_id=$1 AND a.order_id=$2 ORDER BY a.investor_account_id",[store,id]);
 const receipts=await c.query("SELECT r.id,r.amount_uzs,r.received_on::text FROM order_manual_receipts r LEFT JOIN order_receipt_reversals v ON v.store_id=r.store_id AND v.receipt_id=r.id WHERE r.store_id=$1 AND r.order_id=$2 AND r.kind='initial' AND v.receipt_id IS NULL ORDER BY r.created_at,r.id",[store,id]);
 const returns=await c.query("SELECT receipt_id,investor_account_id,amount_uzs,created_at FROM investor_initial_returns WHERE store_id=$1 AND order_id=$2",[store,id]);
 const monthly=await c.query("SELECT count(*)::int AS n FROM active_monthly_allocations WHERE store_id=$1 AND order_id=$2",[store,id]);
 return {
  sold:o.rows[0].sale_status==="sold",cancelled:o.rows[0].request_status==="cancelled",
  installment:t.rows[0]?.payment_type==="installment",cost:t.rows[0]?.cost_uzs?BigInt(t.rows[0].cost_uzs):null,
  funding:funding.rows.map(r=>({id:r.id,name:r.name,invested:BigInt(r.amount_uzs),outstanding:BigInt(r.outstanding_uzs)})),
  receipts:receipts.rows.map(r=>{
   const own=returns.rows.filter(x=>x.receipt_id===r.id);
   return {id:r.id,amount:BigInt(r.amount_uzs),received_on:r.received_on,rows:new Map(own.map(x=>[x.investor_account_id as string,BigInt(x.amount_uzs)])),
    created_at:own.length?own.reduce((d:Date,x)=>x.created_at<d?x.created_at:d,own[0].created_at):null};
  }),
  monthly:monthly.rows[0].n,
 };
}
export const fullyFunded=(s:State)=>s.cost!==null&&s.funding.reduce((n,f)=>n+f.invested,zero)===s.cost;
export const posted=(s:State)=>s.receipts.filter(r=>r.rows.size>0);
export const returnedTo=(s:State,investor:string)=>posted(s).reduce((n,r)=>n+(r.rows.get(investor)??zero),zero);

// What the system would post for one not yet posted receipt: proportional to funding, on top of earlier returns.
export function sharesFor(s:State,receipt:Receipt){
 const before=posted(s).reduce((n,r)=>n+r.amount,zero);
 return initialReturnShares(before+receipt.amount,s.funding.map(f=>({id:f.id,invested:f.invested,returned:returnedTo(s,f.id)})));
}


/**
 * Returns every initial payment that is not split yet to the order's investors, in proportion to
 * what each put into the product. Runs after a sale is confirmed, investors are assigned or an
 * initial payment is recorded, so nobody has to confirm it by hand. Does nothing until the order is
 * sold on instalment and its cost is fully funded. Never throws: the "Qaytimni tasdiqlash" button
 * stays as the fallback.
 */
export async function autoPostInitialReturns(store:string,id:string,actor:string):Promise<number>{
 if(process.env.INVESTOR_FUNDING_ENABLED!=="true")return 0;
 const c=await database().connect();
 try{
  await c.query("BEGIN");
  let s=await readState(c,store,id,true);
  if(!s||!s.sold||s.cancelled||!s.installment||!fullyFunded(s)||!s.receipts.some(r=>!r.rows.size)){await c.query("ROLLBACK");return 0;}
  for(const f of s.funding){
   const lock=await c.query("SELECT role FROM memberships WHERE store_id=$1 AND account_id=$2 FOR UPDATE",[store,f.id]);
   if(lock.rows[0]?.role!=="investor"){await c.query("ROLLBACK");return 0;}
  }
  let count=0;
  for(;;){
   s=(await readState(c,store,id,false))!;
   const receipt=s.receipts.find(r=>!r.rows.size);
   if(!receipt)break;
   const shares=sharesFor(s,receipt);
   for(const x of shares){
    if(x.share===zero)continue;
    if(x.share>s.funding.find(f=>f.id===x.id)!.outstanding){await c.query("ROLLBACK");return 0;}
    await c.query("INSERT INTO investor_initial_returns(store_id,order_id,receipt_id,investor_account_id,amount_uzs,recorded_by) VALUES($1,$2,$3,$4,$5,$6)",[store,id,receipt.id,x.id,x.share.toString(),actor]);
   }
   count++;
  }
  await c.query("INSERT INTO audit_events(store_id,actor_id,action,entity_type,entity_id) VALUES($1,$2,'initial_capital_return_posted','order',$3)",[store,actor,id]);
  await c.query("COMMIT");
  return count;
 }catch{await c.query("ROLLBACK").catch(()=>{});return 0;}finally{c.release();}
}
