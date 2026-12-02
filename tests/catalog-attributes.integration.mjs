import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes,randomUUID,createHash} from "node:crypto";
import pg from "pg";

// Runs against the disposable database used by staff-api.integration.mjs. It can also run alone.
const origin="http://127.0.0.1:3100";
const storeId="00000000-0000-4000-8000-000000000001";

test("a product's attributes can be edited while it has variants",async()=>{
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
    const admin=await session("admin");const seller=await session("seller");
    const api="/api/admin/catalog";
    const group=(name,...labels)=>({name,affectsPrice:false,values:labels.map(label=>({label,imageUrl:null}))});
    const tag=randomUUID().slice(0,8).toUpperCase();
    const base={name:"Attribute fixture "+tag,category:"Fixture",description:"",imageUrl:null,published:false};
    const colour=group("Rang","Qora","Oq");
    const created=await call(api,"POST",{...base,action:"createProduct",optionGroups:[colour],key:randomUUID()},admin);
    assert.equal(created.status,201);
    const id=created.data.id;
    const addVariant=async(sku,optionValues,active=true)=>{
      const r=await call(api,"POST",{action:"createVariant",productId:id,sku:sku+"-"+tag,color:optionValues.Rang??"x",storage:"",price:"800",active,optionValues,key:randomUUID()},admin);
      assert.equal(r.status,201,JSON.stringify(r.data));return r.data.id;
    };
    const black=await addVariant("BLACK",{Rang:"Qora"});const white=await addVariant("WHITE",{Rang:"Oq"});
    const state=async()=>{
      const d=(await call(api,"GET",undefined,admin)).data;
      const product=d.products.find(p=>p.id===id);
      const variants=d.variants.filter(v=>v.product_id===id);
      return {product,variants,of:x=>variants.find(v=>v.id===x)};
    };
    const update=async(optionGroups,extra={},auth=admin)=>{
      const {product}=await state();
      return call(api,"POST",{...base,published:product.published,...extra,action:"updateProduct",id,revision:extra.revision??product.revision,optionGroups},auth);
    };
    const contact=group("Aloqa turi","E-SIM","Dual SIM");

    // 1. The reported case: a new attribute on a product that has variants. It saves, each variant takes
    //    the chosen value (the first one by default), and the missing combinations are created switched off.
    assert.equal((await update([colour,contact],{},seller)).status,403);
    const added=await update([colour,contact],{optionPlan:{assign:{[white]:{"Aloqa turi":"Dual SIM"}}},generate:{price:"900"}});
    assert.equal(added.status,200,JSON.stringify(added.data));
    let s=await state();
    assert.deepEqual(s.product.option_groups,[colour,contact]);
    assert.deepEqual(s.of(black).option_values,{Rang:"Qora","Aloqa turi":"E-SIM"});
    assert.deepEqual(s.of(white).option_values,{Rang:"Oq","Aloqa turi":"Dual SIM"});
    const generated=s.variants.filter(v=>v.id!==black&&v.id!==white);
    assert.deepEqual(generated.map(v=>[v.option_values.Rang,v.option_values["Aloqa turi"],v.active,v.price_uzs,v.quantity]).sort(),
      [["Oq","E-SIM",false,"900",0],["Qora","Dual SIM",false,"900",0]]);
    // Saving again creates nothing new: every combination exists.
    assert.equal((await update([colour,contact],{generate:{price:"900"}})).status,200);
    assert.equal((await state()).variants.length,4);

    // 2. A renamed value is carried to the variants that use it.
    const silver=group("Rang","Qora","Kumush");
    assert.equal((await update([silver,contact],{optionPlan:{renames:[{group:"Rang",values:[{from:"Oq",to:"Kumush"}]}]}})).status,200);
    s=await state();
    assert.deepEqual(s.of(white).option_values,{Rang:"Kumush","Aloqa turi":"Dual SIM"});
    assert.equal(s.of(white).color,"Kumush");
    assert.equal(s.variants.filter(v=>v.option_values.Rang==="Oq").length,0);

    // 3. A combination clash is refused with the variants named, and nothing changes.
    const blackDual=s.variants.find(v=>v.option_values.Rang==="Qora"&&v.option_values["Aloqa turi"]==="Dual SIM");
    const on=await call(api,"POST",{action:"updateVariant",id:blackDual.id,revision:blackDual.revision,sku:blackDual.sku,color:blackDual.color,storage:"",price:"900",active:true,optionValues:blackDual.option_values},admin);
    assert.equal(on.status,200,JSON.stringify(on.data));
    const before=await state();
    const clash=await update([silver]);
    assert.equal(clash.status,409);
    assert.equal(clash.data.problems[0].kind,"clash");
    assert.deepEqual(clash.data.problems[0].ids.sort(),[black,blackDual.id].sort());
    assert.match(clash.data.error,/Bir xil kombinatsiyali faol variantlar.*o‘chirib qo‘ying/);
    assert.deepEqual(await state().then(x=>[x.product.revision,x.product.option_groups]),[before.product.revision,before.product.option_groups]);

    // 4. A removed value in use: refused until the affected variants are switched off. They are kept, never deleted.
    const esimOnly=group("Aloqa turi","E-SIM");
    const refused=await update([silver,esimOnly]);
    assert.equal(refused.status,409);
    assert.equal(refused.data.problems[0].kind,"invalid");
    assert.deepEqual(refused.data.problems[0].ids.sort(),[white,blackDual.id].sort());
    assert.match(refused.data.error,/2 ta faol variantda olib tashlangan yoki yo‘q qiymat qoldi/);
    const removed=await update([silver,esimOnly],{optionPlan:{deactivate:[white,blackDual.id]}});
    assert.equal(removed.status,200,JSON.stringify(removed.data));
    s=await state();
    assert.equal(s.variants.length,4);
    assert.deepEqual([s.of(white).active,s.of(white).option_values],[false,{Rang:"Kumush","Aloqa turi":"Dual SIM"}]);
    assert.deepEqual([s.of(black).active,s.of(black).option_values],[true,{Rang:"Qora","Aloqa turi":"E-SIM"}]);

    // 5. A switched-off variant that no longer fits must get a valid, free combination before it is switched on again.
    const stale=s.of(white);
    const variantBody={action:"updateVariant",id:white,sku:stale.sku,color:"Kumush",storage:"",price:"800",active:true};
    assert.equal((await call(api,"POST",{...variantBody,revision:stale.revision,optionValues:stale.option_values},admin)).status,400);
    assert.equal((await call(api,"POST",{...variantBody,revision:stale.revision,optionValues:{Rang:"Qora","Aloqa turi":"E-SIM"}},admin)).status,409);
    // Kumush + E-SIM belongs to a generated, switched-off variant, so it is free among active ones.
    const fixed=await call(api,"POST",{...variantBody,revision:stale.revision,optionValues:{Rang:"Kumush","Aloqa turi":"E-SIM"}},admin);
    assert.equal(fixed.status,200,JSON.stringify(fixed.data));
    assert.deepEqual((await state()).of(white).option_values,{Rang:"Kumush","Aloqa turi":"E-SIM"});

    // 6. Revision conflict: someone else saved in between. Nothing is applied.
    s=await state();
    const conflict=await update([silver,esimOnly,group("Yangi","a")],{revision:s.product.revision-1});
    assert.equal(conflict.status,409);assert.match(conflict.data.error,/Mahsulot o‘zgargan/);
    assert.equal((await state()).product.option_groups.length,2);

    // 7. A published product cannot lose its last active variant through an attribute change.
    assert.equal((await update([silver,esimOnly],{published:true})).status,200);
    const last=await update([silver,esimOnly],{published:true,optionPlan:{deactivate:[black,white]}});
    assert.equal(last.status,409);assert.match(last.data.error,/Kamida bitta faol variant kerak/);
    assert.equal((await state()).of(black).active,true);

    // 8. Removing every attribute while two active variants remain is a clash; with one switched off it saves.
    assert.equal((await update([],{published:true})).status,200);
    s=await state();
    assert.ok(s.variants.every(v=>Object.keys(v.option_values).length===0));
    // Malformed plans are refused before anything is read.
    for(const optionPlan of [{deactivate:["x"]},{assign:{nope:{}}},{renames:[{group:""}]},"text"])
      assert.equal((await update([],{optionPlan})).status,400,JSON.stringify(optionPlan));
    assert.equal((await update([],{generate:{price:"0"}})).status,400);
  }finally{await pool.end();}
});
