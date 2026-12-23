import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes,randomUUID,createHash} from "node:crypto";
import pg from "pg";

// Runs against the disposable database used by staff-api.integration.mjs. It can also run alone.
const origin="http://127.0.0.1:3100";
const storeId="00000000-0000-4000-8000-000000000001";

test("profit is distributed automatically: funds, investors by tariff, founders",async()=>{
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
    const date=(await pool.query("SELECT ((now() AT TIME ZONE 'Asia/Tashkent')::date)::text AS d")).rows[0].d;
    const settings="/api/admin/settings/profit";const finance="/api/admin/finance/distribution";
    // This test owns the store's founders: start from none (a disposable database).
    await pool.query("DELETE FROM founders WHERE store_id=$1",[storeId]);
    const investor=async()=>{const i=await session("investor");assert.equal((await call("/api/admin/investors","POST",{accountId:i.id,type:"contribution",amount:"5000",key:randomUUID()},admin)).status,201);return i;};
    const tariff=(i,investorBps,auth=admin)=>call(settings,"PUT",{accountId:i.id,investorBps},auth);
    const azam=await investor(),rashid=await investor(),abror=await investor(),late=await investor();
    const founders=[];for(let n=0;n<8;n++)founders.push(await investor());

    // --- Settings: administrator only, validated; a founder keeps the whole of their own part. ---
    assert.equal((await tariff(azam,5000,seller)).status,403);
    assert.equal((await call(settings,"GET",undefined,seller)).status,403);
    for(const bad of [{investorBps:10001},{investorBps:-1},{investorBps:50.5},{investorBps:"50"},{},{founder:"yes"}])
      assert.equal((await call(settings,"PUT",{accountId:azam.id,...bad},admin)).status,400,JSON.stringify(bad));
    assert.equal((await call(settings,"PUT",{accountId:randomUUID(),investorBps:5000},admin)).status,404);
    assert.equal((await call(settings,"PUT",{accountId:seller.id,investorBps:5000},admin)).status,404);
    assert.equal((await tariff(azam,5000)).status,200);assert.equal((await tariff(rashid,8000)).status,200);assert.equal((await tariff(abror,7000)).status,200);
    for(const f of founders)assert.equal((await call(settings,"PUT",{accountId:f.id,founder:true},admin)).status,200);
    const seen=(await call(settings,"GET",undefined,admin)).data;
    assert.deepEqual(seen.funds,{ehson:500,buxgalteriya:500,seller:500});
    const row=id=>seen.investors.find(r=>r.account_id===id);
    assert.deepEqual([row(azam.id).investor_bps,row(azam.id).founder,row(founders[0].id).investor_bps,row(founders[0].id).founder,row(late.id).investor_bps],[5000,false,10000,true,null]);
    assert.deepEqual(seen.investors.slice(0,8).map(r=>r.account_id),founders.map(f=>f.id));

    // A cash sale: cost 1000, price 1400, funded as given. Returns the order id once paid and sold.
    async function cashSale(funding,{pay="1400",sell=true}={}){
      const product=randomUUID();const variant=randomUUID();
      await pool.query("INSERT INTO products(id,store_id,name,category,published) VALUES($1,$2,'Profit fixture','Allocation',false)",[product,storeId]);
      await pool.query("INSERT INTO variants(id,store_id,product_id,sku,color,price_uzs,quantity) VALUES($1,$2,$3,$4,'Oq',1400,1)",[variant,storeId,product,"PROFIT-"+variant.slice(0,8)]);
      const order=await call("/api/admin/orders","POST",{variantId:variant,quantity:1,requestKey:randomUUID()},seller);
      const path="/api/admin/orders/"+order.data.id;
      assert.equal((await call(path+"/payments","POST",{action:"terms",type:"cash",total:"1400",initial:"0",cost:"1000"},seller)).status,201);
      if(funding)assert.equal((await call(path+"/funding","PUT",{allocations:funding.map(([i,amount])=>({accountId:i.id,amount}))},admin)).status,200);
      if(pay)assert.equal((await call(path+"/payments","POST",{action:"receipt",amount:pay,method:"cash",date,key:randomUUID()},seller)).status,201);
      if(sell)assert.equal((await call(path+"/sale","POST",{revision:(await call(path,"GET",undefined,seller)).data.order.revision},seller)).status,200);
      return {id:order.data.id,path};
    }
    const ledger=async id=>{
      const rows=(await pool.query("SELECT beneficiary,account_id,SUM(amount_cents)::text AS cents FROM active_profit_ledger WHERE store_id=$1 AND order_id=$2 GROUP BY 1,2",[storeId,id])).rows;
      const of=(beneficiary,account=null)=>rows.find(r=>r.beneficiary===beneficiary&&r.account_id===(account?.id??null))?.cents??"0";
      return {of,funds:[of("ehson"),of("buxgalteriya"),of("seller")],founders:founders.map(f=>of("founder",f)),total:rows.reduce((n,r)=>n+BigInt(r.cents),0n)};
    };
    const summary=async i=>(await call("/api/investor/summary","GET",undefined,i)).data;

    // --- 1. The owner's example, one investor, at each tariff. Profit 400.00. ---
    for(const [who,own,each] of [[azam,"17000","2125"],[abror,"23800","1275"],[rashid,"27200","850"]]){
      const o=await cashSale([[who,"1000"]]);
      const l=await ledger(o.id);
      assert.deepEqual(l.funds,["2000","2000","2000"]);
      assert.equal(l.of("investor",who),own);
      assert.deepEqual(l.founders,Array(8).fill(each));
      assert.equal(l.total,40000n);
      // The cost came back to the investor in full.
      assert.deepEqual((await pool.query("SELECT returned_uzs::text AS r,outstanding_uzs::text AS o FROM investor_funding_balances WHERE store_id=$1 AND order_id=$2",[storeId,o.id])).rows,[{r:"1000",o:"0"}]);
    }
    assert.equal((await summary(azam)).received_profit_cents,"17000");
    assert.equal((await summary(azam)).company_share_cents,"0");
    // Each founder so far: 21.25 + 12.75 + 8.50 from the company share.
    assert.equal((await summary(founders[3])).company_share_cents,"4250");
    assert.equal((await summary(founders[3])).received_profit_cents,"0");

    // --- 2. Two investors: A 600 at 50/50, B 400 at 80/20. ---
    {
      const o=await cashSale([[azam,"600"],[rashid,"400"]]);const l=await ledger(o.id);
      assert.deepEqual([l.of("investor",azam),l.of("investor",rashid)],["10200","10880"]);
      assert.deepEqual(l.founders,Array(8).fill("1615"));assert.equal(l.total,40000n);
      const table=(await call(o.path+"/investors","GET",undefined,seller)).data;
      assert.deepEqual(table.distribution,{frozen:true,ehson_cents:"2000",buxgalteriya_cents:"2000",seller_cents:"2000",investors_cents:"21080",company_cents:"12920"});
      assert.deepEqual(table.investors.map(r=>[r.invested_uzs,r.investor_bps,r.profit_cents,r.outstanding_uzs]),[["600",5000,"10200","0"],["400",8000,"10880","0"]]);
    }

    // --- 3. A founder funds the product: keeps the whole 340.00, no company share. ---
    {
      const o=await cashSale([[founders[1],"1000"]]);const l=await ledger(o.id);
      assert.equal(l.of("investor",founders[1]),"34000");
      assert.deepEqual(l.founders,Array(8).fill("0"));assert.equal(l.total,40000n);
    }

    // --- 4. A cash sale paid in two parts: each part returns its share of the cost, totals as in example 1. ---
    {
      const o=await cashSale([[azam,"1000"]],{pay:"700"});
      // 700 of 1400: 500 principal, 200 profit.
      assert.deepEqual((await pool.query("SELECT principal_uzs::text AS p,profit_uzs::text AS f FROM cash_receipt_postings WHERE order_id=$1",[o.id])).rows,[{p:"500",f:"200"}]);
      let l=await ledger(o.id);assert.equal(l.total,20000n);assert.equal(l.of("investor",azam),"8500");
      const second=await call(o.path+"/payments","POST",{action:"receipt",amount:"700",method:"cash",date,key:randomUUID()},seller);
      assert.equal(second.status,201);
      l=await ledger(o.id);
      assert.deepEqual([l.funds,l.of("investor",azam),l.founders,l.total],[["2000","2000","2000"],"17000",Array(8).fill("2125"),40000n]);
      // The administrator reverses the second part: its principal and profit drop out of every balance.
      const receipts=(await call(o.path+"/payments","GET",undefined,admin)).data.receipts;
      assert.equal((await call(o.path+"/payments","POST",{action:"reverse",receiptId:receipts[0].id,reason:"Sinov: xato qayd"},seller)).status,403);
      assert.equal((await call(o.path+"/payments","POST",{action:"reverse",receiptId:receipts[0].id,reason:"Sinov: xato qayd"},admin)).status,201);
      l=await ledger(o.id);assert.equal(l.total,20000n);
      assert.deepEqual((await pool.query("SELECT returned_uzs::text AS r,outstanding_uzs::text AS o FROM investor_funding_balances WHERE store_id=$1 AND order_id=$2",[storeId,o.id])).rows,[{r:"500",o:"500"}]);
      // Paid again: the contract ends at exactly the same totals.
      assert.equal((await call(o.path+"/payments","POST",{action:"receipt",amount:"700",method:"cash",date,key:randomUUID()},seller)).status,201);
      l=await ledger(o.id);
      assert.deepEqual([l.of("investor",azam),l.founders,l.total],["17000",Array(8).fill("2125"),40000n]);
    }

    // --- 5. Instalments: cost 1000, initial 400, four months at 4%: markup 96, four payments of 174. ---
    {
      const product=randomUUID();const variant=randomUUID();
      await pool.query("INSERT INTO products(id,store_id,name,category,published) VALUES($1,$2,'Profit instalment fixture','Allocation',false)",[product,storeId]);
      await pool.query("INSERT INTO variants(id,store_id,product_id,sku,color,price_uzs,quantity) VALUES($1,$2,$3,$4,'Oq',1096,1)",[variant,storeId,product,"PROFIT-"+variant.slice(0,8)]);
      const order=await call("/api/admin/orders","POST",{variantId:variant,quantity:1,requestKey:randomUUID()},seller);
      const path="/api/admin/orders/"+order.data.id;
      assert.equal((await call(path+"/payments","POST",{action:"terms",type:"installment",cost:"1000",initial:"400",months:4},seller)).status,201);
      assert.equal((await call(path+"/payments","POST",{action:"receipt",amount:"400",method:"cash",date,key:randomUUID()},seller)).status,201);
      const customer=await call("/api/admin/customers","POST",{action:"create",name:"Profit Fixture",phone:"+1202563"+String(Math.floor(Math.random()*9000)+1000),passport:"PROFIT01"},seller);
      assert.equal((await call(path+"/customer","PUT",{customerId:customer.data.customer.id},seller)).status,200);
      assert.equal((await call(path+"/installments","POST",{action:"activate",months:4,firstDate:"2027-01-31"},seller)).status,201);
      assert.equal((await call(path+"/funding","PUT",{allocations:[{accountId:azam.id,amount:"1000"}]},admin)).status,200);
      assert.equal((await call(path+"/sale","POST",{revision:(await call(path,"GET",undefined,seller)).data.order.revision},seller)).status,200);
      const initial=(await call(path+"/capital-returns","GET",undefined,admin)).data.receipts[0];
      // Confirming the sale already returned the initial payment; confirming again only repeats it.
      assert.equal((await call(path+"/capital-returns","POST",{receiptId:initial.id},admin)).status,200);
      // The initial payment is principal only: nothing is distributed yet.
      assert.equal((await ledger(order.data.id)).total,0n);
      const rows=(await call(path+"/installments","GET",undefined,seller)).data.schedule;
      assert.deepEqual(rows.map(r=>r.amount_uzs),["174","174","174","174"]);
      const pay=row=>call(path+"/installments","POST",{action:"receipt",scheduleId:row.id,amount:row.amount_uzs,date,method:"cash",key:randomUUID()},seller);
      assert.equal((await pay(rows[0])).status,201);
      // First payment: 150 principal, 24 profit. 24.00: funds 1.20 each, A'zam 10.20, company 10.20 = 1.275 a founder.
      let l=await ledger(order.data.id);
      assert.deepEqual([l.funds,l.of("investor",azam),l.total],[["120","120","120"],"1020",2400n]);
      assert.deepEqual(l.founders,["128","128","128","128","127","127","127","127"]);
      for(const r of rows.slice(1))assert.equal((await pay(r)).status,201);
      // Settled: 96.00 in all, and the half cents have evened out.
      l=await ledger(order.data.id);
      assert.deepEqual([l.funds,l.of("investor",azam),l.founders,l.total],[["480","480","480"],"4080",Array(8).fill("510"),9600n]);
      assert.equal((await call(path+"/installments","GET",undefined,seller)).data.contract.status,"settled");
    }

    // --- 5b. A dollar carried into the next month brings no profit of its own. Recomputing must not touch the totals. ---
    {
      const product=randomUUID();const variant=randomUUID();
      await pool.query("INSERT INTO products(id,store_id,name,category,published) VALUES($1,$2,'Profit carry fixture','Allocation',false)",[product,storeId]);
      await pool.query("INSERT INTO variants(id,store_id,product_id,sku,color,price_uzs,quantity) VALUES($1,$2,$3,$4,'Oq',1096,1)",[variant,storeId,product,"PROFIT-"+variant.slice(0,8)]);
      const order=await call("/api/admin/orders","POST",{variantId:variant,quantity:1,requestKey:randomUUID()},seller);
      const path="/api/admin/orders/"+order.data.id;
      assert.equal((await call(path+"/payments","POST",{action:"terms",type:"installment",cost:"1000",initial:"400",months:4},seller)).status,201);
      assert.equal((await call(path+"/payments","POST",{action:"receipt",amount:"400",method:"cash",date,key:randomUUID()},seller)).status,201);
      const customer=await call("/api/admin/customers","POST",{action:"create",name:"Profit Carry",passport:"PROFIT02"},seller);
      assert.equal((await call(path+"/customer","PUT",{customerId:customer.data.customer.id},seller)).status,200);
      assert.equal((await call(path+"/installments","POST",{action:"activate",months:4,firstDate:"2027-01-31"},seller)).status,201);
      assert.equal((await call(path+"/funding","PUT",{allocations:[{accountId:azam.id,amount:"1000"}]},admin)).status,200);
      assert.equal((await call(path+"/sale","POST",{revision:(await call(path,"GET",undefined,seller)).data.order.revision},seller)).status,200);
      const rows=(await call(path+"/installments","GET",undefined,seller)).data.schedule;
      const pay=(row,amount)=>call(path+"/installments","POST",{action:"receipt",scheduleId:row.id,amount,date,method:"cash",key:randomUUID()},seller);
      assert.equal((await pay(rows[0],"175")).status,201);
      assert.equal((await pay(rows[1],"173")).status,201);
      const lines=async()=>(await pool.query("SELECT COUNT(*)::int AS n FROM profit_ledger WHERE store_id=$1 AND order_id=$2",[storeId,order.data.id])).rows[0].n;
      const before=await lines();
      assert.equal((await ledger(order.data.id)).total,4800n);
      assert.equal((await call(finance,"POST",{},admin)).status,200);
      assert.equal((await ledger(order.data.id)).total,4800n);
      assert.equal(await lines(),before);
    }

    // --- 6. Every sale ends up distributed: missing pieces keep it waiting, then it posts by itself. ---
    {
      // No tariff for this investor yet.
      const waiting=await cashSale([[late,"1000"]]);
      assert.equal((await ledger(waiting.id)).total,0n);
      let listed=(await call(finance,"GET",undefined,admin)).data.pending.find(p=>p.id===waiting.id);
      assert.match(listed.reason,/Tarif/);
      assert.equal((await tariff(late,6000)).status,200);
      let l=await ledger(waiting.id);
      assert.deepEqual([l.of("investor",late),l.founders,l.total],["20400",Array(8).fill("1700"),40000n]);
      assert.equal((await call(finance,"GET",undefined,admin)).data.pending.some(p=>p.id===waiting.id),false);
      // The tariff is frozen on that sale: a later change applies to later sales only.
      assert.equal((await tariff(late,9000)).status,200);
      assert.equal((await ledger(waiting.id)).of("investor",late),"20400");
      const later=await cashSale([[late,"1000"]]);
      assert.equal((await ledger(later.id)).of("investor",late),"30600");
      // Sold without investors: waits, and the administrator may assign them once after the sale.
      const unfunded=await cashSale(null);
      listed=(await call(finance,"GET",undefined,admin)).data.pending.find(p=>p.id===unfunded.id);
      assert.match(listed.reason,/Investorlar biriktirilmagan/);
      assert.equal((await call(unfunded.path+"/funding","PUT",{allocations:[{accountId:rashid.id,amount:"1000"}]},seller)).status,403);
      assert.equal((await call(unfunded.path+"/funding","PUT",{allocations:[{accountId:rashid.id,amount:"1000"}]},admin)).status,200);
      l=await ledger(unfunded.id);
      assert.deepEqual([l.of("investor",rashid),l.total],["27200",40000n]);
      assert.equal((await call(unfunded.path+"/funding","PUT",{allocations:[{accountId:azam.id,amount:"1000"}]},admin)).status,409);
      assert.equal((await call(unfunded.path+"/funding","PUT",{allocations:[]},admin)).status,409);
    }

    // --- 7. A sale at cost: the cost returns, nothing is distributed. ---
    {
      const product=randomUUID();const variant=randomUUID();
      await pool.query("INSERT INTO products(id,store_id,name,category,published) VALUES($1,$2,'Profit at cost fixture','Allocation',false)",[product,storeId]);
      await pool.query("INSERT INTO variants(id,store_id,product_id,sku,color,price_uzs,quantity) VALUES($1,$2,$3,$4,'Oq',1000,1)",[variant,storeId,product,"PROFIT-"+variant.slice(0,8)]);
      const order=await call("/api/admin/orders","POST",{variantId:variant,quantity:1,requestKey:randomUUID()},seller);
      const path="/api/admin/orders/"+order.data.id;
      assert.equal((await call(path+"/payments","POST",{action:"terms",type:"cash",total:"1000",initial:"0",cost:"1000"},seller)).status,201);
      assert.equal((await call(path+"/funding","PUT",{allocations:[{accountId:azam.id,amount:"1000"}]},admin)).status,200);
      assert.equal((await call(path+"/payments","POST",{action:"receipt",amount:"1000",method:"cash",date,key:randomUUID()},seller)).status,201);
      assert.equal((await call(path+"/sale","POST",{revision:(await call(path,"GET",undefined,seller)).data.order.revision},seller)).status,200);
      assert.equal((await ledger(order.data.id)).total,0n);
      assert.deepEqual((await pool.query("SELECT returned_uzs::text AS r FROM investor_funding_balances WHERE store_id=$1 AND order_id=$2",[storeId,order.data.id])).rows,[{r:"1000"}]);
    }

    // --- 8. Finance: totals with history, for the administrator only. Recomputing changes nothing. ---
    const before=(await call(finance,"GET",undefined,admin)).data;
    assert.equal((await call(finance,"GET",undefined,seller)).status,403);
    assert.equal((await call(finance,"GET",undefined,azam)).status,403);
    assert.equal((await call(finance,"POST",{},seller)).status,403);
    const mine=(await pool.query("SELECT beneficiary,SUM(amount_cents)::text AS cents FROM active_profit_ledger WHERE store_id=$1 GROUP BY 1",[storeId])).rows;
    const sum=k=>mine.find(r=>r.beneficiary===k)?.cents??"0";
    assert.deepEqual(before.totals,{ehson_cents:sum("ehson"),buxgalteriya_cents:sum("buxgalteriya"),seller_cents:sum("seller"),investors_cents:sum("investor"),company_cents:sum("founder")});
    assert.deepEqual(before.founders.map(f=>f.account_id),founders.map(f=>f.id));
    assert.equal(before.founders[1].own_cents,"34000");
    assert.ok(before.founders.every(f=>f.company_cents===before.founders[0].company_cents));
    assert.ok(before.history.length>=10&&["order_id","source","at","total_cents","ehson_cents","company_cents"].every(k=>k in before.history[0]));
    const again=await call(finance,"POST",{},admin);
    assert.equal(again.status,200);
    assert.deepEqual((await call(finance,"GET",undefined,admin)).data.totals,before.totals);
    // The investor's own report shows the same profit, by month, in cents.
    const activity=(await call("/api/investor/activity?from="+date+"&to="+date,"GET",undefined,azam)).data;
    assert.equal(activity.months.reduce((n,m)=>n+BigInt(m.received_profit_cents),0n).toString(),(await summary(azam)).received_profit_cents);
    assert.ok(activity.entries.some(e=>e.event_type==="received_profit"&&e.amount_cents==="17000"));
  }finally{await pool.end();}
});
