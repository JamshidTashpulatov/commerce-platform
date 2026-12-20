import {NextResponse} from "next/server";
import {database,configuredStoreId} from "../../../../lib/server/db";
import {requireStoreRole} from "../../../../lib/server/auth";
import {privateHeaders} from "../../../../lib/server/http";
import {installmentPolicy} from "../../../../lib/server/installment-policy";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:privateHeaders});
// What the new-order form needs before an order exists: the instalment rates, whether buyers and schedules
// are switched on, and, for the administrator, the investors with the capital each has free.
export async function GET(){
 try{
  const store=configuredStoreId();
  const member=await requireStoreRole(store,["owner","admin","seller"]);
  if(!member)return reply({error:"Ruxsat yo‘q"},403);
  const funding=member.role!=="seller"&&process.env.INVESTOR_FUNDING_ENABLED==="true";
  const investors=funding?(await database().query(`
  SELECT m.account_id,COALESCE(p.display_name,'Investor '||left(m.account_id::text,8)) AS name,
  (COALESCE((SELECT SUM(CASE event_type WHEN 'contribution' THEN amount_uzs WHEN 'withdrawal' THEN -amount_uzs ELSE 0 END) FROM investor_capital_events e WHERE e.store_id=m.store_id AND e.investor_account_id=m.account_id),0)
  -COALESCE((SELECT SUM(a.outstanding_uzs) FROM investor_funding_balances a WHERE a.store_id=m.store_id AND a.investor_account_id=m.account_id),0))::text AS available_for_order_uzs
  FROM memberships m LEFT JOIN investor_profiles p ON p.store_id=m.store_id AND p.account_id=m.account_id WHERE m.store_id=$1 AND m.role='investor' ORDER BY name LIMIT 200`,[store])).rows:null;
  return reply({pricing_policy:installmentPolicy(),customers_enabled:process.env.CUSTOMER_RECORDS_ENABLED==="true",schedule_enabled:process.env.INSTALLMENT_SCHEDULE_ENABLED==="true",investors});
 }catch{return reply({error:"Xizmat vaqtincha ishlamayapti"},503);}
}
