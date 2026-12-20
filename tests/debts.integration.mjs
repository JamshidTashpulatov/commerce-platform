import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes,randomUUID,createHash} from "node:crypto";
import pg from "pg";

// Runs against the disposable database used by staff-api.integration.mjs. It can also run alone.
const origin="http://127.0.0.1:3100";
const storeId="00000000-0000-4000-8000-000000000001";

test("an instalment sold «Qarzga» waits on the Qarzlar page, then its payments go to the investors assigned later",async()=>{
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
    const seller=await session("seller");const admin=await session("admin");
    const a=await session("investor");const b=await session("investor");
    const date=(await pool.query("SELECT ((now() AT TIME ZONE 'Asia/Tashkent')::date)::text AS d")).rows[0].d;
    const contribute=(investor,amount)=>call("/api/admin/investors","POST",{accountId:investor.id,type:"contribution",amount,key:randomUUID()},admin);

    async function newOrder(type="installment"){
      const product=randomUUID();const variant=randomUUID();
      await pool.query("INSERT INTO products(id,store_id,name,category,published) VALUES($1,$2,'Qarz fixture','Debt',false)",[product,storeId]);
      await pool.query("INSERT INTO variants(id,store_id,product_id,sku,color,price_uzs,quantity) VALUES($1,$2,$3,$4,'Oq',1475,2)",[variant,storeId,product,"DEBT-"+variant.slice(0,8)]);
      const order=await call("/api/admin/orders","POST",{variantId:variant,quantity:1,requestKey:randomUUID()},seller);
      assert.equal(order.status,201);
      const path="/api/admin/orders/"+order.data.id;
      // Cost 1250, initial 500, six months: six instalments of 155 (as in initial-return.integration.mjs).
      const terms=type==="installment"?{action:"terms",type:"installment",cost:"1250",initial:"500",months:6}:{action:"terms",type:"cash",total:"1475",initial:"0",cost:"1250"};
      assert.equal((await call(path+"/payments","POST",terms,seller)).status,201);
      const number=(await pool.query("SELECT number FROM orders WHERE id=$1",[order.data.id])).rows[0].number;
      return {id:order.data.id,path,number};
    }

    // Only an admin marks a debt, only on an instalment order; the debt shows on the order and the page.
    const cash=await newOrder("cash");
    assert.equal((await call(cash.path+"/funding","PATCH",{debt:true},admin)).status,409);
    const o=await newOrder();
    assert.equal((await call(o.path+"/funding","PATCH",{debt:true},seller)).status,403);
    assert.equal((await call(o.path+"/funding","GET",undefined,admin)).data.debt.available,true);
    assert.equal((await call(o.path+"/funding","PATCH",{debt:true},admin)).status,200);
    assert.equal((await call(o.path+"/funding","GET",undefined,admin)).data.debt.value,true);
    assert.equal((await call("/api/admin/debts","GET",undefined,seller)).status,403);

    // It is sold with no investors; the initial and a monthly payment wait undistributed.
    assert.equal((await call(o.path+"/payments","POST",{action:"receipt",amount:"500",method:"cash",date,key:randomUUID()},seller)).status,201);
    const customer=await call("/api/admin/customers","POST",{action:"create",name:"Qarzdor Mijoz",phone:"+99891"+String(Math.floor(Math.random()*1e7)).padStart(7,"0"),passport:"QZ"+String(Math.floor(Math.random()*1e7)).padStart(7,"0")},seller);
    assert.equal(customer.status,201);
    assert.equal((await call(o.path+"/customer","PUT",{customerId:customer.data.customer.id},seller)).status,200);
    assert.equal((await call(o.path+"/installments","POST",{action:"activate",months:6,firstDate:"2027-01-31"},seller)).status,201);
    const revision=(await call(o.path,"GET",undefined,seller)).data.order.revision;
    assert.equal((await call(o.path+"/sale","POST",{revision},seller)).status,200);
    const rows=(await call(o.path+"/installments","GET",undefined,seller)).data.schedule;
    const paid=await call(o.path+"/installments","POST",{action:"receipt",scheduleId:rows[0].id,amount:"155",date,method:"cash",key:randomUUID()},seller);
    assert.equal(paid.status,201,JSON.stringify(paid.data));
    const n=async(sql)=>(await pool.query(sql,[storeId,o.id])).rows[0].n;
    assert.equal(await n("SELECT count(*)::int AS n FROM investor_initial_returns WHERE store_id=$1 AND order_id=$2"),0);
    assert.equal(await n("SELECT count(*)::int AS n FROM investor_monthly_allocations WHERE store_id=$1 AND order_id=$2"),0);
    // Unmarking would strand the monthly payment, so it is refused now.
    assert.equal((await call(o.path+"/funding","PATCH",{debt:false},admin)).status,409);

    const page=await call("/api/admin/debts","GET",undefined,admin);
    assert.equal(page.status,200);
    const debt=page.data.debts.find(d=>d.order_id===o.id);
    assert.ok(debt);assert.equal(debt.cost_uzs,"1250");assert.equal(debt.waiting_uzs,"655");
    assert.equal(debt.sale_status,"sold");assert.ok(debt.name.startsWith("#"+o.number));assert.ok(debt.name.includes("Qarzdor Mijoz"));

    // Investors with too little free capital cannot take it.
    assert.equal((await contribute(a,"500")).status,201);
    assert.equal((await call(o.path+"/funding","PUT",{allocations:[{accountId:a.id,amount:"750"},{accountId:b.id,amount:"500"}]},admin)).status,409);
    // Later the investors have money: the debt is split, and the waiting payments are theirs.
    assert.equal((await contribute(b,"750")).status,201);
    const settled=await call(o.path+"/funding","PUT",{allocations:[{accountId:a.id,amount:"500"},{accountId:b.id,amount:"750"}]},admin);
    assert.equal(settled.status,200,JSON.stringify(settled.data));
    assert.equal(settled.data.settled,true);assert.equal(settled.data.warning,null);
    assert.equal(await n("SELECT sum(amount_uzs)::int AS n FROM investor_initial_returns WHERE store_id=$1 AND order_id=$2"),500);
    assert.equal(await n("SELECT sum(principal_uzs+profit_uzs)::int AS n FROM investor_monthly_allocations WHERE store_id=$1 AND order_id=$2"),155);
    assert.ok(!(await call("/api/admin/debts","GET",undefined,admin)).data.debts.some(d=>d.order_id===o.id));
    assert.equal((await call(o.path+"/funding","PATCH",{debt:true},admin)).status,409);
    // The next monthly payment posts at once, as for any funded order.
    const second=await call(o.path+"/installments","POST",{action:"receipt",scheduleId:rows[1].id,amount:"155",date,method:"cash",key:randomUUID()},seller);
    assert.equal(second.status,201,JSON.stringify(second.data));
    assert.equal(await n("SELECT sum(principal_uzs+profit_uzs)::int AS n FROM investor_monthly_allocations WHERE store_id=$1 AND order_id=$2"),310);

    // Overdue: an unpaid instalment past its date shows with the customer, the order and which payment.
    await pool.query("UPDATE installment_schedule SET due_date=(now() AT TIME ZONE 'Asia/Tashkent')::date-10 WHERE id=$1",[rows[2].id]);
    await pool.query("UPDATE installment_schedule SET due_date=(now() AT TIME ZONE 'Asia/Tashkent')::date-40 WHERE id=$1",[rows[0].id]);
    const overdue=(await call("/api/admin/debts","GET",undefined,admin)).data.overdue.filter(p=>p.order_id===o.id);
    assert.equal(overdue.length,1);// the first row is paid in full, so it is not overdue
    assert.equal(overdue[0].sequence_no,3);assert.equal(overdue[0].term_months,6);assert.equal(overdue[0].days_late,10);
    assert.equal(overdue[0].remaining_uzs,"155");assert.equal(overdue[0].customer_name,"Qarzdor Mijoz");
    assert.match(overdue[0].customer_phone,/^\+998 •••/);
  }finally{await pool.end();}
});
