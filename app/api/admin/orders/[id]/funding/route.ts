import {NextResponse} from "next/server";
import {database,configuredStoreId} from "../../../../../../lib/server/db";
import {requireStoreRole} from "../../../../../../lib/server/auth";
import {isUuid,sameOrigin,smallJson,privateHeaders} from "../../../../../../lib/server/http";
import {syncOrderProfit} from "../../../../../../lib/server/profit-posting";
import {autoPostInitialReturns} from "../../../../../../lib/server/initial-returns";
import {catchUpDebtReceipts} from "../../../../../../lib/server/debt";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:privateHeaders});
type Ctx={params:Promise<{id:string}>};
type Allocation={accountId:string;amount:string};
export async function GET(_request:Request,{params}:Ctx){
 try{
 const {id}=await params;if(!isUuid(id))return reply({error:"Buyurtma topilmadi"},404);
 const store=configuredStoreId();const viewer=await requireStoreRole(store,["owner","admin","seller"]);if(!viewer)return reply({error:"Ruxsat yo‘q"},403);
 const c=await database().connect();
 try{
 await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
 const o=await c.query(`SELECT o.request_status,o.source,o.funding_mode,o.on_debt,o.debt_settled_at,t.payment_type,t.cost_uzs::text AS principal,
  EXISTS(SELECT 1 FROM installment_contracts k JOIN installment_schedule s ON s.store_id=k.store_id AND s.contract_id=k.id JOIN installment_receipts r ON r.store_id=s.store_id AND r.schedule_id=s.id WHERE k.store_id=o.store_id AND k.order_id=o.id) AS has_monthly
  FROM orders o LEFT JOIN order_payment_terms t ON t.store_id=o.store_id AND t.order_id=o.id WHERE o.store_id=$1 AND o.id=$2`,[store,id]);
 if(!o.rowCount){await c.query("ROLLBACK");return reply({error:"Buyurtma topilmadi"},404);}
 const allocations=await c.query("SELECT investor_account_id AS account_id,amount_uzs::text FROM order_funding_allocations WHERE store_id=$1 AND order_id=$2 ORDER BY investor_account_id",[store,id]);
 const investors=await c.query(`
 SELECT m.account_id,COALESCE(p.display_name,'Investor '||left(m.account_id::text,8)) AS name,
 (COALESCE((SELECT SUM(CASE event_type WHEN 'contribution' THEN amount_uzs WHEN 'withdrawal' THEN -amount_uzs ELSE 0 END) FROM investor_capital_events e WHERE e.store_id=m.store_id AND e.investor_account_id=m.account_id),0)
 -COALESCE((SELECT SUM(a.outstanding_uzs) FROM investor_funding_balances a WHERE a.store_id=m.store_id AND a.investor_account_id=m.account_id AND a.order_id<>$2),0))::text AS available_for_order_uzs
 FROM memberships m LEFT JOIN investor_profiles p ON p.store_id=m.store_id AND p.account_id=m.account_id WHERE m.store_id=$1 AND m.role='investor' ORDER BY name LIMIT 200`,[store,id]);
 await c.query("COMMIT");const r=o.rows[0];
 // A website order is paid for from the investors' pool or privately; the choice is open until money is tied to it.
 const mode={website:r.source==="website",value:r.funding_mode as "investors"|"private"|null,
  changeable:r.source==="website"&&r.request_status!=="cancelled"&&!allocations.rowCount&&!r.has_monthly};
 // "Qarzga": an instalment order sold with no investors yet, settled later from the Qarzlar page.
 const debt={value:r.on_debt&&!r.debt_settled_at,settled:!!r.debt_settled_at,
  available:r.payment_type==="installment"&&r.funding_mode!=="private"&&r.request_status!=="cancelled"&&!allocations.rowCount};
 return reply({principal:r.principal,mode,debt,allocations:allocations.rows,investors:investors.rows,enabled:process.env.INVESTOR_FUNDING_ENABLED==="true",can_assign:viewer.role!=="seller"});
 }catch{await c.query("ROLLBACK");return reply({error:"Moliyalashtirishni yuklab bo‘lmadi"},503);}finally{c.release();}
 }catch{return reply({error:"Xizmat vaqtincha ishlamayapti"},503);}
}
export async function PUT(request:Request,{params}:Ctx){
 if(!sameOrigin(request))return reply({error:"Ruxsat yo‘q"},403);
 const {id}=await params;const b=await smallJson(request);
 if(!isUuid(id)||!b||!Array.isArray(b.allocations)||b.allocations.length>20)return reply({error:"Investorlarni tekshiring"},400);
 const allocations:Allocation[]=[];
 for(const a of b.allocations){
 if(!a||typeof a!=="object"||!isUuid(a.accountId)||typeof a.amount!=="string"||!/^[1-9][0-9]{0,8}$/.test(a.amount))return reply({error:"Investor va summani tekshiring"},400);
 allocations.push({accountId:a.accountId.toLowerCase(),amount:a.amount});
 }
 if(new Set(allocations.map(a=>a.accountId)).size!==allocations.length)return reply({error:"Investor takrorlangan"},400);
 try{
 // Confirmed 2026-11-25: only the administrator (or owner) assigns investors. Sellers may read, not save.
 const store=configuredStoreId();const member=await requireStoreRole(store,["owner","admin"]);if(!member)return reply({error:"Ruxsat yo‘q"},403);
 if(process.env.INVESTOR_FUNDING_ENABLED!=="true")return reply({error:"Moliyalashtirish hali yoqilmagan"},503);
 const c=await database().connect();
 try{
 await c.query("BEGIN");
 const fail=async(error:string,status=409)=>{await c.query("ROLLBACK");return reply({error},status);};
 // All funding writes acquire the order lock first, then investor membership locks in stable order.
 const o=await c.query("SELECT request_status,sale_status,funding_mode,on_debt,debt_settled_at FROM orders WHERE store_id=$1 AND id=$2 FOR UPDATE",[store,id]);
 if(!o.rowCount)return await fail("Buyurtma topilmadi",404);
 if(o.rows[0].funding_mode==="private")return await fail("Buyurtma xususiy hisobda. Investorlar biriktirilmaydi.");
 if(o.rows[0].request_status==="cancelled")return await fail("Sotilgan yoki bekor qilingan buyurtmaning moliyalashtirishini o‘zgartirib bo‘lmaydi");
 if(o.rows[0].sale_status==="sold"){
  // Every sale has to end up distributed, so a sold order that has no investors yet may get them once.
  const had=await c.query("SELECT 1 FROM order_funding_allocations WHERE store_id=$1 AND order_id=$2 LIMIT 1",[store,id]);
  if(had.rowCount||!allocations.length)return await fail("Sotilgan yoki bekor qilingan buyurtmaning moliyalashtirishini o‘zgartirib bo‘lmaydi");
 }
 // Cash and instalment orders are both funded, against the recorded cost of the product.
 const t=await c.query("SELECT cost_uzs FROM order_payment_terms WHERE store_id=$1 AND order_id=$2",[store,id]);
 if(!t.rows[0]?.cost_uzs)return await fail("Avval to‘lov shartlarida tan narxini saqlang");
 const principal=BigInt(t.rows[0].cost_uzs);
 const sum=allocations.reduce((n,a)=>n+BigInt(a.amount),BigInt(0));
 if(sum>principal)return await fail("Ajratilgan kapital mahsulotning to‘liq tan narxidan oshmoqda",400);
 // Funding covers the full cost or nothing: an empty list clears it, anything else must add up exactly.
 if(allocations.length&&sum!==principal)return await fail("Ajratilgan summalar yig‘indisi tan narxiga teng bo‘lishi kerak",400);
 const previous=await c.query("SELECT investor_account_id FROM order_funding_allocations WHERE store_id=$1 AND order_id=$2",[store,id]);
 const ids=[...new Set([...allocations.map(a=>a.accountId),...previous.rows.map(r=>String(r.investor_account_id))])].sort();
 for(const accountId of ids){
 const lock=await c.query("SELECT role FROM memberships WHERE store_id=$1 AND account_id=$2 FOR UPDATE",[store,accountId]);
 const entry=allocations.find(a=>a.accountId===accountId);
 if(!entry)continue;
 if(lock.rows[0]?.role!=="investor")return await fail("Investor topilmadi",404);
 const available=await c.query(`
 SELECT (COALESCE((SELECT SUM(CASE event_type WHEN 'contribution' THEN amount_uzs WHEN 'withdrawal' THEN -amount_uzs ELSE 0 END) FROM investor_capital_events WHERE store_id=$1 AND investor_account_id=$2),0)
 -COALESCE((SELECT SUM(outstanding_uzs) FROM investor_funding_balances WHERE store_id=$1 AND investor_account_id=$2 AND order_id<>$3),0))::text AS value`,[store,accountId,id]);
 if(BigInt(entry.amount)>BigInt(available.rows[0].value))return await fail("Investor kapitali yetarli emas");
 }
 await c.query("DELETE FROM order_funding_allocations WHERE store_id=$1 AND order_id=$2",[store,id]);
 for(const a of allocations)await c.query("INSERT INTO order_funding_allocations(store_id,order_id,investor_account_id,amount_uzs) VALUES($1,$2,$3,$4)",[store,id,a.accountId,a.amount]);
 await c.query("INSERT INTO audit_events(store_id,actor_id,action,entity_type,entity_id) VALUES($1,$2,'funding_allocations_saved','order',$3)",[store,member.account_id,id]);
 // Investors assigned to an open debt settle it; its waiting payments go to them below.
 const settles=o.rows[0].on_debt&&!o.rows[0].debt_settled_at&&allocations.length>0;
 if(settles){
  await c.query("UPDATE orders SET debt_settled_at=now(),revision=revision+1 WHERE store_id=$1 AND id=$2",[store,id]);
  await c.query("INSERT INTO audit_events(store_id,actor_id,action,entity_type,entity_id) VALUES($1,$2,'debt_settled','order',$3)",[store,member.account_id,id]);
 }
 await syncOrderProfit(c,store,id);
 await c.query("COMMIT");
 await autoPostInitialReturns(store,id,member.account_id);
 const warning=settles?await catchUpDebtReceipts(store,id):null;
 return reply({ok:true,settled:settles,warning});
 }catch{await c.query("ROLLBACK");return reply({error:"Saqlash imkoni bo‘lmadi"},503);}finally{c.release();}
 }catch{return reply({error:"Xizmat vaqtincha ishlamayapti"},503);}
}

/**
 * Chooses how a website order is paid for: "private" (its money goes to the private cash book, no
 * investors) or "investors". Owner and admin only. Open while the order is not cancelled, has no
 * investors and no monthly payment, so no distributed money ever changes side.
 */
export async function PATCH(request:Request,{params}:Ctx){
 if(!sameOrigin(request))return reply({error:"Ruxsat yo‘q"},403);
 const {id}=await params;const b=await smallJson(request);
 if(!isUuid(id)||!b)return reply({error:"Hisobni tanlang"},400);
 if(typeof b.debt==="boolean")return setDebt(id,b.debt);
 if(b.debt==="finish")return finishDebt(id);
 if(b.mode!=="private"&&b.mode!=="investors")return reply({error:"Hisobni tanlang"},400);
 try{
 const store=configuredStoreId();const member=await requireStoreRole(store,["owner","admin"]);if(!member)return reply({error:"Ruxsat yo‘q"},403);
 const c=await database().connect();
 try{
 await c.query("BEGIN");
 const fail=async(error:string,status=409)=>{await c.query("ROLLBACK");return reply({error},status);};
 const o=await c.query("SELECT source,request_status,funding_mode,on_debt FROM orders WHERE store_id=$1 AND id=$2 FOR UPDATE",[store,id]);
 if(!o.rowCount)return await fail("Buyurtma topilmadi",404);
 const r=o.rows[0];
 if(b.mode==="private"&&r.on_debt)return await fail("Buyurtma qarzga belgilangan. Avval «Qarzga» belgisini olib tashlang.");
 if(r.source!=="website")return await fail("Hisobni faqat saytdan kelgan buyurtmada tanlash mumkin");
 if(r.request_status==="cancelled")return await fail("Buyurtma bekor qilingan");
 if(r.funding_mode===b.mode){await c.query("ROLLBACK");return reply({ok:true,mode:b.mode});}
 const funded=await c.query("SELECT 1 FROM order_funding_allocations WHERE store_id=$1 AND order_id=$2 LIMIT 1",[store,id]);
 if(funded.rowCount)return await fail("Avval investor taqsimotini olib tashlang");
 const monthly=await c.query(`SELECT 1 FROM installment_contracts k JOIN installment_schedule s ON s.store_id=k.store_id AND s.contract_id=k.id
  JOIN installment_receipts x ON x.store_id=s.store_id AND x.schedule_id=s.id WHERE k.store_id=$1 AND k.order_id=$2 LIMIT 1`,[store,id]);
 if(monthly.rowCount)return await fail("Oylik to‘lov qayd etilgan. Hisobni o‘zgartirib bo‘lmaydi.");
 await c.query("UPDATE orders SET funding_mode=$3,revision=revision+1 WHERE store_id=$1 AND id=$2",[store,id,b.mode]);
 await c.query("INSERT INTO audit_events(store_id,actor_id,action,entity_type,entity_id) VALUES($1,$2,$3,'order',$4)",[store,member.account_id,"funding_mode:"+b.mode,id]);
 // Switching to investors may make received cash distributable once they are assigned; nothing to post yet.
 await c.query("COMMIT");
 return reply({ok:true,mode:b.mode});
 }catch{await c.query("ROLLBACK");return reply({error:"Saqlash imkoni bo‘lmadi"},503);}finally{c.release();}
 }catch{return reply({error:"Xizmat vaqtincha ishlamayapti"},503);}
}

/**
 * "Qarzga": an instalment order is sold before any investor can pay for it. Its payments wait, and
 * the administrator assigns investors later from the Qarzlar page. Marking and unmarking are open
 * while the order has no investors; a settled debt stays settled.
 */
async function setDebt(id:string,debt:boolean){
 try{
 const store=configuredStoreId();const member=await requireStoreRole(store,["owner","admin"]);if(!member)return reply({error:"Ruxsat yo‘q"},403);
 if(process.env.INVESTOR_FUNDING_ENABLED!=="true")return reply({error:"Moliyalashtirish hali yoqilmagan"},503);
 const c=await database().connect();
 try{
 await c.query("BEGIN");
 const fail=async(error:string,status=409)=>{await c.query("ROLLBACK");return reply({error},status);};
 const o=await c.query(`SELECT o.source,o.request_status,o.funding_mode,o.on_debt,o.debt_settled_at,t.payment_type FROM orders o
  LEFT JOIN order_payment_terms t ON t.store_id=o.store_id AND t.order_id=o.id WHERE o.store_id=$1 AND o.id=$2 FOR UPDATE OF o`,[store,id]);
 if(!o.rowCount)return await fail("Buyurtma topilmadi",404);
 const r=o.rows[0];
 if(r.on_debt===debt&&!r.debt_settled_at){await c.query("ROLLBACK");return reply({ok:true,debt});}
 if(r.debt_settled_at)return await fail("Qarz investorlarga taqsimlangan");
 if(r.request_status==="cancelled")return await fail("Buyurtma bekor qilingan");
 if(r.funding_mode==="private")return await fail("Buyurtma xususiy hisobda");
 if(debt&&r.payment_type!=="installment")return await fail("Qarzga faqat nasiya buyurtmani belgilash mumkin");
 const funded=await c.query("SELECT 1 FROM order_funding_allocations WHERE store_id=$1 AND order_id=$2 LIMIT 1",[store,id]);
 if(funded.rowCount)return await fail("Buyurtmaga investorlar biriktirilgan");
 if(!debt){
  // Payments taken while it was a debt would otherwise wait with no investors to post them to.
  const paid=await c.query(`SELECT 1 FROM installment_contracts k JOIN installment_schedule s ON s.store_id=k.store_id AND s.contract_id=k.id
   JOIN installment_receipts x ON x.store_id=s.store_id AND x.schedule_id=s.id WHERE k.store_id=$1 AND k.order_id=$2 LIMIT 1`,[store,id]);
  if(paid.rowCount)return await fail("Oylik to‘lov qabul qilingan. Qarzni investorlarga taqsimlang.");
 }
 // A website order on debt is an investors' order, so marking it also settles the account choice.
 await c.query(`UPDATE orders SET on_debt=$3,debt_marked_at=CASE WHEN $3 THEN now() END,revision=revision+1,
  funding_mode=CASE WHEN $3 AND source='website' AND funding_mode IS NULL THEN 'investors' ELSE funding_mode END WHERE store_id=$1 AND id=$2`,[store,id,debt]);
 await c.query("INSERT INTO audit_events(store_id,actor_id,action,entity_type,entity_id) VALUES($1,$2,$3,'order',$4)",[store,member.account_id,debt?"debt_marked":"debt_unmarked",id]);
 await c.query("COMMIT");
 return reply({ok:true,debt});
 }catch{await c.query("ROLLBACK");return reply({error:"Saqlash imkoni bo‘lmadi"},503);}finally{c.release();}
 }catch{return reply({error:"Xizmat vaqtincha ishlamayapti"},503);}
}

/** Posts a settled debt's waiting payments again, when the settlement could not post them all. */
async function finishDebt(id:string){
 try{
 const store=configuredStoreId();const member=await requireStoreRole(store,["owner","admin"]);if(!member)return reply({error:"Ruxsat yo‘q"},403);
 await autoPostInitialReturns(store,id,member.account_id);
 const warning=await catchUpDebtReceipts(store,id);
 return warning?reply({error:warning},409):reply({ok:true});
 }catch{return reply({error:"Xizmat vaqtincha ishlamayapti"},503);}
}
