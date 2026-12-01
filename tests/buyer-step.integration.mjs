import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes,randomUUID,createHash} from "node:crypto";
import pg from "pg";

// Runs against the disposable database used by staff-api.integration.mjs. It can also run alone.
const origin="http://127.0.0.1:3100";
const storeId="00000000-0000-4000-8000-000000000001";

test("the buyer is attached when the order is created, and a missing passport is never a dead end",async()=>{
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
    async function call(path,method="GET",body,auth){
      const res=await fetch(origin+path,{method,headers:{Cookie:auth.cookie,...(body===undefined?{}:{"Content-Type":"application/json",Origin:origin})},
        ...(body===undefined?{}:{body:JSON.stringify(body)})});
      return {status:res.status,data:await res.json()};
    }
    // Everything here is done by a seller: the buyer step does not need an administrator.
    const seller=await session("seller");const investor=await session("investor");
    const date=(await pool.query("SELECT ((now() AT TIME ZONE 'Asia/Tashkent')::date)::text AS d")).rows[0].d;
    const phone=()=>"+99890"+String(Math.floor(Math.random()*9000000)+1000000);
    async function order(){
      const product=randomUUID();const variant=randomUUID();
      await pool.query("INSERT INTO products(id,store_id,name,category,published) VALUES($1,$2,'Buyer fixture','Allocation',false)",[product,storeId]);
      await pool.query("INSERT INTO variants(id,store_id,product_id,sku,color,price_uzs,quantity) VALUES($1,$2,$3,$4,'Oq',1120,1)",[variant,storeId,product,"BUY-"+variant.slice(0,8)]);
      const created=await call("/api/admin/orders","POST",{variantId:variant,quantity:1,requestKey:randomUUID()},seller);
      assert.equal(created.status,201);
      return "/api/admin/orders/"+created.data.id;
    }
    const customers="/api/admin/customers";

    // 1. Cash sale with a new buyer and no passport: created and linked, nothing else is asked for.
    const cash=await order();
    assert.deepEqual((await call(cash+"/customer","GET",undefined,seller)).data,{enabled:true,customer:null});
    const cashPhone=phone();const tag=randomUUID().slice(0,6);
    const made=await call(customers,"POST",{action:"create",name:"Xaridor Naqd "+tag,phone:cashPhone,passport:""},seller);
    assert.equal(made.status,201);assert.equal(made.data.customer.has_passport,false);
    const buyer=made.data.customer.id;
    assert.equal((await call(cash+"/customer","PUT",{customerId:buyer},seller)).status,200);
    assert.equal((await call(cash+"/customer","GET",undefined,seller)).data.customer.id,buyer);
    assert.equal((await call(cash+"/payments","POST",{action:"terms",type:"cash",total:"1120",initial:"0"},seller)).status,201);
    assert.equal((await call(cash+"/payments","POST",{action:"receipt",amount:"1120",method:"cash",date,key:randomUUID()},seller)).status,201);

    // 2. The same buyer returns for an instalment: found by phone and by name, linked to the new order.
    const credit=await order();
    const byPhone=await call(customers,"POST",{action:"find",phone:cashPhone},seller);
    assert.equal(byPhone.data.customer.id,buyer);
    const list=(await call(customers+"/ratings","GET",undefined,seller)).data.customers;
    assert.deepEqual(list.filter(c=>c.name.toLowerCase().includes(("naqd "+tag).toLowerCase())).map(c=>c.id),[buyer]);
    assert.equal((await call(credit+"/customer","PUT",{customerId:buyer},seller)).status,200);
    assert.equal((await call(credit+"/payments","POST",{action:"terms",type:"installment",cost:"1000",initial:"250",months:3},seller)).status,201);
    assert.equal((await call(credit+"/payments","POST",{action:"receipt",amount:"250",method:"cash",date,key:randomUUID()},seller)).status,201);
    // The schedule needs a passport. The page is told so, and that the module is on.
    let schedule=(await call(credit+"/installments","GET",undefined,seller)).data;
    assert.deepEqual([schedule.has_passport,schedule.customers_enabled],[false,true]);
    const blocked=await call(credit+"/installments","POST",{action:"activate",months:3,firstDate:"2027-01-31"},seller);
    assert.equal(blocked.status,409);assert.match(blocked.data.error,/Pasport/);
    // The passport is added to the existing buyer, by the seller, and then the schedule is created.
    for(const passport of ["","AB12","ab 123456!","A".repeat(21)])assert.equal((await call(customers,"POST",{action:"passport",customerId:buyer,passport},seller)).status,400,passport);
    assert.equal((await call(customers,"POST",{action:"passport",customerId:buyer,passport:"AB1234567"},investor)).status,403);
    assert.equal((await call(customers,"POST",{action:"passport",customerId:randomUUID(),passport:"AB1234567"},seller)).status,404);
    const added=await call(customers,"POST",{action:"passport",customerId:buyer,passport:"ab1234567"},seller);
    assert.equal(added.status,200);assert.equal(added.data.customer.has_passport,true);
    assert.equal("passport" in added.data.customer,false);
    // It is stored encrypted and is never replaced.
    const stored=(await pool.query("SELECT passport_cipher FROM customers WHERE id=$1",[buyer])).rows[0].passport_cipher;
    assert.ok(stored&&!stored.includes("AB1234567"));
    const replace=await call(customers,"POST",{action:"passport",customerId:buyer,passport:"ZZ7654321"},seller);
    assert.equal(replace.status,409);assert.match(replace.data.error,/almashtirib bo‘lmaydi/);
    assert.equal((await pool.query("SELECT passport_cipher FROM customers WHERE id=$1",[buyer])).rows[0].passport_cipher,stored);
    schedule=(await call(credit+"/installments","GET",undefined,seller)).data;
    assert.equal(schedule.has_passport,true);
    assert.equal((await call(credit+"/installments","POST",{action:"activate",months:3,firstDate:"2027-01-31"},seller)).status,201);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM audit_events WHERE store_id=$1 AND action='customer_passport_added' AND entity_id=$2",[storeId,buyer])).rows[0].n,1);

    // 3. A new buyer for an instalment, created with the passport in one go.
    const direct=await order();
    const withPassport=await call(customers,"POST",{action:"create",name:"Xaridor Nasiya "+tag,phone:phone(),passport:"AC7654321"},seller);
    assert.equal(withPassport.status,201);assert.equal(withPassport.data.customer.has_passport,true);
    assert.equal((await call(direct+"/customer","PUT",{customerId:withPassport.data.customer.id},seller)).status,200);
    assert.equal((await call(direct+"/payments","POST",{action:"terms",type:"installment",cost:"1000",initial:"0",months:3},seller)).status,201);
    assert.equal((await call(direct+"/installments","POST",{action:"activate",months:3,firstDate:"2027-01-31"},seller)).status,201);
    // An order keeps its buyer: a second link is refused.
    assert.equal((await call(direct+"/customer","PUT",{customerId:buyer},seller)).status,409);
    assert.equal((await call(direct+"/customer","GET",undefined,investor)).status,403);
  }finally{await pool.end();}
});
