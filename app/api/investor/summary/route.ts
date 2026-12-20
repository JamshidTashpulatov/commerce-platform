import { NextResponse } from "next/server";
import { database,configuredStoreId } from "../../../../lib/server/db";
import { requireStoreRole } from "../../../../lib/server/auth";
import { fullSignInPhone } from "../../../../lib/server/sign-in-phone";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store"};
export async function GET(){
  try{
    const storeId=configuredStoreId();
    const member=await requireStoreRole(storeId,["investor"]);
    if(!member)return NextResponse.json({error:"Ruxsat yo‘q"},{status:403,headers});
    const c=await database().connect();
    try{
    await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const {rows}=await c.query(`
       SELECT
       COALESCE(SUM(amount_uzs) FILTER(WHERE event_type='contribution'),0)::text AS contributions_uzs,
       COALESCE(SUM(amount_uzs) FILTER(WHERE event_type='withdrawal'),0)::text AS withdrawals_uzs,
       COALESCE(SUM(amount_uzs) FILTER(WHERE event_type='distribution'),0)::text AS recorded_distributions_uzs
       FROM investor_capital_events WHERE store_id=$1 AND investor_account_id=$2
    `,[storeId,member.account_id]);
    const allocations=await c.query("SELECT a.order_id,o.number,a.amount_uzs::text,a.returned_uzs::text,a.outstanding_uzs::text,o.sale_status,o.request_status,o.source,t.payment_type,k.status AS contract_status,(k.id IS NOT NULL) AS has_contract,(SELECT COALESCE(SUM(l.amount_cents),0)::text FROM active_profit_ledger l WHERE l.store_id=a.store_id AND l.order_id=a.order_id AND l.beneficiary='investor' AND l.account_id=a.investor_account_id) AS profit_cents,o.created_at FROM investor_funding_balances a JOIN orders o ON o.store_id=a.store_id AND o.id=a.order_id LEFT JOIN order_payment_terms t ON t.store_id=o.store_id AND t.order_id=o.id LEFT JOIN installment_contracts k ON k.store_id=o.store_id AND k.order_id=o.id WHERE a.store_id=$1 AND a.investor_account_id=$2 ORDER BY o.created_at DESC",[storeId,member.account_id]);
    const allocated=allocations.rows.reduce<bigint>((s,r)=>s+BigInt(r.amount_uzs),BigInt(0));
    const returned=allocations.rows.reduce<bigint>((s,r)=>s+BigInt(r.returned_uzs),BigInt(0));
    const outstanding=allocated-returned;
    // Profit is what the distribution credited to this person, in cents: their own share as an
    // investor, and their part of the company share if they are a founder.
    const earnings=await c.query("SELECT COALESCE(SUM(amount_cents) FILTER(WHERE beneficiary='investor'),0)::text AS own,COALESCE(SUM(amount_cents) FILTER(WHERE beneficiary='founder'),0)::text AS company FROM active_profit_ledger WHERE store_id=$1 AND account_id=$2",[storeId,member.account_id]);
    // Who is signed in: the investor's own name and sign-in phone.
    const me=await c.query("SELECT p.display_name,s.phone_cipher FROM investor_profiles p LEFT JOIN account_sign_in_phones s ON s.store_id=p.store_id AND s.account_id=p.account_id WHERE p.store_id=$1 AND p.account_id=$2",[storeId,member.account_id]);
    await c.query("COMMIT");
    const profile={name:me.rows[0]?.display_name??null,phone:me.rows[0]?.phone_cipher?fullSignInPhone(storeId,member.account_id,me.rows[0].phone_cipher):null};
    return NextResponse.json({currency:"USD",profile,received_profit_cents:earnings.rows[0].own,company_share_cents:earnings.rows[0].company,...rows[0],allocated_uzs:allocated.toString(),returned_uzs:returned.toString(),outstanding_uzs:outstanding.toString(),available_uzs:(BigInt(rows[0].contributions_uzs)-BigInt(rows[0].withdrawals_uzs)-outstanding).toString(),allocations:allocations.rows},{headers});
    }catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}
  }catch{return NextResponse.json({error:"Xizmat vaqtincha ishlamayapti"},{status:503,headers});}
}
