import {NextResponse} from "next/server";
import {randomUUID} from "node:crypto";
import {database,configuredStoreId} from "../../../../lib/server/db";
import {requireStoreRole} from "../../../../lib/server/auth";
import {isUuid,sameOrigin,smallJson,privateHeaders} from "../../../../lib/server/http";
import {customerConfig,customerSummary} from "../../../../lib/server/customers";
import {normalizedPhone,lookupPhone,seal,fieldContext} from "../../../../lib/server/customer-crypto";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:privateHeaders});
export async function POST(request:Request){
 if(!sameOrigin(request))return reply({error:"Ruxsat yo‘q"},403);
 const b=await smallJson(request);
 // A passport can be added later to a customer who has none (a cash buyer who now takes an instalment).
 // It is never replaced or shown again.
 if(b?.action==="passport"){
  const passport=typeof b.passport==="string"?b.passport.trim().toUpperCase():"";
  if(!isUuid(b.customerId)||!/^[A-Z0-9]{6,20}$/.test(passport))return reply({error:"Pasport yoki ID raqamini tekshiring: 6 dan 20 gacha harf va raqam"},400);
  try{
   const store=configuredStoreId();const member=await requireStoreRole(store,["owner","admin","seller"]);if(!member)return reply({error:"Ruxsat yo‘q"},403);
   const keys=customerConfig();const id=String(b.customerId).toLowerCase();
   const c=await database().connect();
   try{
    await c.query("BEGIN");
    const row=await c.query("SELECT passport_cipher IS NOT NULL AS has_passport FROM customers WHERE store_id=$1 AND id=$2 FOR UPDATE",[store,id]);
    if(!row.rowCount){await c.query("ROLLBACK");return reply({error:"Mijoz topilmadi"},404);}
    if(row.rows[0].has_passport){await c.query("ROLLBACK");return reply({error:"Bu mijozda pasport ma’lumoti bor. Uni almashtirib bo‘lmaydi."},409);}
    const saved=await c.query("UPDATE customers SET passport_cipher=$3 WHERE store_id=$1 AND id=$2 RETURNING id,name_cipher,phone_cipher,relation_cipher,passport_cipher IS NOT NULL AS has_passport",[store,id,seal(keys.encryption,passport,fieldContext(store,id,"passport"))]);
    await c.query("INSERT INTO audit_events(store_id,actor_id,action,entity_type,entity_id) VALUES($1,$2,'customer_passport_added','customer',$3)",[store,member.account_id,id]);
    await c.query("COMMIT");return reply({customer:customerSummary(saved.rows[0],store,keys.encryption)});
   }catch{await c.query("ROLLBACK");return reply({error:"Pasport ma’lumotini saqlab bo‘lmadi"},503);}finally{c.release();}
  }catch{return reply({error:"Mijozlar moduli sozlanmagan yoki vaqtincha ishlamayapti"},503);}
 }
 // A phone can be added later to a customer saved without one. A saved phone is never replaced here.
 if(b?.action==="phone"){
  const added=normalizedPhone(b.phone);
  if(!isUuid(b.customerId)||!added)return reply({error:"Telefon raqamini xalqaro formatda kiriting"},400);
  try{
   const store=configuredStoreId();const member=await requireStoreRole(store,["owner","admin","seller"]);if(!member)return reply({error:"Ruxsat yo‘q"},403);
   const keys=customerConfig();const id=String(b.customerId).toLowerCase();
   const c=await database().connect();
   try{
    await c.query("BEGIN");
    const row=await c.query("SELECT phone_cipher IS NOT NULL AS has_phone FROM customers WHERE store_id=$1 AND id=$2 FOR UPDATE",[store,id]);
    if(!row.rowCount){await c.query("ROLLBACK");return reply({error:"Mijoz topilmadi"},404);}
    if(row.rows[0].has_phone){await c.query("ROLLBACK");return reply({error:"Bu mijozda telefon raqami bor."},409);}
    const saved=await c.query("UPDATE customers SET phone_cipher=$3,phone_lookup=$4 WHERE store_id=$1 AND id=$2 RETURNING id,name_cipher,phone_cipher,relation_cipher,passport_cipher IS NOT NULL AS has_passport",[store,id,seal(keys.encryption,added,fieldContext(store,id,"phone")),lookupPhone(keys.lookup,store,added)]);
    await c.query("INSERT INTO audit_events(store_id,actor_id,action,entity_type,entity_id) VALUES($1,$2,'customer_phone_added','customer',$3)",[store,member.account_id,id]);
    await c.query("COMMIT");return reply({customer:customerSummary(saved.rows[0],store,keys.encryption)});
   }catch(e){
    await c.query("ROLLBACK");
    if((e as {code?:string}).code==="23505")return reply({error:"Bu raqam boshqa mijozga yozilgan."},409);
    return reply({error:"Telefon raqamini saqlab bo‘lmadi"},503);
   }finally{c.release();}
  }catch{return reply({error:"Mijozlar moduli sozlanmagan yoki vaqtincha ishlamayapti"},503);}
 }
 // The phone may be left out when a customer is created; a wrong one is still refused.
 const noPhone=b?.action==="create"&&(b.phone===undefined||b.phone===null||b.phone==="");
 const phone=noPhone?null:normalizedPhone(b?.phone);
 if(!b||(!phone&&!noPhone)||!["find","create"].includes(String(b.action)))return reply({error:"Telefon raqamini xalqaro formatda kiriting"},400);
 const name=typeof b.name==="string"?b.name.trim():"";
 const passport=typeof b.passport==="string"?b.passport.trim().toUpperCase():"";
 const relation=typeof b.relation==="string"?b.relation.trim():"";
 if(b.action==="create"&&(name.length<2||name.length>120||(passport&&!/^[A-Z0-9]{6,20}$/.test(passport))))return reply({error:"Ism yoki hujjat raqamini tekshiring"},400);
 if(relation.length>120)return reply({error:"«Aloqasi» 120 belgidan oshmasin"},400);
 try{
 const store=configuredStoreId();const member=await requireStoreRole(store,["owner","admin","seller"]);if(!member)return reply({error:"Ruxsat yo‘q"},403);
 const keys=customerConfig();const hash=phone?lookupPhone(keys.lookup,store,phone):null;
 const c=await database().connect();
 try{
 await c.query("BEGIN");
 if(b.action==="find"){
 const result=await c.query("SELECT id,name_cipher,phone_cipher,relation_cipher,passport_cipher IS NOT NULL AS has_passport FROM customers WHERE store_id=$1 AND phone_lookup=$2",[store,hash]);
 const item=result.rows[0]?customerSummary(result.rows[0],store,keys.encryption):null;
 await c.query("COMMIT");return reply({customer:item});
 }
 const id=randomUUID();
 const result=await c.query("INSERT INTO customers(id,store_id,name_cipher,phone_cipher,phone_lookup,passport_cipher,relation_cipher,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(store_id,phone_lookup) DO NOTHING RETURNING id,name_cipher,phone_cipher,relation_cipher,passport_cipher IS NOT NULL AS has_passport",[id,store,seal(keys.encryption,name,fieldContext(store,id,"name")),phone?seal(keys.encryption,phone,fieldContext(store,id,"phone")):null,hash,passport?seal(keys.encryption,passport,fieldContext(store,id,"passport")):null,relation?seal(keys.encryption,relation,fieldContext(store,id,"relation")):null,member.account_id]);
 if(!result.rowCount){await c.query("ROLLBACK");return reply({error:"Ushbu telefon raqamli mijoz mavjud. Qidiruvdan foydalaning."},409);}
 await c.query("INSERT INTO audit_events(store_id,actor_id,action,entity_type,entity_id) VALUES($1,$2,'customer_created','customer',$3)",[store,member.account_id,id]);
 const item=customerSummary(result.rows[0],store,keys.encryption);await c.query("COMMIT");return reply({customer:item},201);
 }catch{await c.query("ROLLBACK");return reply({error:"Mijoz ma’lumotlarini saqlab bo‘lmadi"},503);}finally{c.release();}
 }catch{return reply({error:"Mijozlar moduli sozlanmagan yoki vaqtincha ishlamayapti"},503);}
}
