import {NextResponse} from "next/server";
import {configuredStoreId} from "../../../../lib/server/db";
import {requireStoreRole} from "../../../../lib/server/auth";
import {privateHeaders} from "../../../../lib/server/http";
import {installmentPolicy} from "../../../../lib/server/installment-policy";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:privateHeaders});
// What the new-order form needs before an order exists: the instalment rates and whether buyers can be recorded.
export async function GET(){
 try{
  const store=configuredStoreId();
  if(!await requireStoreRole(store,["owner","admin","seller"]))return reply({error:"Ruxsat yo‘q"},403);
  return reply({pricing_policy:installmentPolicy(),customers_enabled:process.env.CUSTOMER_RECORDS_ENABLED==="true"});
 }catch{return reply({error:"Xizmat vaqtincha ishlamayapti"},503);}
}
