import {NextResponse} from "next/server";
import {database,configuredStoreId} from "../../../../lib/server/db";
import {requireStoreRole} from "../../../../lib/server/auth";
import {isUuid,privateHeaders} from "../../../../lib/server/http";
import {validDate} from "../../../../lib/installment-schedule";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:privateHeaders});
export async function GET(request:Request){
 const q=new URL(request.url).searchParams;
 const from=q.get("from"),to=q.get("to"),target=q.get("accountId");
 if(!validDate(from)||!validDate(to)||from>to||from<"2000-01-01"||to>"2099-12-31"||(Date.parse(to)-Date.parse(from))/86400000>3660||(target!==null&&!isUuid(target)))return reply({error:"Hisobot davrini tekshiring"},400);
 try{
 const store=configuredStoreId();
 const member=await requireStoreRole(store,target?["owner","admin"]:["investor"]);
 if(!member)return reply({error:"Ruxsat yo‘q"},403);
 const account=target??member.account_id;
 const c=await database().connect();
 try{
 await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
 const investor=await c.query("SELECT 1 FROM memberships WHERE store_id=$1 AND account_id=$2 AND role='investor'",[store,account]);
 if(!investor.rowCount){await c.query("ROLLBACK");return reply({error:"Investor topilmadi"},404);}
 const values=[store,account,from,to];
 const filter="store_id=$1 AND investor_account_id=$2 AND created_at >= ($3::date::timestamp AT TIME ZONE 'Asia/Tashkent') AND created_at < (($4::date+1)::timestamp AT TIME ZONE 'Asia/Tashkent')";
 const months=await c.query(`SELECT to_char(created_at AT TIME ZONE 'Asia/Tashkent','YYYY-MM') AS month,
 COALESCE(SUM(amount_uzs) FILTER(WHERE event_type='contribution'),0)::text AS contributed,
 COALESCE(SUM(amount_uzs) FILTER(WHERE event_type='withdrawal'),0)::text AS withdrawn,
 COALESCE(SUM(amount_uzs) FILTER(WHERE event_type='distribution'),0)::text AS distributed,
 COALESCE(SUM(amount_uzs) FILTER(WHERE event_type IN ('principal_return','principal_correction')),0)::text AS returned
 FROM investor_report_movements WHERE ${filter} GROUP BY 1 ORDER BY 1`,values);
 const entries=await c.query(`SELECT id,event_type,amount_uzs::text,created_at FROM investor_report_movements WHERE ${filter} ORDER BY created_at DESC,id DESC,event_type LIMIT 201`,values);
 // Profit comes from the distribution ledger, in cents: the investor's own share and, for a founder, the company share.
 const ledgerFilter="l.store_id=$1 AND l.account_id=$2 AND l.created_at >= ($3::date::timestamp AT TIME ZONE 'Asia/Tashkent') AND l.created_at < (($4::date+1)::timestamp AT TIME ZONE 'Asia/Tashkent')";
 const profit=await c.query(`SELECT to_char(l.created_at AT TIME ZONE 'Asia/Tashkent','YYYY-MM') AS month,
  COALESCE(SUM(l.amount_cents) FILTER(WHERE l.beneficiary='investor'),0)::text AS received_profit_cents,
  COALESCE(SUM(l.amount_cents) FILTER(WHERE l.beneficiary='founder'),0)::text AS company_share_cents
  FROM active_profit_ledger l WHERE ${ledgerFilter} GROUP BY 1`,values);
 const lines=await c.query(`SELECT l.id,l.order_id,CASE l.beneficiary WHEN 'founder' THEN 'company_share' ELSE 'received_profit' END AS event_type,l.amount_cents::text,l.created_at
  FROM active_profit_ledger l WHERE ${ledgerFilter} ORDER BY l.created_at DESC,l.id DESC LIMIT 201`,values);
 // Each movement is tied to its order: which product, what it sold for and this investor's part in it.
 const receiptIds=entries.rows.filter(r=>r.event_type!=="contribution"&&r.event_type!=="withdrawal"&&r.event_type!=="distribution").map(r=>r.id);
 const owners=receiptIds.length?await c.query(`SELECT id,order_id FROM order_manual_receipts WHERE store_id=$1 AND id=ANY($2::uuid[])
  UNION ALL SELECT r.id,k.order_id FROM installment_receipts r JOIN installment_schedule s ON s.store_id=r.store_id AND s.id=r.schedule_id
  JOIN installment_contracts k ON k.store_id=s.store_id AND k.id=s.contract_id WHERE r.store_id=$1 AND r.id=ANY($2::uuid[])`,[store,receiptIds]):{rows:[]};
 const orderOf=new Map<string,string>(owners.rows.map(r=>[r.id,r.order_id]));
 for(const r of entries.rows)r.order_id=orderOf.get(r.id)??null;
 const orderIds=[...new Set([...entries.rows,...lines.rows].map(r=>r.order_id).filter(Boolean))];
 const info=orderIds.length?await c.query(`SELECT o.id,o.number,
   (SELECT p.name||CASE WHEN count(*) OVER ()>1 THEN ' +'||(count(*) OVER ()-1) ELSE '' END FROM order_items i JOIN variants v ON v.store_id=i.store_id AND v.id=i.variant_id JOIN products p ON p.store_id=v.store_id AND p.id=v.product_id
     WHERE i.store_id=o.store_id AND i.order_id=o.id ORDER BY i.id LIMIT 1) AS product,
   COALESCE(t.agreed_total_uzs,(SELECT SUM(i.unit_price_uzs::numeric*i.quantity) FROM order_items i WHERE i.store_id=o.store_id AND i.order_id=o.id))::text AS sale_uzs,
   t.cost_uzs::text,t.payment_type,
   (SELECT SUM(a.amount_uzs) FROM order_funding_allocations a WHERE a.store_id=o.store_id AND a.order_id=o.id AND a.investor_account_id=$3)::text AS invested_uzs,
   (SELECT SUM(a.amount_uzs) FROM order_funding_allocations a WHERE a.store_id=o.store_id AND a.order_id=o.id)::text AS funded_uzs
  FROM orders o LEFT JOIN order_payment_terms t ON t.store_id=o.store_id AND t.order_id=o.id
  WHERE o.store_id=$1 AND o.id=ANY($2::uuid[])`,[store,orderIds,account]):{rows:[]};
 const orders=Object.fromEntries(info.rows.map(r=>[r.id,{number:r.number,product:r.product,sale_uzs:r.sale_uzs,cost_uzs:r.cost_uzs,payment_type:r.payment_type,invested_uzs:r.invested_uzs,funded_uzs:r.funded_uzs}]));
 await c.query("COMMIT");
 const byMonth=new Map<string,Record<string,string>>();
 const blank={contributed:"0",withdrawn:"0",distributed:"0",returned:"0",received_profit_cents:"0",company_share_cents:"0"};
 for(const m of months.rows)byMonth.set(m.month,{...blank,...m});
 for(const m of profit.rows)byMonth.set(m.month,{...(byMonth.get(m.month)??{...blank,month:m.month}),...m});
 const all=[...entries.rows,...lines.rows].sort((a,b)=>b.created_at.getTime()-a.created_at.getTime());
 return reply({from,to,months:[...byMonth.values()].sort((a,b)=>a.month<b.month?-1:1),entries:all.slice(0,200),orders,truncated:all.length>200});
 }catch{await c.query("ROLLBACK");return reply({error:"Hisobotni yuklab bo‘lmadi"},503);}finally{c.release();}
 }catch{return reply({error:"Xizmat vaqtincha ishlamayapti"},503);}
}
