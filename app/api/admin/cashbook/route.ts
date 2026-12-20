import {NextResponse} from "next/server";
import {configuredStoreId} from "../../../../lib/server/db";
import {cashbook} from "../../../../lib/server/finance-reports";
import {requireStoreRole} from "../../../../lib/server/auth";
import {privateHeaders} from "../../../../lib/server/http";
import {validDate} from "../../../../lib/installment-schedule";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:privateHeaders});
export async function GET(request:Request){
 const q=new URL(request.url).searchParams;const from=q.get("from"),to=q.get("to");const ledger=q.get("ledger")??"investors";
 if(ledger!=="investors"&&ledger!=="private")return reply({error:"Kassani tekshiring"},400);
 if(!validDate(from)||!validDate(to)||from>to||from<"2000-01-01"||to>"2099-12-31"||(Date.parse(to)-Date.parse(from))/86400000>3660)return reply({error:"Hisobot davrini tekshiring"},400);
 try{
 const store=configuredStoreId();if(!await requireStoreRole(store,["owner","admin"]))return reply({error:"Ruxsat yo‘q"},403);
 try{return reply(await cashbook(store,from,to,ledger));}catch{return reply({error:"Kassa hisobotini yuklab bo‘lmadi"},503);}
 }catch{return reply({error:"Xizmat vaqtincha ishlamayapti"},503);}
}
