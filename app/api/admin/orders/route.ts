import {NextResponse} from "next/server";
import {database,configuredStoreId} from "../../../../lib/server/db";
import {requireStoreRole} from "../../../../lib/server/auth";
import {isUuid,sameOrigin,smallJson,privateHeaders} from "../../../../lib/server/http";
import {customerConfig} from "../../../../lib/server/customers";
import {unseal,fieldContext} from "../../../../lib/server/customer-crypto";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const response=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:privateHeaders});
export async function GET(request:Request){
 try{
  const storeId=configuredStoreId();
  if(!await requireStoreRole(storeId,["owner","admin","seller"]))return response({error:"Ruxsat yo‘q"},403);
  const params = new URL(request.url).searchParams;
  const after = params.get("after");
  const status = params.get("status") || null;
  const period = params.get("period") || null;
  // "94", "№94" and "#94" find order №94; hex text matches the id; anything else is a buyer's name.
  const raw = params.get("q")?.trim().toLowerCase().replace(/^[№#]\s*/,"") || "";
  if ((after !== null && !isUuid(after)) || (status && !["new","draft","active","closed","sold","cancelled"].includes(status))
    || (period && !["today","7d","30d","month"].includes(period)) || raw.length>80) {
    return response({error:"Qidiruv yoki filtrni tekshiring"},400);
  }
  const search = /^[0-9a-f-]{1,36}$/.test(raw) ? raw : null;
  // Names are sealed, so they are opened and matched here; the matching buyers' ids go to the query.
  let buyers:string[]|null=null;
  if(raw && (!search || !/^[0-9]+$/.test(raw))){
    let key:Buffer|null=null;try{key=customerConfig().encryption;}catch{}
    if(key){
      const all=await database().query("SELECT id,name_cipher FROM customers WHERE store_id=$1",[storeId]);
      buyers=all.rows.filter(r=>{try{return unseal(key,r.name_cipher,fieldContext(storeId,r.id,"name")).toLowerCase().includes(raw);}catch{return false;}}).map(r=>r.id);
    }else buyers=[];
  }
  const {rows} = await database().query(
    `WITH page AS (
       SELECT o.*,t.payment_type,ic.status AS contract_status FROM orders o
         LEFT JOIN order_payment_terms t ON t.store_id=o.store_id AND t.order_id=o.id
         LEFT JOIN installment_contracts ic ON ic.store_id=o.store_id AND ic.order_id=o.id AND ic.status IN ('active','settled')
         WHERE o.store_id=$1
         -- The same rule as orderStateKey in components/admin/order-status.ts.
         AND ($2::text IS NULL OR $2=CASE WHEN o.request_status='cancelled' THEN 'cancelled'
           WHEN o.sale_status='sold' AND t.payment_type='installment' AND ic.status='settled' THEN 'closed'
           WHEN o.sale_status='sold' AND t.payment_type='installment' THEN 'active'
           WHEN o.sale_status='sold' THEN 'sold'
           WHEN o.source='website' AND o.request_status='new' THEN 'new'
           ELSE 'draft' END)
         AND (($3::text IS NULL AND $5::uuid[] IS NULL) OR ($3::text IS NOT NULL AND CASE WHEN $3 ~ '^[0-9]{1,9}$' THEN o.number=$3::integer ELSE strpos(o.id::text,$3)>0 END) OR o.customer_record_id=ANY($5::uuid[]))
         AND ($6::text IS NULL OR (o.created_at AT TIME ZONE 'Asia/Tashkent')::date >= CASE $6
           WHEN 'today' THEN (now() AT TIME ZONE 'Asia/Tashkent')::date
           WHEN '7d' THEN (now() AT TIME ZONE 'Asia/Tashkent')::date-6
           WHEN '30d' THEN (now() AT TIME ZONE 'Asia/Tashkent')::date-29
           ELSE date_trunc('month',now() AT TIME ZONE 'Asia/Tashkent')::date END)
         AND ($4::uuid IS NULL OR (o.created_at,o.id) < (
           SELECT created_at,id FROM orders WHERE store_id=$1 AND id=$4))
       ORDER BY o.created_at DESC,o.id DESC LIMIT 101
     )
     SELECT o.id,o.number,o.source,o.request_status,o.sale_status,o.fulfillment_status,o.revision,o.payment_type,o.contract_status,
       o.currency,o.created_at,(SELECT w.reference FROM website_checkouts w WHERE w.store_id=o.store_id AND w.id=o.website_checkout_id) AS website_reference,
       cu.id AS customer_id,cu.name_cipher AS customer_cipher,wc.id AS checkout_id,wc.name_cipher AS checkout_cipher,
       (SELECT p.name||CASE WHEN count(*) OVER ()>1 THEN ' +'||(count(*) OVER ()-1) ELSE '' END FROM order_items i JOIN variants v ON v.store_id=i.store_id AND v.id=i.variant_id JOIN products p ON p.store_id=v.store_id AND p.id=v.product_id
         WHERE i.store_id=o.store_id AND i.order_id=o.id ORDER BY i.id LIMIT 1) AS product,COALESCE((
         SELECT SUM(i.unit_price_uzs::numeric*i.quantity) FROM order_items i
         WHERE i.store_id=o.store_id AND i.order_id=o.id
       ),0)::text AS total_uzs FROM page o
       LEFT JOIN customers cu ON cu.store_id=o.store_id AND cu.id=o.customer_record_id
       LEFT JOIN website_checkouts wc ON wc.store_id=o.store_id AND wc.id=o.website_checkout_id
       ORDER BY o.created_at DESC,o.id DESC`,
    [storeId,status,search,after,buyers,period]
  );
  // Buyer names are sealed; open them here when the customer module is on, otherwise leave them out.
  let key:Buffer|null=null;try{key=customerConfig().encryption;}catch{}
  const open=(cipher:string|null,id:string|null)=>{if(!key||!cipher||!id)return null;try{return unseal(key,cipher,fieldContext(storeId,id,"name"));}catch{return null;}};
  const items = rows.slice(0,100).map(({customer_id,customer_cipher,checkout_id,checkout_cipher,...o})=>({...o,customer_name:open(customer_cipher,customer_id)??open(checkout_cipher,checkout_id)}));
  return response({items,next:rows.length>100 ? items[99].id : null});
 }catch{return response({error:"Xizmat vaqtincha ishlamayapti"},503);}
}
export async function POST(request:Request){
 if(!sameOrigin(request))return response({error:"Ruxsat yo‘q"},403);
 const body=await smallJson(request);
 if(!body||!isUuid(body.variantId)||!isUuid(body.requestKey)||typeof body.quantity!=="number"||!Number.isSafeInteger(body.quantity)||body.quantity<1||body.quantity>100)return response({error:"Ma’lumotlarni tekshiring"},400);
 try{
  const storeId=configuredStoreId();const member=await requireStoreRole(storeId,["owner","admin","seller"]);
  if(!member)return response({error:"Ruxsat yo‘q"},403);
  const c=await database().connect();
  try{
   await c.query("BEGIN");
   const result=await c.query("INSERT INTO orders(store_id,source,created_by,request_key) VALUES($1,'staff',$2,$3) ON CONFLICT(store_id,request_key) DO NOTHING RETURNING id",[storeId,member.account_id,body.requestKey]);
   if (!result.rowCount) {
     const existing = await c.query(
       `SELECT o.id, o.created_by, i.variant_id, i.quantity FROM orders o
        LEFT JOIN order_items i ON i.store_id=o.store_id AND i.order_id=o.id
        WHERE o.store_id=$1 AND o.request_key=$2 AND o.source='staff'`,
       [storeId,body.requestKey]
     );
     const item = existing.rows[0];
     const matches = existing.rowCount === 1 && item.created_by === member.account_id
       && item.variant_id === body.variantId.toLowerCase() && item.quantity === body.quantity;
     await c.query("ROLLBACK");
     return matches ? response({id:item.id,repeated:true}) : response({error:"So‘rov kaliti band"},409);
   }
   const variant=await c.query("SELECT id,quantity,price_uzs FROM variants WHERE store_id=$1 AND id=$2 AND active=true FOR UPDATE",[storeId,body.variantId]);
   if(!variant.rows.length||variant.rows[0].quantity<body.quantity){await c.query("ROLLBACK");return response({error:"Mahsulot yetarli emas"},409);}
   const id=result.rows[0].id;
   await c.query("INSERT INTO order_items(store_id,order_id,variant_id,quantity,unit_price_uzs) VALUES($1,$2,$3,$4,$5)",[storeId,id,body.variantId,body.quantity,variant.rows[0].price_uzs]);
   await c.query("INSERT INTO audit_events(store_id,actor_id,action,entity_type,entity_id) VALUES($1,$2,'request_created','order',$3)",[storeId,member.account_id,id]);
   await c.query("COMMIT");return response({id},201);
  }catch{await c.query("ROLLBACK");return response({error:"Saqlash imkoni bo‘lmadi"},503);}finally{c.release();}
 }catch{return response({error:"Xizmat vaqtincha ishlamayapti"},503);}
}
