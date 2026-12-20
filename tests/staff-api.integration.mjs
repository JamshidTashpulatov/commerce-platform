import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes,randomUUID,createHash,createHmac} from "node:crypto";
import pg from "pg";
import {pruneExpiredAuth} from "../scripts/prune-expired-auth.mjs";
const origin="http://127.0.0.1:3100";
const storeId="00000000-0000-4000-8000-000000000001";
test("staff requests, role checks, stock movement and delivery lifecycle",async()=>{
 assert.equal(process.env.COMMERCE_TEST_MODE,"1");
 const url=new URL(process.env.DATABASE_URL);
 assert.equal(url.hostname,"127.0.0.1");assert.equal(url.pathname,"/commerce_test");
 const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});
 try{
  await pool.query("INSERT INTO stores(id,name) VALUES($1,'Isolated test store')",[storeId]);
  async function session(role){
   const account=randomUUID();const token=randomBytes(32).toString("base64url");
   await pool.query("INSERT INTO accounts(id) VALUES($1)",[account]);
   await pool.query("INSERT INTO memberships(store_id,account_id,role) VALUES($1,$2,$3)",[storeId,account,role]);
   await pool.query("INSERT INTO sessions(token_hash,account_id,password_store_id,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",[createHash("sha256").update(token).digest("hex"),account,role==="admin"||role==="owner"?storeId:null]);
   return "__Host-store_session="+token;
  }
  const seller=await session("seller");const investor=await session("investor");const admin=await session("admin");
  const product=randomUUID();const variant=randomUUID();
  await pool.query("INSERT INTO products(id,store_id,name,category,published) VALUES($1,$2,'Test phone','Test',true)",[product,storeId]);
  await pool.query("INSERT INTO variants(id,store_id,product_id,sku,color,storage_label,price_uzs,quantity) VALUES($1,$2,$3,'CI-001','Oq','512 GB',1000,3)",[variant,storeId,product]);
  async function call(path,method="GET",body,auth,requestOrigin=origin){
   const res=await fetch(origin+path,{method,headers:{...(auth?{Cookie:auth}:{}),...(body===undefined?{}:{"Content-Type":"application/json",Origin:requestOrigin})},...(body===undefined?{}:{body:JSON.stringify(body)})});
   return {status:res.status,data:await res.json()};
  }
  const adminId=(await pool.query("SELECT account_id FROM memberships WHERE store_id=$1 AND role='admin'",[storeId])).rows[0].account_id;
  const email="admin@example.test";
  await pool.query("INSERT INTO admin_credentials(store_id,account_id,email) VALUES($1,$2,$3)",[storeId,adminId,email]);
  const password=randomBytes(24).toString("hex");
  const payload={email,password,action:"activate",code:process.env.ADMIN_SETUP_CODE};
  assert.equal((await call("/api/auth/admin","POST",{...payload,code:"incorrect"})).status,401);
  assert.equal((await call("/api/auth/admin","POST",{...payload,email:"other@example.test"})).status,401);
  assert.equal((await call("/api/auth/admin","POST",payload)).status,200);
  assert.equal((await call("/api/auth/admin","POST",payload)).status,401);
  const signedIn=await fetch(origin+"/api/auth/admin",{method:"POST",headers:{Origin:origin,"Content-Type":"application/json"},
    body:JSON.stringify({email:email.toUpperCase(),password,action:"login"})});
  assert.equal(signedIn.status,200);
  assert.equal((await call("/api/admin/orders","GET",undefined,signedIn.headers.get("set-cookie").split(";")[0])).status,200);
  const oldAdminToken=randomBytes(32).toString("base64url");
  await pool.query("INSERT INTO sessions(token_hash,account_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",
    [createHash("sha256").update(oldAdminToken).digest("hex"),adminId]);
  assert.equal((await call("/api/admin/orders","GET",undefined,"__Host-store_session="+oldAdminToken)).status,403);
  for(let attempt=0;attempt<10;attempt++){
    assert.equal((await call("/api/auth/admin","POST",{email,password:"incorrect",action:"login"})).status,401);
  }
  assert.equal((await call("/api/auth/admin","POST",{email,password,action:"login"})).status,429);
  // Verify the complete login and logout path using a synthetic Telegram identity.
  const telegramId = "1000001";
  await pool.query("UPDATE accounts SET telegram_user_id=$1 WHERE id=(SELECT account_id FROM sessions WHERE token_hash=$2)", [
    telegramId, createHash("sha256").update(investor.split("=")[1]).digest("hex")
  ]);
  const fields = new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify({id:Number(telegramId)})});
  const signingKey = createHmac("sha256","WebAppData").update(process.env.TELEGRAM_BOT_TOKEN).digest();
  fields.set("hash", createHmac("sha256",signingKey).update([...fields].map(([k,v])=>k+"="+v).join("\n")).digest("hex"));
  const loginBody = {initData:fields.toString()};
  const login = await fetch(origin+"/api/auth/telegram-mini-app", {
    method:"POST",headers:{Origin:origin,"Content-Type":"application/json"},body:JSON.stringify(loginBody)
  });
  assert.equal(login.status,200);
  assert.equal((await login.json()).role,"investor");
  const issuedCookie = login.headers.get("set-cookie");
  assert.match(issuedCookie,/HttpOnly/i);
  assert.match(issuedCookie,/Secure/i);
  const issued = issuedCookie.split(";")[0];
  assert.equal((await call("/api/auth/telegram-mini-app","POST",loginBody)).status,409);
  assert.equal((await call("/api/auth/logout","POST",{},issued,"https://invalid.example")).status,403);
  assert.equal((await call("/api/investor/summary","GET",undefined,issued)).status,200);
  assert.equal((await call("/api/auth/logout","POST",{},issued)).status,200);
  assert.equal((await call("/api/investor/summary","GET",undefined,issued)).status,403);
  assert.equal((await call("/api/auth/logout","POST",{},issued)).status,200);
  assert.equal((await call("/api/investor/summary","GET",undefined,investor)).status,200);
  const maintenance = await pool.connect();
  try {
    await maintenance.query("INSERT INTO sessions(token_hash,account_id,expires_at) SELECT $1,id,now()-interval '1 day' FROM accounts WHERE telegram_user_id=$2",["a".repeat(64),telegramId]);
    await maintenance.query("INSERT INTO telegram_auth_assertions(assertion_hash,expires_at) VALUES($1,now()-interval '1 day')",["b".repeat(64)]);
    assert.deepEqual(await pruneExpiredAuth(maintenance),{sessions:1,assertions:1});
    assert.deepEqual(await pruneExpiredAuth(maintenance),{sessions:0,assertions:0});
    assert.equal((await call("/api/auth/telegram-mini-app","POST",loginBody)).status,409);
  } finally {maintenance.release();}
  const stock=async()=>Number((await pool.query("SELECT quantity FROM variants WHERE id=$1",[variant])).rows[0].quantity);
  assert.equal((await call("/api/admin/orders")).status,403);
  assert.equal((await call("/api/admin/orders","GET",undefined,investor)).status,403);
  assert.equal((await call("/api/admin/variants","GET",undefined,seller)).data.items[0].id,variant);
  const body={variantId:variant,quantity:2,requestKey:randomUUID()};
  assert.equal((await call("/api/admin/orders","POST",body,seller,"https://invalid.example")).status,403);
  const attempts = await Promise.all([1,2].map(()=>call("/api/admin/orders","POST",body,seller)));
  assert.deepEqual(attempts.map(r=>r.status).sort(),[200,201]);
  assert.equal(attempts[0].data.id,attempts[1].data.id);
  assert.equal((await call("/api/admin/orders","POST",{...body,quantity:1},seller)).status,409);
  assert.equal((await call("/api/admin/orders","POST",body,admin)).status,409);
  const created=attempts.find(r=>r.status===201);
  assert.equal(created.status,201);const id=created.data.id;const path="/api/admin/orders/"+id;
  assert.equal(await stock(),3);
  const repeated=await call("/api/admin/orders","POST",body,seller);assert.equal(repeated.status,200);assert.equal(repeated.data.id,id);
  assert.equal((await call(path,"GET",undefined,investor)).status,403);
  assert.equal((await call(path,"PUT",{revision:0,fulfillment:"delivered"},seller)).status,409);
  assert.equal((await call(path,"PATCH",{revision:0,status:"in_progress"},seller)).status,200);
  assert.equal((await call(path+"/sale","POST",{revision:0},seller)).status,409);
  assert.equal((await call(path+"/sale","POST",{revision:1},seller)).status,200);
  assert.equal(await stock(),1);
  assert.equal((await call(path+"/sale","POST",{revision:2},seller)).status,409);
  assert.equal(await stock(),1);
  assert.equal((await call(path,"PUT",{revision:2,fulfillment:"delivered"},seller)).status,200);
  const detail=await call(path,"GET",undefined,seller);assert.equal(detail.data.order.fulfillment_status,"delivered");
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM stock_movements WHERE store_id=$1 AND reason='sale'",[storeId])).rows[0].n,1);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM audit_events WHERE store_id=$1 AND entity_id=$2",[storeId,id])).rows[0].n,4);
  const paymentPath=path+"/payments";
  assert.equal((await call(paymentPath,"GET",undefined,investor)).status,403);
  assert.equal((await call(paymentPath,"POST",{action:"terms",total:"2000",type:"cash",initial:"0"},seller)).status,201);
  const date=(await pool.query("SELECT ((now() AT TIME ZONE 'Asia/Tashkent')::date)::text AS d")).rows[0].d;
  const receipt={action:"receipt",amount:"700",method:"cash",date,key:randomUUID()};
  assert.equal((await call(paymentPath,"POST",receipt,seller)).status,201);
  assert.equal((await call(paymentPath,"POST",receipt,seller)).status,200);
  assert.equal((await call(paymentPath,"POST",{...receipt,amount:"1400",key:randomUUID()},seller)).status,409);
  assert.equal((await call(paymentPath,"POST",{action:"terms",total:"3000",type:"cash",initial:"0"},seller)).status,409);
  const paid=await call(paymentPath,"GET",undefined,seller);
  assert.equal(paid.data.received_uzs,"700");
  assert.equal(paid.data.remaining_uzs,"1300");
  assert.equal(paid.data.receipts.length,1);
  const reversal={action:"reverse",receiptId:paid.data.receipts[0].id,reason:"Fixture correction"};
  assert.equal((await call(paymentPath,"POST",reversal,seller)).status,403);
  assert.equal((await call(paymentPath,"POST",reversal,admin)).status,201);
  assert.equal((await call(paymentPath,"POST",reversal,admin)).status,409);
  const corrected=await call(paymentPath,"GET",undefined,seller);
  assert.equal(corrected.data.received_uzs,"0");assert.equal(corrected.data.remaining_uzs,"2000");assert.equal(corrected.data.receipts[0].reversed,true);
  const next=await call("/api/admin/orders","POST",{variantId:variant,quantity:1,requestKey:randomUUID()},seller);
  assert.equal(next.status,201);
  const nextPath="/api/admin/orders/"+next.data.id;
  assert.equal((await call(nextPath+"/payments","POST",{action:"terms",cost:"1000",type:"installment",initial:"300",months:3},seller)).status,201);
  assert.equal((await call(nextPath+"/payments","POST",{action:"receipt",amount:"301",method:"cash",date,key:randomUUID()},seller)).status,409);
  assert.equal((await call(nextPath+"/payments","POST",{action:"receipt",amount:"300",method:"cash",date,key:randomUUID()},seller)).status,201);
  assert.equal((await call(nextPath,"PATCH",{revision:0,status:"cancelled"},seller)).status,409);
  const customerPath="/api/admin/customers";
  const fixture={action:"create",name:"CI Fixture",phone:"+12025550100",passport:"FIXTURE01"};
  assert.equal((await call(customerPath,"POST",fixture,investor)).status,403);
  const customer=await call(customerPath,"POST",fixture,seller);
  assert.equal(customer.status,201);
  const customerId=customer.data.customer.id;
  assert.equal(customer.data.customer.has_passport,true);
  assert.notEqual(customer.data.customer.phone_masked,fixture.phone);
  assert.equal(JSON.stringify(customer.data).includes(fixture.passport),false);
  assert.equal((await call(customerPath,"POST",fixture,seller)).status,409);
  assert.equal((await call(customerPath,"POST",{action:"find",phone:fixture.phone},seller)).data.customer.id,customerId);
  const encrypted=(await pool.query("SELECT name_cipher,phone_cipher,passport_cipher FROM customers WHERE id=$1",[customerId])).rows[0];
  assert.notEqual(encrypted.name_cipher,fixture.name);
  assert.notEqual(encrypted.phone_cipher,fixture.phone);
  assert.notEqual(encrypted.passport_cipher,fixture.passport);
  assert.equal((await call(nextPath+"/customer","PUT",{customerId},seller)).status,200);
  assert.equal((await call(nextPath+"/customer","GET",undefined,seller)).data.customer.id,customerId);
  assert.equal((await call(nextPath+"/customer","GET",undefined,investor)).status,403);
  assert.equal((await call(nextPath+"/customer","PUT",{customerId},seller)).status,409);
  const schedulePath=nextPath+"/installments";
  assert.equal((await call(schedulePath,"POST",{action:"activate",months:4,firstDate:"2027-01-31"},seller)).status,400);
  assert.equal((await call(schedulePath,"GET",undefined,investor)).status,403);
  assert.equal((await call(schedulePath,"POST",{action:"activate",months:3,firstDate:"2027-01-31"},seller)).status,201);
  const schedule=await call(schedulePath,"GET",undefined,seller);
  assert.deepEqual(schedule.data.schedule.map(s=>s.amount_uzs),["261","261","261"]);
  const firstRow=schedule.data.schedule[0];
  const monthly={action:"receipt",scheduleId:firstRow.id,amount:"261",date,method:"cash",key:randomUUID()};
  assert.equal((await call(schedulePath,"POST",{...monthly,amount:"262"},seller)).status,409);
  assert.equal((await call(schedulePath,"POST",monthly,seller)).status,409);
  // A pre-allocation historical receipt remains readable, retryable and reversible.
  await pool.query(`INSERT INTO installment_receipts(store_id,schedule_id,amount_uzs,idempotency_key,recorded_by,received_on,method)
    SELECT $1,$2,$3,$4,account_id,$5,'cash' FROM memberships WHERE role='seller' AND store_id=$1`,
    [storeId,firstRow.id,monthly.amount,monthly.key,date]);
  assert.equal((await call(schedulePath,"POST",monthly,seller)).status,200);
  const consolidated=await call(nextPath+"/payments","GET",undefined,seller);
  assert.equal(consolidated.data.received_uzs,"561");
  assert.equal(consolidated.data.remaining_uzs,"522");
  const monthlyHistory=await call(schedulePath,"GET",undefined,seller);
  const reverseMonthly={action:"reverse",receiptId:monthlyHistory.data.receipts[0].id,reason:"Fixture correction"};
  assert.equal((await call(schedulePath,"POST",reverseMonthly,seller)).status,403);
  assert.equal((await call(schedulePath,"POST",reverseMonthly,admin)).status,201);
  assert.equal((await call(nextPath+"/payments","GET",undefined,seller)).data.remaining_uzs,"783");
  const investorId=(await pool.query("SELECT account_id FROM memberships WHERE store_id=$1 AND role='investor'",[storeId])).rows[0].account_id;
  const secondInvestor=await session("investor");
  const secondId=(await pool.query("SELECT account_id FROM memberships WHERE store_id=$1 AND role='investor' AND account_id<>$2",[storeId,investorId])).rows[0].account_id;
  const investorPath="/api/admin/investors";
  const contribution={accountId:investorId,type:"contribution",amount:"1000",key:randomUUID()};
  assert.equal((await call(investorPath,"POST",contribution,seller)).status,403);
  assert.equal((await call(investorPath,"POST",contribution,admin)).status,201);
  assert.equal((await call(investorPath,"POST",contribution,admin)).status,200);
  assert.equal((await call(investorPath,"POST",{accountId:secondId,type:"contribution",amount:"400",key:randomUUID()},admin)).status,201);
  const fundingPath=nextPath+"/funding";
  const allocation={allocations:[{accountId:investorId,amount:"700"},{accountId:secondId,amount:"300"}]};
  assert.equal((await call(fundingPath,"PUT",allocation,investor)).status,403);
  // Confirmed rules: only the administrator assigns investors, and funding covers the full cost (1000) exactly.
  assert.equal((await call(fundingPath,"PUT",allocation,seller)).status,403);
  assert.equal((await call(fundingPath,"PUT",{allocations:[{accountId:investorId,amount:"1001"}]},admin)).status,400);
  assert.equal((await call(fundingPath,"PUT",{allocations:[{accountId:secondId,amount:"400"}]},admin)).status,400);
  assert.equal((await call(fundingPath,"PUT",{allocations:[{accountId:investorId,amount:"599"},{accountId:secondId,amount:"401"}]},admin)).status,409);
  assert.equal((await call(fundingPath,"PUT",allocation,admin)).status,200);
  assert.equal((await call(fundingPath,"GET",undefined,seller)).data.allocations.length,2);
  const own=await call("/api/investor/summary","GET",undefined,investor);
  assert.equal(own.status,200);assert.equal(own.data.allocated_uzs,"700");assert.equal(own.data.available_uzs,"300");
  const other=await call("/api/investor/summary","GET",undefined,secondInvestor);
  assert.equal(other.data.allocated_uzs,"300");assert.equal(other.data.available_uzs,"100");
  assert.equal((await call(investorPath,"POST",{accountId:investorId,type:"withdrawal",amount:"301",key:randomUUID()},admin)).status,409);
  assert.equal((await call(investorPath,"GET",undefined,investor)).status,403);
  const period="/api/investor/activity?from="+date+"&to="+date;
  const activity=await call(period,"GET",undefined,investor);
  assert.equal(activity.status,200);
  assert.equal(activity.data.months[0].contributed,"1000");
  assert.equal(activity.data.months[0].withdrawn,"0");
  assert.equal((await call(period+"&accountId="+secondId,"GET",undefined,investor)).status,403);
  assert.equal((await call(period+"&accountId="+secondId,"GET",undefined,seller)).status,403);
  const adminReport=await call(period+"&accountId="+secondId,"GET",undefined,admin);
  assert.equal(adminReport.status,200);
  assert.equal(adminReport.data.months[0].contributed,"400");
  assert.equal((await call("/api/investor/activity?from=2027-02-30&to=2027-03-01","GET",undefined,investor)).status,400);
  const accountPath="/api/admin/investors/accounts";
  const accountFixture={name:"New fixture investor",telegramId:"123456789"};
  assert.equal((await call(accountPath,"POST",accountFixture,investor)).status,403);
  assert.equal((await call(accountPath,"POST",accountFixture,seller)).status,403);
  const newInvestor=await call(accountPath,"POST",accountFixture,admin);
  assert.equal(newInvestor.status,201);
  assert.equal((await call(accountPath,"POST",accountFixture,admin)).status,409);
  assert.equal((await pool.query("SELECT role FROM memberships WHERE store_id=$1 AND account_id=$2",[storeId,newInvestor.data.id])).rows[0].role,"investor");
  assert.equal((await call(investorPath,"POST",{...contribution,key:randomUUID()},investor)).status,403);
  const settingsPath="/api/admin/settings/investors";
  const peerPath="/api/investor/portfolios";
  assert.equal((await call(settingsPath,"GET",undefined,admin)).data.allowPeerPortfolios,false);
  assert.deepEqual((await call(peerPath,"GET",undefined,investor)).data,{enabled:false,items:[]});
  assert.equal((await call(settingsPath,"PUT",{allowPeerPortfolios:true},investor)).status,403);
  assert.equal((await call(settingsPath,"PUT",{allowPeerPortfolios:true},seller)).status,403);
  assert.equal((await call(settingsPath,"PUT",{allowPeerPortfolios:true},admin)).status,200);
  const peers=await call(peerPath,"GET",undefined,investor);
  assert.equal(peers.data.enabled,true);
  assert.equal(peers.data.items.some(x=>x.account_id===investorId),false);
  assert.equal(peers.data.items.find(x=>x.account_id===secondId).principal,"400");
  assert.equal("telegram_user_id" in peers.data.items[0],false);
  assert.equal((await call(period+"&accountId="+secondId,"GET",undefined,investor)).status,403);
  assert.equal((await call(settingsPath,"PUT",{allowPeerPortfolios:false},admin)).status,200);
  assert.deepEqual((await call(peerPath,"GET",undefined,investor)).data,{enabled:false,items:[]});
  for(const account of [investorId,secondId])assert.equal((await call("/api/admin/settings/profit","PUT",{accountId:account,investorBps:10000},admin)).status,200);
  const returnPath=nextPath+"/capital-returns";
  const initialReceipt=(await call(returnPath,"GET",undefined,admin)).data.receipts[0];
  const credit={receiptId:initialReceipt.id,entries:[{accountId:investorId,amount:"210"},{accountId:secondId,amount:"90"}]};
  assert.equal((await call(returnPath,"POST",credit,admin)).status,409);
  const readySale=await call(nextPath,"GET",undefined,seller);
  assert.equal((await call(nextPath+"/sale","POST",{revision:readySale.data.order.revision},seller)).status,200);
  assert.equal((await call(returnPath,"POST",credit,investor)).status,403);
  assert.equal((await call(returnPath,"POST",credit,seller)).status,403);
  // Confirming the sale already split the initial payment, so a different split is refused and the computed one repeats.
  assert.equal((await call(returnPath,"POST",{...credit,entries:[{accountId:investorId,amount:"299"}]},admin)).status,409);
  assert.equal((await call(returnPath,"POST",credit,admin)).status,200);
  assert.equal((await call(returnPath,"POST",credit,admin)).status,200);
  const returned=await call("/api/investor/summary","GET",undefined,investor);
  assert.equal(returned.data.returned_uzs,"210");
  assert.equal(returned.data.outstanding_uzs,"490");
  assert.equal(returned.data.available_uzs,"510");
  assert.equal(returned.data.contributions_uzs,"1000");
  const returnedOther=await call("/api/investor/summary","GET",undefined,secondInvestor);
  assert.equal(returnedOther.data.available_uzs,"190");
  assert.equal((await call(investorPath,"POST",{accountId:investorId,type:"withdrawal",amount:"511",key:randomUUID()},admin)).status,409);
  assert.equal((await call(investorPath,"POST",{accountId:investorId,type:"withdrawal",amount:"400",key:randomUUID()},admin)).status,201);
  assert.equal((await call("/api/investor/summary","GET",undefined,investor)).data.available_uzs,"110");
  const cashPath="/api/admin/cashbook?from="+date+"&to="+date;
  assert.equal((await call(cashPath,"GET",undefined,investor)).status,403);
  assert.equal((await call(cashPath,"GET",undefined,seller)).status,403);
  const cashReport=await call(cashPath,"GET",undefined,admin);
  assert.equal(cashReport.status,200);
  assert.equal(cashReport.data.complete,false);
  assert.equal(BigInt(cashReport.data.opening_uzs)+BigInt(cashReport.data.incoming_uzs)-BigInt(cashReport.data.outgoing_uzs),BigInt(cashReport.data.closing_uzs));
  assert.equal(cashReport.data.groups.find(g=>g.kind==="initial_receipt").amount_uzs,"300");
  assert.equal(cashReport.data.groups.some(g=>g.kind==="initial_capital_return"),false);
  const fundReport=await call("/api/admin/finance","GET",undefined,admin);
  assert.equal(fundReport.status,200);
  assert.equal(fundReport.data.returned_principal_uzs,"300");
  assert.equal(fundReport.data.outstanding_principal_uzs,"700");
  assert.equal(fundReport.data.available_principal_uzs,"300");
  // The suppliers section is gone: its API no longer exists and the fund report carries no supplier debt.
  assert.equal((await fetch(origin+"/api/admin/suppliers",{headers:{Cookie:admin.cookie}})).status,404);
  assert.equal((await fetch(origin+"/staff/suppliers",{headers:{Cookie:admin.cookie},redirect:"manual"})).status,404);
  assert.equal("supplier_invoice_balance_uzs" in (await call("/api/admin/finance","GET",undefined,admin)).data,false);
  // Stock is set by a plain adjustment: a new quantity and a reason, administrator only.
  const inventoryPath="/api/admin/inventory";
  const beforeStock=await stock();
  const beforeCash=(await call(cashPath,"GET",undefined,admin)).data.closing_uzs;
  const adjustment={variantId:variant,quantity:beforeStock+2,expected:beforeStock,note:"Fixture: yangi tovar keldi",key:randomUUID()};
  assert.equal((await call(inventoryPath,"GET",undefined,investor)).status,403);
  assert.equal((await call(inventoryPath,"GET",undefined,seller)).status,403);
  assert.equal((await call(inventoryPath,"POST",adjustment,seller)).status,403);
  assert.equal((await call(inventoryPath,"POST",adjustment,investor)).status,403);
  for(const bad of [{note:"x"},{quantity:-1},{quantity:1.5},{quantity:100001},{quantity:beforeStock},{expected:undefined},{variantId:"nope"}])
    assert.equal((await call(inventoryPath,"POST",{...adjustment,...bad,key:randomUUID()},admin)).status,400,JSON.stringify(bad));
  // The administrator saw a different quantity than is in stock now: refused, nothing changes.
  const stale=await call(inventoryPath,"POST",{...adjustment,expected:beforeStock+1,key:randomUUID()},admin);
  assert.equal(stale.status,409);assert.match(stale.data.error,/Qoldiq o‘zgargan/);
  assert.equal((await call(inventoryPath,"POST",{...adjustment,variantId:randomUUID(),key:randomUUID()},admin)).status,404);
  assert.equal(await stock(),beforeStock);
  const adjusted=await call(inventoryPath,"POST",adjustment,admin);
  assert.equal(adjusted.status,201);
  assert.equal(await stock(),beforeStock+2);
  // Repeating the request changes nothing; the same key with other values is refused.
  const sameAgain=await call(inventoryPath,"POST",adjustment,admin);
  assert.equal(sameAgain.status,200);assert.equal(sameAgain.data.id,adjusted.data.id);
  assert.equal((await call(inventoryPath,"POST",{...adjustment,quantity:beforeStock+5},admin)).status,409);
  assert.equal(await stock(),beforeStock+2);
  // Down again, with its own reason: stock can be corrected in both directions, also to zero and back.
  assert.equal((await call(inventoryPath,"POST",{variantId:variant,quantity:beforeStock+1,expected:beforeStock+2,note:"Fixture: sanoqda farq",key:randomUUID()},admin)).status,201);
  assert.equal(await stock(),beforeStock+1);
  const inventoryReport=await call(inventoryPath,"GET",undefined,admin);
  assert.equal(inventoryReport.status,200);
  assert.equal(inventoryReport.data.variants.find(v=>v.id===variant).quantity,beforeStock+1);
  assert.deepEqual(inventoryReport.data.adjustments.filter(a=>a.variant_id===variant).map(a=>[a.quantity_before,a.quantity_after,a.note]),
    [[beforeStock+2,beforeStock+1,"Fixture: sanoqda farq"],[beforeStock,beforeStock+2,"Fixture: yangi tovar keldi"]]);
  assert.equal("invoices" in inventoryReport.data,false);
  const moves=(await pool.query("SELECT delta,reason FROM stock_movements WHERE store_id=$1 AND variant_id=$2 AND reason='adjustment' ORDER BY created_at",[storeId,variant])).rows;
  assert.deepEqual(moves,[{delta:2,reason:"adjustment"},{delta:-1,reason:"adjustment"}]);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM audit_events WHERE store_id=$1 AND action='stock_adjusted'",[storeId])).rows[0].n,2);
  // A stock adjustment is not money: the cashbook does not move.
  assert.equal((await call(cashPath,"GET",undefined,admin)).data.closing_uzs,beforeCash);
  // Synthetic product media; no external image or real user data.
  const sharp=(await import("sharp")).default;
  const png=await sharp({create:{width:16,height:16,channels:3,background:"#547890"}}).png().toBuffer();
  async function uploadMedia(bytes,auth,type="image/png"){
   const response=await fetch(origin+"/api/admin/catalog/media",{method:"POST",headers:{Origin:origin,"Content-Type":type,Cookie:auth},body:bytes});
   return {status:response.status,data:await response.json()};
  }
  assert.equal((await uploadMedia(png,seller)).status,403);
  assert.equal((await uploadMedia(png,investor)).status,403);
  assert.equal((await uploadMedia(png,admin,"image/svg+xml")).status,415);
  const media=await uploadMedia(png,admin);
  assert.equal(media.status,201);
  assert.equal((await uploadMedia(png,admin)).data.url,media.data.url);
  assert.equal((await fetch(origin+media.data.url)).status,404);
  const preview=await fetch(origin+media.data.url,{headers:{Cookie:admin}});
  assert.equal(preview.status,200);
  assert.equal(preview.headers.get("content-type"),"image/webp");
  const mediaProduct={action:"createProduct",name:"Media fixture",category:"Test",description:"",imageUrl:media.data.url,published:false,optionGroups:[],key:randomUUID()};
  const mediaProductResult=await call("/api/admin/catalog","POST",mediaProduct,admin);
  assert.equal(mediaProductResult.status,201);
  const mediaProductId=mediaProductResult.data.id;
  const mediaVariant=await call("/api/admin/catalog","POST",{action:"createVariant",productId:mediaProductId,sku:"MEDIA-FIXTURE",color:"Test",storage:"",price:"1000",active:true,key:randomUUID()},admin);
  assert.equal(mediaVariant.status,201);
  assert.equal((await call("/api/admin/catalog","POST",{...mediaProduct,action:"updateProduct",id:mediaProductId,revision:0,published:true},admin)).status,200);
  assert.equal((await fetch(origin+media.data.url)).status,200);
  assert.equal((await call("/api/admin/catalog","POST",{...mediaProduct,action:"updateProduct",id:mediaProductId,revision:1,published:false},admin)).status,200);
  assert.equal((await fetch(origin+media.data.url)).status,404);
  // The model groups products on the storefront: set in the admin, kept when omitted, derived from the name when empty.
  assert.equal((await call("/api/admin/catalog","POST",{...mediaProduct,action:"updateProduct",id:mediaProductId,revision:2,published:true,model:"x".repeat(81)},admin)).status,400);
  assert.equal((await call("/api/admin/catalog","POST",{...mediaProduct,action:"updateProduct",id:mediaProductId,revision:2,published:true,model:"  Fixture family  "},admin)).status,200);
  assert.equal((await call("/api/admin/catalog","POST",{...mediaProduct,action:"updateProduct",id:mediaProductId,revision:3,published:true},admin)).status,200);
  assert.equal((await call("/api/admin/catalog","GET",undefined,admin)).data.products.find(p=>p.id===mediaProductId).model,"Fixture family");
  assert.deepEqual([...new Set((await call("/api/catalog?category=Test&model=Fixture+family")).data.items.map(i=>i.id))],[mediaProductId]);
  assert.equal((await call("/api/catalog?category=Test&model=Media+fixture")).data.items.length,0);
  assert.equal((await call("/api/admin/catalog","POST",{...mediaProduct,action:"updateProduct",id:mediaProductId,revision:4,published:true,model:""},admin)).status,200);
  assert.deepEqual([...new Set((await call("/api/catalog?category=Test&model=Media+fixture")).data.items.map(i=>i.id))],[mediaProductId]);
  assert.equal((await call("/api/catalog?sort=cheapest")).status,400);
  assert.equal((await call("/api/admin/catalog","POST",{...mediaProduct,action:"updateProduct",id:mediaProductId,revision:5,published:false},admin)).status,200);
  // The home page banner: admin only, validated, revision checked, and its image public only while published.
  assert.equal((await call("/api/admin/banner","GET",undefined,seller)).status,403);
  assert.equal((await call("/api/admin/banner","GET",undefined,admin)).data.banner,null);
  async function uploadVideo(bytes,auth,type="video/mp4"){
   const response=await fetch(origin+"/api/admin/banner/video",{method:"POST",headers:{Origin:origin,"Content-Type":type,Cookie:auth},body:bytes});
   return {status:response.status,data:await response.json()};
  }
  const mp4=Buffer.concat([Buffer.from([0,0,0,0x18]),Buffer.from("ftypmp42"),Buffer.alloc(2048,7)]);
  assert.equal((await uploadVideo(mp4,seller)).status,403);
  assert.equal((await uploadVideo(mp4,admin,"video/quicktime")).status,415);
  assert.equal((await uploadVideo(png,admin)).status,415);
  assert.equal((await uploadVideo(Buffer.alloc(4*1024*1024+1,1),admin)).status,413);
  const video=await uploadVideo(mp4,admin);
  assert.equal(video.status,201);
  assert.equal((await uploadVideo(mp4,admin)).data.url,video.data.url);
  assert.equal((await fetch(origin+video.data.url)).status,404);
  const banner={eyebrow:"Yangi",title:"Banner fixture",subtitle:"Fixture matni",imageUrl:media.data.url,videoUrl:video.data.url,primaryLabel:"Batafsil",primaryHref:"/catalog",secondaryLabel:"",secondaryHref:"",published:true,revision:null};
  assert.equal((await call("/api/admin/banner","POST",{...banner,videoUrl:"/api/catalog/media/"+randomUUID()},admin)).status,400);
  assert.equal((await call("/api/admin/banner","POST",{...banner,videoUrl:"/api/banner/video/"+randomUUID()},admin)).status,400);
  assert.equal((await call("/api/admin/banner","POST",banner,seller)).status,403);
  assert.equal((await call("/api/admin/banner","POST",{...banner,primaryHref:"//evil.example"},admin)).status,400);
  assert.equal((await call("/api/admin/banner","POST",{...banner,primaryHref:"javascript:alert(1)"},admin)).status,400);
  assert.equal((await call("/api/admin/banner","POST",{...banner,primaryHref:"/products/"+randomUUID()},admin)).status,400,"a product that does not exist is refused");
  assert.equal((await call("/api/admin/banner","POST",{...banner,primaryHref:"https://example.com"},admin)).status,400,"only pages of this site");
  assert.equal((await call("/api/admin/banner","POST",{...banner,secondaryLabel:"Faqat matn"},admin)).status,400);
  assert.equal((await call("/api/admin/banner","POST",{...banner,title:" "},admin)).status,400);
  assert.equal((await call("/api/admin/banner","POST",banner,admin)).status,200);
  assert.equal((await call("/api/admin/banner","POST",banner,admin)).status,409);
  assert.equal((await fetch(origin+media.data.url)).status,200);
  const ranged=await fetch(origin+video.data.url,{headers:{Range:"bytes=4-11"}});
  assert.equal(ranged.status,206);
  assert.equal(ranged.headers.get("content-range"),"bytes 4-11/"+mp4.length);
  assert.equal(Buffer.from(await ranged.arrayBuffer()).toString("latin1"),"ftypmp42");
  assert.equal((await fetch(origin+video.data.url,{headers:{Range:"bytes=999999-"}})).status,416);
  assert.ok((await (await fetch(origin+"/")).text()).includes("Banner fixture"));
  const savedBanner=(await call("/api/admin/banner","GET",undefined,admin)).data.banner;
  assert.equal(savedBanner.revision,0);
  assert.equal((await call("/api/admin/banner","POST",{...banner,published:false,revision:0},admin)).status,200);
  assert.equal((await call("/api/admin/banner","POST",{...banner,published:false,revision:0},admin)).status,409);
  assert.equal((await fetch(origin+media.data.url)).status,404);
  assert.equal((await fetch(origin+video.data.url)).status,404);
  assert.ok(!(await (await fetch(origin+"/")).text()).includes("Banner fixture"));



  await pool.query("INSERT INTO orders(store_id,source) SELECT $1,'staff' FROM generate_series(1,105)",[storeId]);
  const firstPage = (await call("/api/admin/orders","GET",undefined,seller)).data;
  assert.equal(firstPage.items.length,100);
  const secondPage = (await call("/api/admin/orders?after="+firstPage.next,"GET",undefined,seller)).data;
  assert.ok(secondPage.items.length>0);
  const seen = new Set(firstPage.items.map(o=>o.id));
  assert.ok(secondPage.items.every(o=>!seen.has(o.id)));
  const match = await call("/api/admin/orders?q="+id,"GET",undefined,seller);
  assert.deepEqual(match.data.items.map(o=>o.id),[id]);
  // Every order falls under exactly one status filter.
  const hits=[];
  for(const status of ["new","draft","active","closed","sold","cancelled"]){
    const found=await call("/api/admin/orders?q="+id+"&status="+status,"GET",undefined,seller);
    assert.equal(found.status,200);
    if(found.data.items.some(o=>o.id===id))hits.push(status);
  }
  assert.equal(hits.length,1);
  assert.equal((await call("/api/admin/orders?status=in_progress","GET",undefined,seller)).status,400);
  const temporary={...monthly,key:randomUUID(),amount:"100"};
  assert.equal((await call(schedulePath,"POST",temporary,seller)).status,201);
  const temporaryId=(await call(schedulePath,"POST",temporary,seller)).data.id;
  const reviewPath=nextPath+"/reviews";
  const review={kind:"monthly",receiptId:temporaryId,reason:"Verify fixture receipt"};
  assert.equal((await call(reviewPath,"POST",review,seller)).status,403);
  assert.equal((await call(reviewPath,"POST",review,admin)).status,201);
  assert.equal((await call(reviewPath,"POST",review,admin)).status,200);
  const reverseTemporary={action:"reverse",receiptId:temporaryId,reason:"Duplicate fixture entry"};
  assert.equal((await call(schedulePath,"POST",reverseTemporary,admin)).status,201);
  assert.equal((await call(schedulePath,"POST",reverseTemporary,admin)).status,409);
  const closedReview=(await call(cashPath,"GET",undefined,admin)).data.reviews.find(r=>r.reason===review.reason);
  assert.ok(closedReview.resolved_at);
  const fundedReceipt = {...monthly,key:randomUUID(),amount:"100"};
  assert.equal((await call(schedulePath,"POST",fundedReceipt,seller)).status,201);
  const retryFunded = await call(schedulePath,"POST",fundedReceipt,seller);
  assert.equal(retryFunded.status,200);
  const weights = await pool.query(
    "SELECT investor_account_id,invested_uzs FROM installment_receipt_funding_weights WHERE store_id=$1 AND receipt_id=$2",
    [storeId,retryFunded.data.id]
  );
  assert.deepEqual(Object.fromEntries(weights.rows.map(w=>[w.investor_account_id,w.invested_uzs])),{[investorId]:"700",[secondId]:"300"});
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM installment_receipt_funding_weights WHERE receipt_id=$1",[reverseMonthly.receiptId])).rows[0].n,0);
  const earnings = await call("/api/investor/summary","GET",undefined,investor);
  const partner = await call("/api/investor/summary","GET",undefined,secondInvestor);
  assert.equal(BigInt(earnings.data.received_profit_cents)+BigInt(partner.data.received_profit_cents),935n);
  assert.equal(BigInt(earnings.data.returned_uzs)+BigInt(partner.data.returned_uzs),389n);

  for (const [i,row] of schedule.data.schedule.entries()) {
    const remainingAmount=BigInt(row.amount_uzs)-(i===0?100n:0n);
    assert.equal((await call(schedulePath,"POST",{...monthly,scheduleId:row.id,key:randomUUID(),amount:String(remainingAmount)},seller)).status,201);
  }
  const settledOwn=(await call("/api/investor/summary","GET",undefined,investor)).data;
  const settledOther=(await call("/api/investor/summary","GET",undefined,secondInvestor)).data;
  assert.equal(settledOwn.outstanding_uzs,"0");
  assert.equal(settledOther.outstanding_uzs,"0");
  assert.equal(BigInt(settledOwn.received_profit_cents)+BigInt(settledOther.received_profit_cents),7055n);
  const periodReport=(await call(period,"GET",undefined,investor)).data;
  assert.equal(periodReport.months[0].received_profit_cents,settledOwn.received_profit_cents);
  assert.equal(periodReport.months[0].returned,"700");
  const postedSchedule=(await call(schedulePath,"GET",undefined,seller)).data;
  assert.equal(postedSchedule.contract.status,"settled");
  const postedReceipt=postedSchedule.receipts.find(r=>r.id===retryFunded.data.id);
  assert.equal(postedReceipt.principal_uzs,"89");
  assert.equal(postedReceipt.profit_uzs,"11");
  const lastReceipt=postedSchedule.receipts.find(r=>!r.reversed&&r.sequence_no===3);
  assert.equal((await call(investorPath,"POST",{accountId:investorId,type:"withdrawal",amount:settledOwn.available_uzs,key:randomUUID()},admin)).status,201);
  assert.equal((await call(schedulePath,"POST",{action:"reverse",receiptId:lastReceipt.id,reason:"Test reused capital"},admin)).status,409);
  assert.equal((await call(investorPath,"POST",{accountId:investorId,type:"contribution",amount:settledOwn.available_uzs,key:randomUUID()},admin)).status,201);
  assert.equal((await call(investorPath,"POST",{accountId:secondId,type:"distribution",amount:"1",key:randomUUID()},admin)).status,201);
  assert.equal((await call(schedulePath,"POST",{action:"reverse",receiptId:lastReceipt.id,reason:"Test distributed profit"},admin)).status,409);
  assert.equal((await call(reviewPath,"POST",{...review,receiptId:lastReceipt.id,reason:"Evidence pending"},admin)).status,201);
  const unresolved=(await call(cashPath,"GET",undefined,admin)).data.reviews.find(r=>r.reason==="Evidence pending");
  assert.equal(unresolved.resolved_at,null);
  assert.equal((await call(reviewPath,"POST",{action:"resolve",reviewId:unresolved.id,reason:"Approved correction record TEST-1"},admin)).status,200);
  assert.equal((await call(schedulePath,"GET",undefined,seller)).data.contract.status,"settled");
  // Product pages keep variants together and filter across the full published catalog.
  await pool.query(`WITH added AS (
    INSERT INTO products(store_id,name,category,published)
    SELECT $1,'Catalog fixture '||n,'Fixture category',true FROM generate_series(1,25) n RETURNING id,store_id
  ) INSERT INTO variants(store_id,product_id,sku,color,price_uzs)
    SELECT store_id,id,id::text,'White',100 FROM added`,[storeId]);
  const catalogPage = (await call("/api/catalog?category=Fixture+category")).data;
  assert.equal(new Set(catalogPage.items.map(i=>i.id)).size,24);
  const remaining = (await call("/api/catalog?category=Fixture+category&after="+catalogPage.next)).data;
  assert.equal(remaining.items.length,1);
  assert.equal(remaining.next,null);
  assert.ok(!catalogPage.items.some(i=>i.id===remaining.items[0].id));
  await pool.query("INSERT INTO variants(store_id,product_id,sku,color,price_uzs) SELECT $1,$2,'extra-'||n,'Rare colour',50 FROM generate_series(1,205) n",[storeId,product]);
  const colors = (await call("/api/catalog?q=Rare+colour")).data;
  assert.equal(colors.items.length,206);
  assert.ok(colors.items.every(i=>i.id===product));
 }finally{await pool.end();}
});
