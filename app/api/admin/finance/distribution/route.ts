import {NextResponse} from "next/server";
import {database,configuredStoreId} from "../../../../../lib/server/db";
import {requireStoreRole} from "../../../../../lib/server/auth";
import {sameOrigin,privateHeaders} from "../../../../../lib/server/http";
import {syncAllProfit} from "../../../../../lib/server/profit-posting";
import {profitDistribution} from "../../../../../lib/server/finance-reports";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:privateHeaders});

// Running totals and history of distributed profit, in cents. Owner and administrator only.
export async function GET(){
 try{
 const store=configuredStoreId();if(!await requireStoreRole(store,["owner","admin"]))return reply({error:"Ruxsat yo‘q"},403);
 try{return reply(await profitDistribution(store));}catch{return reply({error:"Foyda taqsimotini yuklab bo‘lmadi"},503);}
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
