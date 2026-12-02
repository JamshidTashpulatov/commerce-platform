import {NextResponse} from "next/server";
import {database,configuredStoreId} from "../../../../../lib/server/db";
import {requireStoreRole} from "../../../../../lib/server/auth";
import {isUuid,sameOrigin,smallJson,privateHeaders} from "../../../../../lib/server/http";
import {syncAllProfit,FUND_BPS} from "../../../../../lib/server/profit-posting";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:privateHeaders});

// Who gets what share of profit: each investor's tariff (their own share of their part) and the
// founders who share the company part. Owner and administrator only.
export async function GET(){
 try{
 const store=configuredStoreId();if(!await requireStoreRole(store,["owner","admin"]))return reply({error:"Ruxsat yo‘q"},403);
 const rows=await database().query(`
  SELECT m.account_id,COALESCE(p.display_name,'Investor '||left(m.account_id::text,8)) AS name,
   (SELECT t.investor_bps FROM investor_tariffs t WHERE t.store_id=m.store_id AND t.investor_account_id=m.account_id ORDER BY t.created_at DESC,t.id DESC LIMIT 1) AS investor_bps,
   (SELECT t.created_at FROM investor_tariffs t WHERE t.store_id=m.store_id AND t.investor_account_id=m.account_id ORDER BY t.created_at DESC,t.id DESC LIMIT 1) AS tariff_since,
   f.position AS founder_position
  FROM memberships m LEFT JOIN investor_profiles p ON p.store_id=m.store_id AND p.account_id=m.account_id
  LEFT JOIN founders f ON f.store_id=m.store_id AND f.account_id=m.account_id
  WHERE m.store_id=$1 AND m.role='investor' ORDER BY f.position NULLS LAST,name,m.account_id LIMIT 500`,[store]);
 return reply({funds:FUND_BPS,investors:rows.rows.map(r=>({account_id:r.account_id,name:r.name,founder:r.founder_position!==null,
  // A founder keeps the whole of their own part, whatever is stored.
  investor_bps:r.founder_position!==null?10000:r.investor_bps,tariff_since:r.tariff_since}))});
 }catch{return reply({error:"Sozlamalarni yuklab bo‘lmadi"},503);}
}
export async function PUT(request:Request){
 if(!sameOrigin(request))return reply({error:"Ruxsat yo‘q"},403);
 const b=await smallJson(request);
 const bps=b?.investorBps;
 if(!b||!isUuid(b.accountId)||(bps!==undefined&&!(typeof bps==="number"&&Number.isInteger(bps)&&bps>=0&&bps<=10000))||(b.founder!==undefined&&typeof b.founder!=="boolean")||(bps===undefined&&b.founder===undefined))return reply({error:"Tarifni tekshiring: 0 dan 100 gacha"},400);
 try{
 const store=configuredStoreId();const member=await requireStoreRole(store,["owner","admin"]);if(!member)return reply({error:"Ruxsat yo‘q"},403);
 const c=await database().connect();
 try{
 await c.query("BEGIN");
 // One settings change at a time, so founder positions and the recomputation never interleave.
 await c.query("SELECT pg_advisory_xact_lock(hashtext('profit-settings:'||$1::text))",[store]);
 const investor=await c.query("SELECT 1 FROM memberships WHERE store_id=$1 AND account_id=$2 AND role='investor'",[store,b.accountId]);
 if(!investor.rowCount){await c.query("ROLLBACK");return reply({error:"Investor topilmadi"},404);}
 if(b.founder===true)await c.query("INSERT INTO founders(store_id,account_id,position,added_by) SELECT $1,$2,COALESCE(MAX(position),0)+1,$3 FROM founders WHERE store_id=$1 ON CONFLICT(store_id,account_id) DO NOTHING",[store,b.accountId,member.account_id]);
 if(b.founder===false)await c.query("DELETE FROM founders WHERE store_id=$1 AND account_id=$2",[store,b.accountId]);
 if(bps!==undefined){
  const current=await c.query("SELECT investor_bps FROM investor_tariffs WHERE store_id=$1 AND investor_account_id=$2 ORDER BY created_at DESC,id DESC LIMIT 1",[store,b.accountId]);
  if(current.rows[0]?.investor_bps!==bps)await c.query("INSERT INTO investor_tariffs(store_id,investor_account_id,investor_bps,set_by) VALUES($1,$2,$3,$4)",[store,b.accountId,bps,member.account_id]);
 }
 await c.query("INSERT INTO audit_events(store_id,actor_id,action,entity_type,entity_id) VALUES($1,$2,'profit_settings_changed','investor',$3)",[store,member.account_id,b.accountId]);
 // Sales that were waiting for this tariff or for founders are distributed now. Sales whose terms
 // are already frozen keep them.
 const synced=await syncAllProfit(c,store);
 await c.query("COMMIT");return reply({ok:true,...synced});
 }catch{await c.query("ROLLBACK");return reply({error:"Sozlama saqlanmadi"},503);}finally{c.release();}
 }catch{return reply({error:"Xizmat vaqtincha ishlamayapti"},503);}
}
