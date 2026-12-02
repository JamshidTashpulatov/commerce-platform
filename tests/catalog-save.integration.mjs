import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes,randomUUID,createHash} from "node:crypto";
import pg from "pg";

// Runs against the disposable database used by staff-api.integration.mjs. It can also run alone.
const origin="http://127.0.0.1:3100";
const storeId="00000000-0000-4000-8000-000000000001";

test("the product page saves details, attributes, variants and stock in one request",async()=>{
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
    const details={name:"Save fixture "+tag,category:"Fixture",model:null,description:"",media:[],published:false};
    const state=async id=>{
      const d=(await call(api,"GET",undefined,admin)).data;
      const product=d.products.find(p=>p.id===id);
      const variants=d.variants.filter(v=>v.product_id===id);
      return {product,variants,by:(...values)=>variants.find(v=>values.every(x=>Object.values(v.option_values).includes(x)))};
    };
    const edit=v=>({id:v.id,revision:v.revision,sku:v.sku,price:v.price_uzs,active:v.active,imageUrl:v.image_url,quantity:v.quantity,expectedQuantity:v.quantity});

    // 1. A new product starts with one default variant: no attributes, a price and stock.
    const first={...details,action:"saveProduct",key:randomUUID(),optionGroups:[],variants:[{key:randomUUID(),sku:"SAVE-"+tag,price:"500",active:true,imageUrl:null,quantity:3,color:"Standart"}]};
    assert.equal((await call(api,"POST",first,seller)).status,403);
    const created=await call(api,"POST",first,admin);
    assert.equal(created.status,201,JSON.stringify(created.data));
    const id=created.data.id;
    // The same request again creates nothing.
    const again=await call(api,"POST",first,admin);
    assert.equal(again.status,200);assert.equal(again.data.repeated,true);assert.equal(again.data.id,id);
    let s=await state(id);
    assert.equal(s.variants.length,1);
    assert.deepEqual([s.variants[0].sku,s.variants[0].price_uzs,s.variants[0].quantity,s.variants[0].active,s.variants[0].option_values],["SAVE-"+tag,"500",3,true,{}]);
    assert.deepEqual((await pool.query("SELECT quantity_before,quantity_after,note FROM stock_adjustments WHERE variant_id=$1",[s.variants[0].id])).rows,[{quantity_before:0,quantity_after:3,note:"Mahsulot sahifasida o‘zgartirildi"}]);

    // 2. The first attributes: the default variant takes the first values, the other combinations are
    //    created in the same save, with their own price and stock; the product is published at once.
    const colour=group("Rang","Qora","Oq");const memory=group("Xotira","128","256");
    const base={...details,action:"saveProduct",id};
    const fresh=(optionValues,price,quantity,active=true)=>({key:randomUUID(),price,active,imageUrl:null,quantity,optionValues});
    const second=await call(api,"POST",{...base,revision:s.product.revision,published:true,optionGroups:[colour,memory],optionPlan:{},
      variants:[{...edit(s.variants[0]),price:"520",quantity:5},fresh({Rang:"Qora",Xotira:"256"},"620",2),fresh({Rang:"Oq",Xotira:"128"},"520",0,false)]},admin);
    assert.equal(second.status,200,JSON.stringify(second.data));
    s=await state(id);
    assert.equal(s.product.published,true);
    assert.deepEqual(s.variants.map(v=>[v.option_values.Rang,v.option_values.Xotira,v.price_uzs,v.quantity,v.active]).sort(),
      [["Oq","128","520",0,false],["Qora","128","520",5,true],["Qora","256","620",2,true]]);
    assert.equal(s.by("Qora","128").sku,"SAVE-"+tag);
    assert.match(s.by("Qora","256").sku,/^SAVE-FIXTURE-/);

    // 3. A new attribute on a product with variants (the reported case): each existing variant gets the
    //    chosen value, renames are carried, price and stock change in the same save.
    const contact=group("Aloqa turi","E-SIM","Dual SIM");const renamed=group("Rang","Qora","Kumush");
    const third=await call(api,"POST",{...base,revision:s.product.revision,published:true,optionGroups:[renamed,memory,contact],
      optionPlan:{renames:[{group:"Rang",values:[{from:"Oq",to:"Kumush"}]}],assign:{[s.by("Qora","256").id]:{"Aloqa turi":"Dual SIM"}}},
      variants:[{...edit(s.by("Qora","256")),price:"650",quantity:1},fresh({Rang:"Kumush",Xotira:"256","Aloqa turi":"E-SIM"},"640",4)]},admin);
    assert.equal(third.status,200,JSON.stringify(third.data));
    s=await state(id);
    assert.deepEqual(s.variants.map(v=>[...Object.values(v.option_values),v.price_uzs,v.quantity,v.active].join("/")).sort(),
      ["Kumush/128/E-SIM/520/0/false","Kumush/256/E-SIM/640/4/true","Qora/128/E-SIM/520/5/true","Qora/256/Dual SIM/650/1/true"]);
    assert.equal(s.by("Kumush","128").color,"Kumush");

    // 4. Refusals: nothing is applied when anything in the save is wrong.
    const before=JSON.stringify(await state(id));
    const attempt=async patch=>call(api,"POST",{...base,revision:s.product.revision,published:true,optionGroups:[renamed,memory,contact],optionPlan:{},variants:[],...patch},admin);
    // a combination that already exists
    let r=await attempt({variants:[fresh({Rang:"Qora",Xotira:"128","Aloqa turi":"E-SIM"},"500",0)]});
    assert.equal(r.status,409);assert.match(r.data.error,/Bu kombinatsiyali variant bor/);
    // a removed value still used by an active variant
    r=await attempt({optionGroups:[renamed,memory,group("Aloqa turi","E-SIM")]});
    assert.equal(r.status,409);assert.equal(r.data.problems[0].kind,"invalid");assert.deepEqual(r.data.problems[0].ids,[s.by("Qora","256").id]);
    // attributes removed while two active variants differ only by them (both would be just "Qora")
    r=await attempt({optionGroups:[renamed]});
    assert.equal(r.status,409);assert.equal(r.data.problems[0].kind,"clash");
    // stock that changed since the page was loaded, a variant that changed, a product that changed
    r=await attempt({variants:[{...edit(s.by("Qora","128")),quantity:9,expectedQuantity:4}]});
    assert.equal(r.status,409);assert.match(r.data.error,/Qoldiq o‘zgargan.*hozir 5 dona/);
    r=await attempt({variants:[{...edit(s.by("Qora","128")),revision:s.by("Qora","128").revision+1}]});
    assert.equal(r.status,409);assert.match(r.data.error,/Variant o‘zgargan/);
    r=await attempt({revision:s.product.revision-1});
    assert.equal(r.status,409);assert.match(r.data.error,/Mahsulot o‘zgargan/);
    // the same SKU twice, switching off the last active variant of a published product, malformed input
    r=await attempt({variants:[{...edit(s.by("Qora","128")),sku:s.by("Qora","256").sku}]});
    assert.equal(r.status,400);assert.match(r.data.error,/SKU ikki marta/);
    r=await attempt({variants:s.variants.filter(v=>v.active).map(v=>({...edit(v),active:false}))});
    assert.equal(r.status,409);assert.match(r.data.error,/kamida bitta faol variant kerak/);
    for(const patch of [{variants:[{...edit(s.by("Qora","128")),price:"0"}]},{variants:[{...edit(s.by("Qora","128")),quantity:-1}]},{media:["https://evil.example/x.png"]},{optionGroups:"x"},{name:""}])
      assert.equal((await attempt(patch)).status,400,JSON.stringify(patch).slice(0,60));
    assert.equal(JSON.stringify(await state(id)),before);

    // 5. Removing the value with the variant that uses it switched off in the same save. Nothing is deleted.
    const fifth=await attempt({optionGroups:[renamed,memory,group("Aloqa turi","E-SIM")],variants:[{...edit(s.by("Qora","256")),active:false}]});
    assert.equal(fifth.status,200,JSON.stringify(fifth.data));
    s=await state(id);
    assert.equal(s.variants.length,4);
    assert.deepEqual([s.by("Dual SIM").active,s.by("Dual SIM").option_values["Aloqa turi"]],[false,"Dual SIM"]);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM stock_adjustments a JOIN variants v ON v.id=a.variant_id WHERE v.product_id=$1",[id])).rows[0].n,5);
  }finally{await pool.end();}
});
