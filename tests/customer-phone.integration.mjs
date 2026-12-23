import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes,randomUUID,createHash} from "node:crypto";
import pg from "pg";

// Runs against the disposable database used by staff-api.integration.mjs. It can also run alone.
const origin="http://127.0.0.1:3100";
const storeId="00000000-0000-4000-8000-000000000001";

test("a customer can be saved without a phone and get one later",async()=>{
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
    const seller=await session("seller");const investor=await session("investor");
    const api="/api/admin/customers";
    const make=(body,auth=seller)=>call(api,"POST",{action:"create",...body},auth);
    const number=()=>"+1202562"+String(Math.floor(Math.random()*9000)+1000);

    // Two customers without a phone do not collide with each other.
    const first=await make({name:"Telefonsiz Birinchi",phone:""});const second=await make({name:"Telefonsiz Ikkinchi"});
    for(const made of [first,second]){assert.equal(made.status,201);assert.equal(made.data.customer.phone_masked,null);}
    const stored=(await pool.query("SELECT phone_cipher,phone_lookup FROM customers WHERE id=$1",[first.data.customer.id])).rows[0];
    assert.deepEqual(stored,{phone_cipher:null,phone_lookup:null});
    await assert.rejects(pool.query("UPDATE customers SET phone_cipher='v1.x.y.z' WHERE id=$1",[first.data.customer.id]),/customer_phone_pair/);

    // A wrong phone is refused rather than dropped, and a search still needs one.
    assert.equal((await make({name:"Noto‘g‘ri",phone:"123"})).status,400);
    assert.equal((await call(api,"POST",{action:"find",phone:""},seller)).status,400);

    // The list shows them with their rating.
    const list=await call(api+"/ratings","GET",undefined,seller);
    assert.equal(list.status,200);
    assert.equal(list.data.customers.find(c=>c.id===second.data.customer.id).phone_masked,null);

    // The phone is added once; it is unique and never replaced.
    const phone=number();
    const add=(id,value,auth=seller)=>call(api,"POST",{action:"phone",customerId:id,phone:value},auth);
    assert.equal((await add(first.data.customer.id,phone,investor)).status,403);
    assert.equal((await add(first.data.customer.id,"12")).status,400);
    const added=await add(first.data.customer.id,phone);
    assert.equal(added.status,200);assert.equal(added.data.customer.phone_masked,"+120 ••• •• "+phone.slice(-2));
    assert.equal((await call(api,"POST",{action:"find",phone},seller)).data.customer.id,first.data.customer.id);
    assert.equal((await add(first.data.customer.id,number())).status,409);
    assert.equal((await add(second.data.customer.id,phone)).status,409);
    assert.equal((await add(randomUUID(),number())).status,404);
    assert.equal((await make({name:"Takror",phone})).status,409);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM audit_events WHERE action='customer_phone_added' AND entity_id=$1",[first.data.customer.id])).rows[0].n,1);
  }finally{await pool.end();}
});
