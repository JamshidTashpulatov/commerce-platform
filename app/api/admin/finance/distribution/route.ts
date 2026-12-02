import {NextResponse} from "next/server";
import {database,configuredStoreId} from "../../../../../lib/server/db";
import {requireStoreRole} from "../../../../../lib/server/auth";
import {sameOrigin,privateHeaders} from "../../../../../lib/server/http";
import {syncAllProfit} from "../../../../../lib/server/profit-posting";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:privateHeaders});

// Running totals and history of distributed profit, in cents. Owner and administrator only.
export async function GET(){
 try{
 const store=configuredStoreId();if(!await requireStoreRole(store,["owner","admin"]))return reply({error:"Ruxsat yo‘q"},403);
 const c=await database().connect();
 try{
 await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
 const funds=await c.query("SELECT beneficiary,COALESCE(SUM(amount_cents),0)::text AS cents FROM active_profit_ledger WHERE store_id=$1 GROUP BY 1",[store]);
 const people=await c.query(`SELECT l.beneficiary,l.account_id,COALESCE(p.display_name,'Investor '||left(l.account_id::text,8)) AS name,SUM(l.amount_cents)::text AS cents
  FROM active_profit_ledger l LEFT JOIN investor_profiles p ON p.store_id=l.store_id AND p.account_id=l.account_id
  WHERE l.store_id=$1 AND l.account_id IS NOT NULL GROUP BY 1,2,3 ORDER BY 3,2`,[store]);
 const founders=await c.query("SELECT f.account_id,COALESCE(p.display_name,'Investor '||left(f.account_id::text,8)) AS name FROM founders f LEFT JOIN investor_profiles p ON p.store_id=f.store_id AND p.account_id=f.account_id WHERE f.store_id=$1 ORDER BY f.position",[store]);
 // History: one row per receipt, with what each kind of beneficiary got from it.
 const history=await c.query(`SELECT l.order_id,l.source,l.receipt_id,MIN(l.created_at) AS at,
   (SELECT string_agg(pr.name,', ') FROM order_items i JOIN variants v ON v.store_id=i.store_id AND v.id=i.variant_id JOIN products pr ON pr.store_id=v.store_id AND pr.id=v.product_id WHERE i.store_id=l.store_id AND i.order_id=l.order_id) AS product,
   SUM(l.amount_cents)::text AS total_cents,
   COALESCE(SUM(l.amount_cents) FILTER(WHERE l.beneficiary='ehson'),0)::text AS ehson_cents,
   COALESCE(SUM(l.amount_cents) FILTER(WHERE l.beneficiary='buxgalteriya'),0)::text AS buxgalteriya_cents,
   COALESCE(SUM(l.amount_cents) FILTER(WHERE l.beneficiary='seller'),0)::text AS seller_cents,
   COALESCE(SUM(l.amount_cents) FILTER(WHERE l.beneficiary='investor'),0)::text AS investors_cents,
   COALESCE(SUM(l.amount_cents) FILTER(WHERE l.beneficiary='founder'),0)::text AS company_cents
  FROM active_profit_ledger l WHERE l.store_id=$1 GROUP BY l.store_id,l.order_id,l.source,l.receipt_id ORDER BY at DESC,l.receipt_id LIMIT 201`,[store]);
 // Sold orders that have received money but are not distributed yet, with what is missing.
 const pending=await c.query(`SELECT o.id,o.created_at,
   CASE WHEN t.cost_uzs IS NULL THEN 'Tan narxi kiritilmagan'
        WHEN COALESCE((SELECT SUM(a.amount_uzs) FROM order_funding_allocations a WHERE a.store_id=o.store_id AND a.order_id=o.id),0)<>t.cost_uzs THEN 'Investorlar biriktirilmagan'
        ELSE 'Tarif yoki ta’sischilar belgilanmagan' END AS reason,
   (SELECT string_agg(pr.name,', ') FROM order_items i JOIN variants v ON v.store_id=i.store_id AND v.id=i.variant_id JOIN products pr ON pr.store_id=v.store_id AND pr.id=v.product_id WHERE i.store_id=o.store_id AND i.order_id=o.id) AS product
  FROM orders o JOIN order_payment_terms t ON t.store_id=o.store_id AND t.order_id=o.id
  WHERE o.store_id=$1 AND o.sale_status='sold' AND o.request_status<>'cancelled' AND t.agreed_total_uzs>COALESCE(t.cost_uzs,0)
   AND NOT EXISTS(SELECT 1 FROM order_profit_terms x WHERE x.store_id=o.store_id AND x.order_id=o.id)
   AND (EXISTS(SELECT 1 FROM order_manual_receipts r WHERE r.store_id=o.store_id AND r.order_id=o.id AND r.kind='cash' AND NOT EXISTS(SELECT 1 FROM order_receipt_reversals v WHERE v.store_id=r.store_id AND v.receipt_id=r.id))
     OR EXISTS(SELECT 1 FROM installment_contracts k JOIN installment_schedule s ON s.store_id=k.store_id AND s.contract_id=k.id JOIN installment_receipts r ON r.store_id=s.store_id AND r.schedule_id=s.id
        WHERE k.store_id=o.store_id AND k.order_id=o.id AND NOT EXISTS(SELECT 1 FROM installment_receipt_reversals v WHERE v.store_id=r.store_id AND v.receipt_id=r.id)))
  ORDER BY o.created_at DESC LIMIT 100`,[store]);
 await c.query("COMMIT");
 const fund=(k:string)=>funds.rows.find(r=>r.beneficiary===k)?.cents??"0";
 const of=(kind:string,id:string)=>people.rows.find(r=>r.beneficiary===kind&&r.account_id===id)?.cents??"0";
 return reply({
  totals:{ehson_cents:fund("ehson"),buxgalteriya_cents:fund("buxgalteriya"),seller_cents:fund("seller"),investors_cents:fund("investor"),company_cents:fund("founder")},
  founders:founders.rows.map(f=>({account_id:f.account_id,name:f.name,company_cents:of("founder",f.account_id),own_cents:of("investor",f.account_id)})),
  investors:people.rows.filter(r=>r.beneficiary==="investor").map(r=>({account_id:r.account_id,name:r.name,cents:r.cents})),
  history:history.rows.slice(0,200),truncated:history.rows.length>200,pending:pending.rows});
 }catch{await c.query("ROLLBACK");return reply({error:"Foyda taqsimotini yuklab bo‘lmadi"},503);}finally{c.release();}
 }catch{return reply({error:"Xizmat vaqtincha ishlamayapti"},503);}
}
// Recompute: applies the rule to every sold order that still has undistributed receipts.
export async function POST(request:Request){
 if(!sameOrigin(request))return reply({error:"Ruxsat yo‘q"},403);
 try{
 const store=configuredStoreId();const member=await requireStoreRole(store,["owner","admin"]);if(!member)return reply({error:"Ruxsat yo‘q"},403);
 const c=await database().connect();
 try{
 await c.query("BEGIN");
 const synced=await syncAllProfit(c,store);
 await c.query("INSERT INTO audit_events(store_id,actor_id,action,entity_type,entity_id) VALUES($1,$2,'profit_distribution_synced','store',$1)",[store,member.account_id]);
 await c.query("COMMIT");return reply({ok:true,...synced});
 }catch{await c.query("ROLLBACK");return reply({error:"Qayta hisoblab bo‘lmadi"},503);}finally{c.release();}
 }catch{return reply({error:"Xizmat vaqtincha ishlamayapti"},503);}
}
