import assert from "node:assert/strict";
import {createHash,randomBytes,randomUUID} from "node:crypto";
import test from "node:test";
import pg from "pg";

// Runs against the local disposable database only, like staff-api.integration.mjs.
const origin="http://127.0.0.1:3100";
test("home page tiles chosen by admins and popular products counted from page views", async () => {
 assert.equal(process.env.COMMERCE_TEST_MODE,"1");
 assert.equal(new URL(process.env.DATABASE_URL).hostname,"127.0.0.1");
 assert.equal(new URL(process.env.DATABASE_URL).pathname,"/commerce_test");
 const storeId=process.env.STORE_ID;
 const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});
 try{
  await pool.query("INSERT INTO stores(id,name) VALUES($1,'Isolated test store') ON CONFLICT DO NOTHING",[storeId]);
  async function session(role){
   const account=randomUUID(),token=randomBytes(32).toString("base64url");
   await pool.query("INSERT INTO accounts(id) VALUES($1)",[account]);
   await pool.query("INSERT INTO memberships(store_id,account_id,role) VALUES($1,$2,$3)",[storeId,account,role]);
   await pool.query("INSERT INTO sessions(token_hash,account_id,password_store_id,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",
    [createHash("sha256").update(token).digest("hex"),account,role==="admin"||role==="owner"?storeId:null]);
   return "__Host-store_session="+token;
  }
  const admin=await session("admin"),seller=await session("seller");
  async function call(path,method="GET",body,auth){
   const res=await fetch(origin+path,{method,headers:{...(auth?{Cookie:auth}:{}),...(body===undefined?{}:{"Content-Type":"application/json",Origin:origin})},...(body===undefined?{}:{body:JSON.stringify(body)})});
   return {status:res.status,data:await res.json().catch(()=>null)};
  }
  const tag=randomUUID().slice(0,6);
  const products=[];
  for(const [i,name] of ["Alfa","Beta","Gamma","Delta","Epsilon"].entries()){
   const id=randomUUID();products.push({id,name:`Home ${name} ${tag}`});
   await pool.query("INSERT INTO products(id,store_id,name,category,published) VALUES($1,$2,$3,$4,true)",[id,storeId,`Home ${name} ${tag}`,"Home test "+tag]);
   await pool.query("INSERT INTO variants(store_id,product_id,sku,color,price_uzs,quantity) VALUES($1,$2,$3,'Oq',$4,1)",[storeId,id,"HOME-"+tag+"-"+i,100+i]);
  }
  const hidden=randomUUID();
  await pool.query("INSERT INTO products(id,store_id,name,category,published) VALUES($1,$2,$3,'Home test',false)",[hidden,storeId,"Home hidden "+tag]);
  await pool.query("INSERT INTO variants(store_id,product_id,sku,color,price_uzs,quantity) VALUES($1,$2,$3,'Oq',100,1)",[storeId,hidden,"HOME-H-"+tag]);
  const [a,b,c,d,e]=products;

  // Tile choice: admins only, at most four distinct published products, revision checked.
  assert.equal((await call("/api/admin/home","GET",undefined,seller)).status,403);
  assert.equal((await call("/api/admin/home","POST",{productIds:[a.id],revision:null},seller)).status,403);
  const before=(await call("/api/admin/home","GET",undefined,admin)).data;
  assert.equal(before.preview.length,4);
  assert.ok(before.preview.every(t=>t.source==="auto"));
  assert.equal((await call("/api/admin/home","POST",{productIds:[a.id,hidden],revision:before.revision},admin)).status,400);
  assert.equal((await call("/api/admin/home","POST",{productIds:[a.id,b.id,c.id,d.id,e.id],revision:before.revision},admin)).status,400);
  assert.equal((await call("/api/admin/home","POST",{productIds:[a.id,a.id],revision:before.revision},admin)).status,400);
  const saved=await call("/api/admin/home","POST",{productIds:[c.id,a.id],revision:before.revision},admin);
  assert.equal(saved.status,200);
  assert.equal((await call("/api/admin/home","POST",{productIds:[b.id],revision:before.revision},admin)).status,409);
  const after=(await call("/api/admin/home","GET",undefined,admin)).data;
  assert.deepEqual(after.selection,[c.id,a.id]);
  assert.deepEqual(after.preview.slice(0,2).map(t=>[t.id,t.source]),[[c.id,"chosen"],[a.id,"chosen"]]);
  assert.equal(after.preview.length,4);
  assert.ok(after.preview.slice(2).every(t=>t.source==="auto"&&t.id!==c.id&&t.id!==a.id));
  const audit=await pool.query("SELECT count(*)::int AS n FROM audit_events WHERE store_id=$1 AND action='home_featured_saved'",[storeId]);
  assert.ok(audit.rows[0].n>=1);
  let home=await (await fetch(origin+"/")).text();
  assert.ok(home.indexOf(c.name)>0&&home.indexOf(c.name)<home.indexOf(a.name),"chosen tiles shown in order");

  // A chosen product that is unpublished later is replaced automatically, and the admin is told.
  await pool.query("UPDATE products SET published=false WHERE id=$1",[c.id]);
  const gap=(await call("/api/admin/home","GET",undefined,admin)).data;
  assert.deepEqual(gap.missing.map(m=>m.id),[c.id]);
  assert.equal(gap.preview.length,4);
  assert.equal(gap.preview[0].id,a.id);
  assert.ok(!gap.preview.some(t=>t.id===c.id));
  home=await (await fetch(origin+"/")).text();
  assert.ok(!home.includes(c.name));
  await pool.query("UPDATE products SET published=true WHERE id=$1",[c.id]);

  // Views: once per visitor, product and day; bots, staff and unpublished products are not counted.
  const ua="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
  const view=(productId,{address="10.9.0.1",agent=ua,cookie}={})=>fetch(origin+"/api/views",{method:"POST",
   headers:{Origin:origin,"Content-Type":"application/json","X-Forwarded-For":address,"User-Agent":agent,...(cookie?{Cookie:cookie}:{})},body:JSON.stringify({productId})});
  const count=async id=>(await pool.query("SELECT count(*)::int AS n FROM product_views WHERE store_id=$1 AND product_id=$2",[storeId,id])).rows[0].n;
  for(let i=0;i<3;i++)assert.equal((await view(d.id)).status,204);
  assert.equal(await count(d.id),1,"the same visitor counts once a day");
  await view(d.id,{address:"10.9.0.2"});
  await view(d.id,{agent:ua.replace("18.0","17.6")});
  assert.equal(await count(d.id),3,"other visitors count");
  await view(e.id,{agent:"Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"});
  await view(e.id,{agent:"curl/8.7.1"});
  await view(e.id,{cookie:admin});
  await view(e.id,{cookie:seller,address:"10.9.0.3"});
  await view(hidden,{address:"10.9.0.4"});
  assert.equal(await count(e.id),0,"bots and staff are skipped");
  assert.equal(await count(hidden),0,"unpublished products are not counted");
  assert.equal((await fetch(origin+"/api/views",{method:"POST",headers:{Origin:"https://evil.example","Content-Type":"application/json","User-Agent":ua},body:JSON.stringify({productId:e.id})})).status,204);
  assert.equal(await count(e.id),0,"cross-origin posts are ignored");
  const hashes=(await pool.query("SELECT visitor_hash FROM product_views WHERE product_id=$1",[d.id])).rows.map(r=>r.visitor_hash);
  assert.ok(hashes.every(h=>/^[0-9a-f]{64}$/.test(h)&&!h.includes("10.9")),"no raw address is stored");

  // Ranking: most viewed first once there are enough views in the window.
  const day=(await pool.query("SELECT day FROM product_views WHERE product_id=$1 LIMIT 1",[d.id])).rows[0].day;
  const add=async(id,n,daysAgo=0)=>{for(let i=0;i<n;i++)await pool.query("INSERT INTO product_views(store_id,product_id,day,visitor_hash) VALUES($1,$2,$3::date-$4::int,$5)",[storeId,id,day,daysAgo,randomBytes(32).toString("hex")]);};
  await add(b.id,25);await add(e.id,12);await add(a.id,40,45);
  home=await (await fetch(origin+"/")).text();
  // The shelf streams in through a Suspense boundary, so the page holds its title in the RSC
  // payload and the other shelves' markup in whatever order they finished. Read only the
  // rendered list (raw quotes never occur inside the escaped RSC payload).
  const start=home.indexOf('aria-label="Mashhur mahsulotlar"');
  assert.ok(start>0,"popular shelf rendered");
  const ends=[home.indexOf("<script",start),home.indexOf('<div hidden id="S:',start)].filter(i=>i>0);
  const shelf=home.slice(start,ends.length?Math.min(...ends):undefined);
  assert.ok(shelf.indexOf(b.name)>0&&shelf.indexOf(b.name)<shelf.indexOf(e.name)&&shelf.indexOf(e.name)<shelf.indexOf(d.name),"ranked by views in the window");
  const views=(await call("/api/admin/catalog","GET",undefined,admin)).data.views;
  assert.equal(views[b.id],25);assert.equal(views[d.id],3);assert.equal(views[a.id]??0,0,"views older than the window are not counted");
  assert.ok(!home.includes(">25<")&&!/ko‘rilgan\s*\d/i.test(home),"view counts are not shown publicly");
 }finally{await pool.end();}
});
