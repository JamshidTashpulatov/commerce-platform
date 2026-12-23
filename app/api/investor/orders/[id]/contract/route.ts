import {NextResponse} from "next/server";
import {database,configuredStoreId} from "../../../../../../lib/server/db";
import {requireStoreRole} from "../../../../../../lib/server/auth";
import {isUuid,privateHeaders} from "../../../../../../lib/server/http";
import {customerConfig,customerSummary} from "../../../../../../lib/server/customers";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:privateHeaders});
type Ctx={params:Promise<{id:string}>};
const itemLabel=(i:{name:string;storage_label:string|null;color:string|null;quantity:number})=>[i.name,i.storage_label,i.color].filter(Boolean).join(" ")+(i.quantity>1?` × ${i.quantity}`:"");

/**
 * The contract of an order this investor funds, read-only: number, product, terms, the schedule with
 * each month's state, and the buyer's name with a masked phone. Other orders are not found.
 */
export async function GET(_request:Request,{params}:Ctx){
 try{
 const {id}=await params;if(!isUuid(id))return reply({error:"To‘lov jadvali topilmadi"},404);
 const store=configuredStoreId();const member=await requireStoreRole(store,["investor"]);if(!member)return reply({error:"Ruxsat yo‘q"},403);
 const c=await database().connect();
 try{
 await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
 const o=await c.query(`SELECT o.number,o.customer_record_id FROM orders o WHERE o.store_id=$1 AND o.id=$2
  AND EXISTS(SELECT 1 FROM investor_funding_balances a WHERE a.store_id=o.store_id AND a.order_id=o.id AND a.investor_account_id=$3)`,[store,id,member.account_id]);
 if(!o.rowCount){await c.query("ROLLBACK");return reply({error:"To‘lov jadvali topilmadi"},404);}
 const items=await c.query("SELECT p.name,v.color,v.storage_label,i.quantity FROM order_items i JOIN variants v ON v.store_id=i.store_id AND v.id=i.variant_id JOIN products p ON p.store_id=v.store_id AND p.id=v.product_id WHERE i.store_id=$1 AND i.order_id=$2",[store,id]);
 const t=await c.query("SELECT initial_due_uzs::text,cost_uzs::text FROM order_payment_terms WHERE store_id=$1 AND order_id=$2",[store,id]);
 const rows=await c.query(`SELECT s.due_date::text,s.amount_uzs::text,
  CASE WHEN COALESCE(SUM(r.amount_uzs) FILTER(WHERE v.receipt_id IS NULL),0)>=s.amount_uzs THEN 'paid' WHEN s.due_date < (now() AT TIME ZONE 'Asia/Tashkent')::date THEN 'overdue' ELSE 'pending' END AS state
  FROM installment_contracts k JOIN installment_schedule s ON s.store_id=k.store_id AND s.contract_id=k.id
  LEFT JOIN installment_receipts r ON r.store_id=s.store_id AND r.schedule_id=s.id LEFT JOIN installment_receipt_reversals v ON v.store_id=r.store_id AND v.receipt_id=r.id
  WHERE k.store_id=$1 AND k.order_id=$2 GROUP BY s.id ORDER BY s.sequence_no`,[store,id]);
 const customer=o.rows[0].customer_record_id&&process.env.CUSTOMER_RECORDS_ENABLED==="true"
  ?await c.query("SELECT id,name_cipher,phone_cipher,passport_cipher IS NOT NULL AS has_passport FROM customers WHERE store_id=$1 AND id=$2",[store,o.rows[0].customer_record_id]):{rows:[]};
 await c.query("INSERT INTO audit_events(store_id,actor_id,action,entity_type,entity_id) VALUES($1,$2,'investor_contract_viewed','order',$3)",[store,member.account_id,id]).catch(()=>undefined);
 await c.query("COMMIT");
 let buyer:{name:string;phone:string|null}|null=null;
 if(customer.rows[0]){try{const s=customerSummary(customer.rows[0],store,customerConfig().encryption);buyer={name:s.name,phone:s.phone_masked};}catch{buyer=null;}}
 const number=o.rows[0].number as number;
 return reply({number,buyer,product:items.rows.map(itemLabel).join(", ")||"—",cost:t.rows[0]?.cost_uzs??null,initial:t.rows[0]?.initial_due_uzs??"0",rows:rows.rows,file:`tolov-jadvali-${number}`});
 }catch{await c.query("ROLLBACK");return reply({error:"To‘lov jadvalini yuklab bo‘lmadi"},503);}finally{c.release();}
 }catch{return reply({error:"Xizmat vaqtincha ishlamayapti"},503);}
}
