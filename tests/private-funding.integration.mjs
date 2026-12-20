import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes,randomUUID,createHash} from "node:crypto";
import pg from "pg";

// Runs against the disposable database used by staff-api.integration.mjs. It can also run alone.
const origin="http://127.0.0.1:3100";
const storeId="00000000-0000-4000-8000-000000000001";

test("a website order kept private goes to the private cash book and is never distributed",async()=>{
  assert.equal(process.env.COMMERCE_TEST_MODE,"1");
  const url=new URL(process.env.DATABASE_URL);
  assert.equal(url.hostname,"127.0.0.1");assert.equal(url.pathname,"/commerce_test");
  const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});
  try{
    await pool.query("INSERT INTO stores(id,name) VALUES($1,'Isolated test store') ON CONFLICT DO NOTHING",[storeId]);
    async function session(role){
      const account=randomUUID();const token=randomBytes(32).toString("base64url");
      await pool.query("INSERT INTO accounts(id) VALUES($1)",[account]);
      await pool.query("INSERT INTO memberships(store_id,account_id,role) VALUES($1,$2,$3)",[storeId,account,role]);
      await pool.query("INSERT INTO sessions(token_hash,account_id,password_store_id,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",
        [createHash("sha256").update(token).digest("hex"),account,role==="admin"?storeId:null]);
      return {id:account,cookie:"__Host-store_session="+token};
    }
    async function call(path,method="GET",body,who,headers={}){
      const res=await fetch(origin+path,{method,headers:{...(who?{Cookie:who.cookie}:{}),...headers,...(body===undefined?{}:{"Content-Type":"application/json",Origin:origin})},
        ...(body===undefined?{}:{body:JSON.stringify(body)})});
      return {status:res.status,data:await res.json()};
    }
    const seller=await session("seller");const admin=await session("admin");const investor=await session("investor");
    const product=randomUUID();const variant=randomUUID();
    await pool.query("INSERT INTO products(id,store_id,name,category,published) VALUES($1,$2,'Private fixture','Website',true)",[product,storeId]);
    await pool.query("INSERT INTO variants(id,store_id,product_id,sku,color,price_uzs,quantity) VALUES($1,$2,$3,$4,'Oq',2000,10)",[variant,storeId,product,"PRV-"+variant.slice(0,8)]);
    const ip=()=>({"X-Forwarded-For":"10.11."+Math.floor(Math.random()*250)+"."+Math.floor(Math.random()*250)});
    async function websiteOrder(){
      const sent=await call("/api/checkout","POST",{requestKey:randomUUID(),channel:"one_click",name:"Xususiy Mijoz",phone:"+998"+String(Math.floor(Math.random()*1e9)).padStart(9,"0"),lines:[{variantId:variant,quantity:1}]},undefined,ip());
      assert.equal(sent.status,201,JSON.stringify(sent.data));
      return (await pool.query("SELECT o.id FROM orders o JOIN website_checkouts w ON w.id=o.website_checkout_id WHERE w.reference=$1",[sent.data.reference])).rows[0].id;
    }
    const revision=async id=>(await pool.query("SELECT revision FROM orders WHERE id=$1",[id])).rows[0].revision;
    const date=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tashkent"}).format(new Date());

    // A cash website order: the choice is open, admin only, and required before the sale.
    const id=await websiteOrder();const path="/api/admin/orders/"+id;
    const before=await call(path+"/funding","GET",undefined,seller);
    assert.deepEqual(before.data.mode,{website:true,value:null,changeable:true});
    assert.equal((await call(path+"/payments","POST",{action:"terms",type:"cash",total:"2000",initial:"0",cost:"1500"},seller)).status,201);
    assert.equal((await call(path+"/sale","POST",{revision:await revision(id)},seller)).status,409);
    assert.equal((await call(path+"/funding","PATCH",{mode:"private"},seller)).status,403);
    assert.equal((await call(path+"/funding","PATCH",{mode:"other"},admin)).status,400);
    assert.equal((await call(path+"/funding","PATCH",{mode:"private"},admin)).status,200);
    assert.equal((await call(path+"/funding","GET",undefined,admin)).data.mode.value,"private");
    // No investor can be put on it, by the API or directly.
    assert.equal((await call(path+"/funding","PUT",{allocations:[{accountId:investor.id,amount:"1500"}]},admin)).status,409);
    await assert.rejects(pool.query("INSERT INTO order_funding_allocations(store_id,order_id,investor_account_id,amount_uzs) VALUES($1,$2,$3,1500)",[storeId,id,investor.id]));
    // Only a website order can be private.
    const staffOrder=(await pool.query("SELECT id FROM orders WHERE store_id=$1 AND source='staff' LIMIT 1",[storeId])).rows[0];
    if(staffOrder){
      assert.equal((await call("/api/admin/orders/"+staffOrder.id+"/funding","PATCH",{mode:"private"},admin)).status,409);
      await assert.rejects(pool.query("UPDATE orders SET funding_mode='private' WHERE id=$1",[staffOrder.id]));
    }

    const receipt=await call(path+"/payments","POST",{action:"receipt",amount:"2000",method:"cash",date,key:randomUUID()},seller);
    assert.equal(receipt.status,201,JSON.stringify(receipt.data));
    assert.equal((await call(path+"/sale","POST",{revision:await revision(id)},seller)).status,200);
    const receiptId=(await pool.query("SELECT id FROM order_manual_receipts WHERE order_id=$1",[id])).rows[0].id;
    // The money is in the private cash book only, and nothing was credited to anyone.
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM private_fund_movements WHERE source_id=$1",[receiptId])).rows[0].n,1);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM recorded_fund_movements WHERE source_id=$1",[receiptId])).rows[0].n,0);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM profit_ledger WHERE receipt_id=$1",[receiptId])).rows[0].n,0);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM cash_receipt_postings WHERE order_id=$1",[id])).rows[0].n,0);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM investor_initial_returns WHERE order_id=$1",[id])).rows[0].n,0);
    const book=await call("/api/admin/cashbook?from="+date+"&to="+date+"&ledger=private","GET",undefined,admin);
    assert.equal(book.status,200);assert.equal(book.data.ledger,"private");
    assert.ok(book.data.entries.some(e=>e.source_id===receiptId));
    const main=await call("/api/admin/cashbook?from="+date+"&to="+date,"GET",undefined,admin);
    assert.ok(!main.data.entries.some(e=>e.source_id===receiptId));
    assert.equal((await call("/api/admin/cashbook?from="+date+"&to="+date+"&ledger=x","GET",undefined,admin)).status,400);
    assert.equal((await call("/api/admin/cashbook?from="+date+"&to="+date+"&ledger=private","GET",undefined,seller)).status,403);

    // An instalment website order kept private takes monthly payments without investors; the choice then locks.
    const second=await websiteOrder();const p2="/api/admin/orders/"+second;
    assert.equal((await call(p2+"/funding","PATCH",{mode:"private"},admin)).status,200);
    // Instalments need a customer with a passport.
    const person=await call("/api/admin/customers","POST",{action:"create",name:"Xususiy Nasiya",phone:"+998"+String(Math.floor(Math.random()*1e9)).padStart(9,"0"),passport:"PR"+String(Math.floor(Math.random()*1e7)).padStart(7,"0")},seller);
    assert.equal(person.status,201,JSON.stringify(person.data));
    assert.equal((await call(p2+"/customer","PUT",{customerId:person.data.customer.id},seller)).status,200);
    assert.equal((await call(p2+"/payments","POST",{action:"terms",type:"installment",total:"2000",initial:"500",cost:"2000",months:3},seller)).status,201);
    assert.equal((await call(p2+"/payments","POST",{action:"receipt",amount:(await call(p2+"/payments","GET",undefined,seller)).data.terms.initial_due_uzs,method:"cash",date,key:randomUUID()},seller)).status,201);
    assert.equal((await call(p2+"/sale","POST",{revision:await revision(second)},seller)).status,200);
    const schedulePath=p2+"/installments";
    assert.equal((await call(schedulePath,"POST",{action:"activate",months:3,firstDate:"2027-01-31"},seller)).status,201);
    const row=(await call(schedulePath,"GET",undefined,seller)).data.schedule[0];
    const paid=await call(schedulePath,"POST",{action:"receipt",scheduleId:row.id,amount:row.amount_uzs,date,method:"cash",key:randomUUID()},seller);
    assert.equal(paid.status,201,JSON.stringify(paid.data));
    const monthlyId=(await pool.query("SELECT r.id FROM installment_receipts r JOIN installment_schedule s ON s.id=r.schedule_id WHERE s.id=$1",[row.id])).rows[0].id;
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM private_fund_movements WHERE source_id=$1",[monthlyId])).rows[0].n,1);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM investor_monthly_allocations WHERE receipt_id=$1",[monthlyId])).rows[0].n,0);
    assert.equal((await call(p2+"/funding","GET",undefined,admin)).data.mode.changeable,false);
    assert.equal((await call(p2+"/funding","PATCH",{mode:"investors"},admin)).status,409);
  }finally{await pool.end();}
});
