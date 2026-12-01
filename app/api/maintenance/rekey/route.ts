import {NextResponse} from "next/server";
import {createHash,timingSafeEqual} from "node:crypto";
import {database,configuredStoreId} from "../../../../lib/server/db";
import {customerKeys,fieldContext,lookupPhone,seal,unseal} from "../../../../lib/server/customer-crypto";
import {privateHeaders} from "../../../../lib/server/http";
export const runtime="nodejs";
export const dynamic="force-dynamic";

// Temporary: re-encrypts every customer-key field from CUSTOMER_DATA_KEY to CUSTOMER_DATA_KEY_NEXT.
// Disabled unless REKEY_TOKEN (32+ characters) and both keys are set. Rows already readable with the
// next key are left alone, so running it twice is safe. Answers with counts only, never plaintext.
// Remove this route and the two env values once the rotation is finished (docs/CUSTOMER-KEY-ROTATION.md).
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:privateHeaders});
const digest=(v:string)=>createHash("sha256").update(v).digest();
type Keys=ReturnType<typeof customerKeys>;
type Field={column:string;label:string};
type Table={name:string;id:string;fields:Field[];lookup?:{column:string;from:string}};
const tables:Table[]=[
 {name:"customers",id:"id",fields:[{column:"name_cipher",label:"name"},{column:"phone_cipher",label:"phone"},{column:"passport_cipher",label:"passport"}],lookup:{column:"phone_lookup",from:"phone_cipher"}},
 {name:"website_checkouts",id:"id",fields:[{column:"name_cipher",label:"name"},{column:"phone_cipher",label:"phone"},{column:"comment_cipher",label:"comment"}],lookup:{column:"phone_lookup",from:"phone_cipher"}},
 {name:"account_sign_in_phones",id:"account_id",fields:[{column:"phone_cipher",label:"sign_in_phone"}],lookup:{column:"phone_lookup",from:"phone_cipher"}},
 {name:"customer_sessions",id:"token_hash",fields:[{column:"name_cipher",label:"session-name"},{column:"phone_cipher",label:"session-phone"}]},
];
function readable(keys:Keys,value:string,context:string){try{return unseal(keys.encryption,value,context);}catch{return null;}}

export async function POST(request:Request){
 const token=process.env.REKEY_TOKEN,current=process.env.CUSTOMER_DATA_KEY,next=process.env.CUSTOMER_DATA_KEY_NEXT;
 const given=request.headers.get("x-rekey-token")??"";
 if(!token||token.length<32||!current||!next||current===next||!timingSafeEqual(digest(given),digest(token)))return reply({error:"Not found"},404);
 let from:Keys,to:Keys;
 try{from=customerKeys(current);to=customerKeys(next);}catch{return reply({error:"Keys are not valid"},500);}
 const store=configuredStoreId();
 const c=await database().connect();
 const counts:Record<string,{rows:number;rekeyed:number;already:number}>={};
 try{
  await c.query("BEGIN");
  await c.query("LOCK TABLE customers,website_checkouts,account_sign_in_phones,customer_sessions IN SHARE ROW EXCLUSIVE MODE");
  for(const t of tables){
   const cols=[t.id,...t.fields.map(f=>f.column)];
   const rows=(await c.query(`SELECT ${cols.join(",")} FROM ${t.name} WHERE store_id=$1 ORDER BY ${t.id}`,[store])).rows;
   const n={rows:rows.length,rekeyed:0,already:0};
   for(const row of rows){
    const id=String(row[t.id]);
    const present=t.fields.filter(f=>row[f.column]!==null);
    if(present.every(f=>readable(to,row[f.column],fieldContext(store,id,f.label))!==null)){n.already++;continue;}
    const sets:string[]=[];const values:unknown[]=[];let phone:string|null=null;
    for(const f of present){
     const ctx=fieldContext(store,id,f.label);
     // Throws when neither key opens the value, which rolls the whole rotation back.
     const plain=readable(to,row[f.column],ctx)??unseal(from.encryption,row[f.column],ctx);
     if(t.lookup&&f.column===t.lookup.from)phone=plain;
     values.push(seal(to.encryption,plain,ctx));sets.push(`${f.column}=$${values.length+2}`);
    }
    if(t.lookup&&phone!==null){values.push(lookupPhone(to.lookup,store,phone));sets.push(`${t.lookup.column}=$${values.length+2}`);}
    await c.query(`UPDATE ${t.name} SET ${sets.join(",")} WHERE store_id=$1 AND ${t.id}=$2`,[store,row[t.id],...values]);
    n.rekeyed++;
   }
   // Every value must open with the next key before anything is committed.
   const check=(await c.query(`SELECT ${cols.join(",")} FROM ${t.name} WHERE store_id=$1`,[store])).rows;
   for(const row of check)for(const f of t.fields)if(row[f.column]!==null&&readable(to,row[f.column],fieldContext(store,String(row[t.id]),f.label))===null)throw new Error("VERIFY_FAILED");
   counts[t.name]=n;
  }
  await c.query("INSERT INTO audit_events(store_id,actor_id,action,entity_type,entity_id) VALUES($1,NULL,'customer_key_rotated','store',$1)",[store]);
  await c.query("COMMIT");
  return reply({ok:true,counts});
 }catch(e){
  await c.query("ROLLBACK").catch(()=>{});
  return reply({error:e instanceof Error&&e.message==="VERIFY_FAILED"?"Verification failed, nothing changed":"Rotation failed, nothing changed"},500);
 }finally{c.release();}
}
