import {NextResponse} from "next/server";
import {database,configuredStoreId} from "../../../../lib/server/db";
import {requireStoreRole} from "../../../../lib/server/auth";
import {isUuid,sameOrigin,smallJson,privateHeaders} from "../../../../lib/server/http";
import {validGroups,validSelection,canonicalGroups,type OptionGroup} from "../../../../lib/catalog-options";
import {approvedImageUrl,localMediaId} from "../../../../lib/server/catalog-media";
import {planOptionChange,planProblemText,missingCombinations,selectionKey,type OptionPlan} from "../../../../lib/catalog-option-plan";
import {randomUUID} from "node:crypto";
import {parseSave,saveProduct} from "../../../../lib/server/catalog-save";
import {POPULAR_WINDOW_DAYS,storeDay} from "../../../../lib/server/home";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:privateHeaders});
const str=(v:unknown,min:number,max:number):v is string=>typeof v==="string"&&v.trim().length>=min&&v.trim().length<=max;
const label=(v:unknown):v is string=>typeof v==="string"&&v.length>0&&v.length<=80;
// The plan only names things; every name is checked against the stored and the new attributes when it is applied.
function validPlan(raw:unknown):raw is OptionPlan{
 if(raw===undefined)return true;
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return false;
 const p=raw as Record<string,unknown>;
 if(p.renames!==undefined&&!(Array.isArray(p.renames)&&p.renames.length<=8&&p.renames.every(r=>r&&typeof r==="object"&&label(r.group)&&(r.to===undefined||label(r.to))&&(r.values===undefined||(Array.isArray(r.values)&&r.values.length<=30&&r.values.every((x:unknown)=>!!x&&typeof x==="object"&&label((x as {from:unknown}).from)&&label((x as {to:unknown}).to)))))))return false;
 if(p.deactivate!==undefined&&!(Array.isArray(p.deactivate)&&p.deactivate.length<=1000&&p.deactivate.every(isUuid)))return false;
 if(p.assign!==undefined){
  if(!p.assign||typeof p.assign!=="object"||Array.isArray(p.assign))return false;
  const entries=Object.entries(p.assign as Record<string,unknown>);
  if(entries.length>1000||!entries.every(([id,v])=>isUuid(id)&&!!v&&typeof v==="object"&&!Array.isArray(v)&&Object.entries(v as Record<string,unknown>).every(([g,x])=>label(g)&&label(x))))return false;
 }
 return true;
}
const revision=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0&&v<2147483647;
export async function GET(){
 try{
 const store=configuredStoreId();if(!await requireStoreRole(store,["owner","admin"]))return reply({error:"Ruxsat yo‘q"},403);
 const c=await database().connect();
 try{
 await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
 const p=await c.query("SELECT id,name,category,model,description,position,body,specs,image_url,media,published,revision,option_groups FROM products WHERE store_id=$1 ORDER BY name,id LIMIT 201",[store]);
 const v=await c.query("SELECT id,product_id,sku,color,storage_label,price_uzs::text,quantity,active,revision,option_values,image_url FROM variants WHERE store_id=$1 AND product_id=ANY($2::uuid[]) ORDER BY product_id,sku LIMIT 1001",[store,p.rows.slice(0,200).map(r=>r.id)]);
 // Product page views over the popularity window: shown to staff only, never on the public site.
 const views=await c.query("SELECT product_id,count(*)::int AS views FROM product_views WHERE store_id=$1 AND day>$2::date-$3::int GROUP BY product_id",[store,storeDay(),POPULAR_WINDOW_DAYS]);
 await c.query("COMMIT");return reply({products:p.rows.slice(0,200),variants:v.rows.slice(0,1000),views:Object.fromEntries(views.rows.map(r=>[r.product_id,r.views])),viewWindowDays:POPULAR_WINDOW_DAYS,truncated:p.rows.length>200||v.rows.length>1000,enabled:process.env.CATALOG_ADMIN_ENABLED==="true"});
 }catch{await c.query("ROLLBACK");return reply({error:"Katalogni yuklab bo‘lmadi"},503);}finally{c.release();}
 }catch{return reply({error:"Xizmat vaqtincha ishlamayapti"},503);}
}
export async function POST(request:Request){
 if(!sameOrigin(request))return reply({error:"Ruxsat yo‘q"},403);
 const b=await smallJson(request);if(!b)return reply({error:"Ma’lumotlarni tekshiring"},400);
 const action=b.action;
 if(action==="saveProduct"){
  // The product page saves everything at once: details, pictures, attributes, variants and stock.
  const input=parseSave(b);if(!input)return reply({error:"Mahsulot ma’lumotlarini tekshiring"},400);
  try{
   const store=configuredStoreId();const actor=await requireStoreRole(store,["owner","admin"]);if(!actor)return reply({error:"Ruxsat yo‘q"},403);
   if(process.env.CATALOG_ADMIN_ENABLED!=="true")return reply({error:"Katalog tahriri hali yoqilmagan"},503);
   const c=await database().connect();
   try{
    await c.query("BEGIN");
    const result=await saveProduct(c,store,actor.account_id,input);
    if(!result.ok){await c.query("ROLLBACK");return reply({error:result.error,problems:result.problems},result.status);}
    await c.query(result.repeated?"ROLLBACK":"COMMIT");
    return reply({id:result.id,repeated:result.repeated},result.created?201:200);
   }catch{await c.query("ROLLBACK");return reply({error:"Mahsulotni saqlab bo‘lmadi"},503);}finally{c.release();}
  }catch{return reply({error:"Xizmat vaqtincha ishlamayapti"},503);}
 }
 if(action!=="createProduct"&&action!=="updateProduct"&&action!=="createVariant"&&action!=="updateVariant")return reply({error:"Noma’lum amal"},400);
 const product=action==="createProduct"||action==="updateProduct";
 const create=action==="createProduct"||action==="createVariant";
 if(create?!isUuid(b.key):!isUuid(b.id)||!revision(b.revision))return reply({error:"So‘rov ma’lumotlarini tekshiring"},400);
 if(product){
 if(!str(b.name,1,120)||!str(b.category,1,80)||(b.model!==undefined&&b.model!==null&&!str(b.model,0,80))||!str(b.description,0,3000)||typeof b.published!=="boolean"||(b.imageUrl!==null&&(typeof b.imageUrl!=="string"||!approvedImageUrl(b.imageUrl))))return reply({error:"Mahsulot ma’lumotlarini yoki tasdiqlangan rasm manzilini tekshiring"},400);
 if(b.optionGroups!==undefined&&!validGroups(b.optionGroups,approvedImageUrl))return reply({error:"Xususiyatlar va qiymatlarni tekshiring"},400);
 if(create&&b.published)return reply({error:"Avval qoralama yarating va variant qo‘shing"},400);
 }
 // Optional on a product update: create the combinations no variant has yet, at this price.
 const wanted=(b.generate&&typeof b.generate==="object"?(b.generate as {price?:unknown}).price:undefined);
 const generatePrice=typeof wanted==="string"&&/^[1-9][0-9]{0,8}$/.test(wanted)?wanted:null;
 if(product){
 if(!validPlan(b.optionPlan)||(b.generate!==undefined&&generatePrice===null))return reply({error:"Variantlar bo‘yicha tanlovni tekshiring"},400);
 }else if((create&&!isUuid(b.productId))||!str(b.sku,1,80)||!str(b.color,1,80)||!str(b.storage,0,80)||typeof b.price!=="string"||!/^[1-9][0-9]{0,8}$/.test(b.price)||typeof b.active!=="boolean")return reply({error:"Variant ma’lumotlarini tekshiring"},400);
 if(!product&&b.imageUrl!==undefined&&b.imageUrl!==null&&(typeof b.imageUrl!=="string"||!approvedImageUrl(b.imageUrl)))return reply({error:"Variant rasmi tasdiqlangan manbadan bo‘lishi kerak"},400);
 try{
 const store=configuredStoreId();const actor=await requireStoreRole(store,["owner","admin"]);if(!actor)return reply({error:"Ruxsat yo‘q"},403);
 if(process.env.CATALOG_ADMIN_ENABLED!=="true")return reply({error:"Katalog tahriri hali yoqilmagan"},503);
 const c=await database().connect();
 try{
 await c.query("BEGIN");
 const fail=async(error:string,status=409)=>{await c.query("ROLLBACK");return reply({error},status);};
 const repeat=async(id:string)=>{await c.query("ROLLBACK");return reply({id,repeated:true});};
 const refs=[...(typeof b.imageUrl==="string"?[b.imageUrl]:[]),...(Array.isArray(b.optionGroups)?(b.optionGroups as OptionGroup[]).flatMap(g=>g.values.map(v=>v.imageUrl).filter((v):v is string=>typeof v==="string")):[])];
 const localIds=[...new Set(refs.map(localMediaId).filter((v):v is string=>v!==null))];
 if(localIds.length){const media=await c.query("SELECT id FROM catalog_media WHERE store_id=$1 AND id=ANY($2::uuid[])",[store,localIds]);if(media.rowCount!==localIds.length)return await fail("Rasm ushbu katalogda topilmadi",400);}
 let id:string;
 if(product){
 const name=String(b.name).trim(),category=String(b.category).trim(),description=String(b.description).trim();
 // An empty model means "derive it from the name"; undefined on update keeps the stored one.
 const model=typeof b.model==="string"&&b.model.trim()?b.model.trim():null;
 if(create){
 const groups=b.optionGroups??[];
 const r=await c.query("INSERT INTO products(store_id,name,category,description,image_url,published,request_key,option_groups,model) VALUES($1,$2,$3,$4,$5,false,$6,$7::jsonb,$8) ON CONFLICT(store_id,request_key) DO NOTHING RETURNING id",[store,name,category,description,b.imageUrl,b.key,JSON.stringify(groups),model]);
 if(!r.rowCount){const d=(await c.query("SELECT id,name,category,model,description,image_url,option_groups FROM products WHERE store_id=$1 AND request_key=$2",[store,b.key])).rows[0];return d&&d.name===name&&d.category===category&&d.model===model&&d.description===description&&d.image_url===b.imageUrl&&canonicalGroups(d.option_groups)===canonicalGroups(groups as OptionGroup[])?await repeat(d.id):await fail("So‘rov kaliti band");}id=r.rows[0].id;
 }else{
 const lock=await c.query("SELECT revision,option_groups,model FROM products WHERE store_id=$1 AND id=$2 FOR UPDATE",[store,b.id]);
 if(!lock.rowCount)return await fail("Mahsulot topilmadi",404);
 if(lock.rows[0].revision!==b.revision)return await fail("Mahsulot o‘zgargan. Yangilang.");
 const groups=(b.optionGroups??lock.rows[0].option_groups) as OptionGroup[];
 // Attributes may change while variants exist. The whole result is validated here: every active variant
 // has exactly one value per attribute and no two active variants share a combination.
 const existing=await c.query("SELECT id,sku,active,option_values,price_uzs::text FROM variants WHERE store_id=$1 AND product_id=$2 ORDER BY sku,id FOR UPDATE",[store,b.id]);
 const plan=planOptionChange(groups,existing.rows,(b.optionPlan??{}) as OptionPlan);
 if(plan.problems.length){await c.query("ROLLBACK");return reply({error:plan.problems.map(planProblemText).join(" "),problems:plan.problems},409);}
 const has=(name:string)=>groups.some(g=>g.name===name);
 for(const v of plan.variants.filter(v=>v.deactivated))await c.query("UPDATE variants SET active=false,revision=revision+1 WHERE store_id=$1 AND id=$2",[store,v.id]);
 // Two passes, so renames that swap values never meet the one-combination-per-active-variant index halfway.
 const moved=plan.variants.filter(v=>v.changed);
 for(const v of moved)await c.query("UPDATE variants SET option_values=jsonb_build_object('__moving',id::text) WHERE store_id=$1 AND id=$2",[store,v.id]);
 for(const v of moved)await c.query("UPDATE variants SET option_values=$3::jsonb,color=COALESCE($4,color),storage_label=CASE WHEN $5::boolean THEN $6 ELSE storage_label END,revision=revision+1 WHERE store_id=$1 AND id=$2",
  [store,v.id,JSON.stringify(v.selection),has("Rang")?v.selection["Rang"]??null:null,has("Xotira"),v.selection["Xotira"]??null]);
 if(generatePrice){
  // Missing combinations become new variants: switched off, no stock, the given price.
  let missing;try{missing=missingCombinations(groups,plan.variants.filter(v=>v.valid).map(v=>v.selection));}catch{return await fail("Kombinatsiyalar juda ko‘p (200 tadan ortiq). Qiymatlarni kamaytiring yoki variantlarni qo‘lda qo‘shing.",400);}
  const base=(String(name).toUpperCase().replace(/[^A-Z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,24)||"SKU");
  for(const selection of missing){
   const sku=base+"-"+randomUUID().slice(0,8).toUpperCase();
   await c.query("INSERT INTO variants(store_id,product_id,sku,color,storage_label,price_uzs,active,quantity,request_key,option_values) VALUES($1,$2,$3,$4,$5,$6,false,0,$7,$8::jsonb)",
    [store,b.id,sku,selection["Rang"]??Object.values(selection)[0]??"—",selection["Xotira"]??null,generatePrice,randomUUID(),JSON.stringify(selection)]);
  }
 }
 if(b.published){const v=await c.query("SELECT 1 FROM variants WHERE store_id=$1 AND product_id=$2 AND active=true LIMIT 1",[store,b.id]);if(!v.rowCount)return await fail("Kamida bitta faol variant kerak. Avval variantni yoqing yoki mahsulotni qoralamaga o‘tkazing.");}
 const r=await c.query("UPDATE products SET name=$3,category=$4,description=$5,image_url=$6,published=$7,option_groups=$8::jsonb,model=$9,revision=revision+1 WHERE store_id=$1 AND id=$2 RETURNING id",[store,b.id,name,category,description,b.imageUrl,b.published,JSON.stringify(groups),b.model===undefined?lock.rows[0].model:model]);id=r.rows[0].id;
 }
 }else{
 const sku=String(b.sku).trim(),color=String(b.color).trim(),storage=String(b.storage).trim()||null;
 const productId=create?b.productId:(await c.query("SELECT product_id FROM variants WHERE store_id=$1 AND id=$2",[store,b.id])).rows[0]?.product_id;
 if(!productId)return await fail("Variant topilmadi",404);
 const lock=await c.query("SELECT published,option_groups FROM products WHERE store_id=$1 AND id=$2 FOR UPDATE",[store,productId]);if(!lock.rowCount)return await fail("Mahsulot topilmadi",404);
 const groups=lock.rows[0].option_groups as OptionGroup[];
 const selection=(b.optionValues&&typeof b.optionValues==="object"&&!Array.isArray(b.optionValues)?b.optionValues:{}) as Record<string,string>;
 const key=selectionKey(groups,selection);
 if(create){
 if(!validSelection(groups,selection))return await fail("Variant barcha xususiyatlar qiymatiga ega bo‘lishi kerak",400);
 const d=(await c.query("SELECT id,product_id,sku,color,storage_label,price_uzs::text,active,option_values,image_url FROM variants WHERE store_id=$1 AND request_key=$2",[store,b.key])).rows[0];
 if(d)return d.product_id===String(productId).toLowerCase()&&d.sku===sku&&d.color===color&&d.storage_label===storage&&d.price_uzs===b.price&&d.active===b.active&&validSelection(groups,d.option_values)&&Object.entries(selection).every(([k,v])=>d.option_values[k]===v)&&d.image_url===(b.imageUrl??null)?await repeat(d.id):await fail("So‘rov kaliti band");
 if(groups.length){const taken=await c.query("SELECT option_values FROM variants WHERE store_id=$1 AND product_id=$2",[store,productId]);if(taken.rows.some(x=>validSelection(groups,x.option_values)&&selectionKey(groups,x.option_values)===key))return await fail("Bu kombinatsiyali variant bor. Uni ro‘yxatdan topib tahrirlang.");}
 const r=await c.query("INSERT INTO variants(store_id,product_id,sku,color,storage_label,price_uzs,active,quantity,request_key,option_values,image_url) VALUES($1,$2,$3,$4,$5,$6,$7,0,$8,$9::jsonb,$10) ON CONFLICT DO NOTHING RETURNING id",[store,productId,sku,color,storage,b.price,b.active,b.key,JSON.stringify(selection),b.imageUrl??null]);if(!r.rowCount)return await fail("SKU yoki xususiyatlar kombinatsiyasi band");id=r.rows[0].id;
 }else{
 const v=await c.query("SELECT revision,option_values,image_url FROM variants WHERE store_id=$1 AND id=$2 FOR UPDATE",[store,b.id]);if(!v.rowCount||v.rows[0].revision!==b.revision)return await fail("Variant o‘zgargan. Yangilang.");
 const stored=v.rows[0].option_values as Record<string,string>;
 const storedValid=validSelection(groups,stored);
 const unchanged=Object.keys(selection).length===Object.keys(stored).length&&Object.entries(selection).every(([k,val])=>stored[k]===val);
 // A variant that fits the attributes keeps its combination. One that was switched off because it
 // no longer fits may be given a new combination, and must have one before it is switched on again.
 if(storedValid&&!unchanged)return await fail("Mavjud SKU kombinatsiyasini o‘zgartirib bo‘lmaydi. Yangi variant yarating.");
 if(!storedValid&&(b.active||!unchanged)&&!validSelection(groups,selection))return await fail("Bu variant hozirgi xususiyatlarga mos emas. Yoqishdan oldin har bir xususiyat uchun qiymat tanlang.",400);
 const nextSelection=!storedValid&&validSelection(groups,selection)?selection:stored;
 if(b.active&&groups.length){const clash=await c.query("SELECT sku FROM variants WHERE store_id=$1 AND product_id=$2 AND id<>$3 AND active=true AND option_values=$4::jsonb LIMIT 1",[store,productId,b.id,JSON.stringify(nextSelection)]);if(clash.rowCount)return await fail(`Bu kombinatsiyali faol variant bor (${clash.rows[0].sku}).`);}
 if(b.active===false&&lock.rows[0].published){const other=await c.query("SELECT 1 FROM variants WHERE store_id=$1 AND product_id=$2 AND id<>$3 AND active=true LIMIT 1",[store,productId,b.id]);if(!other.rowCount)return await fail("Avval mahsulotni katalogdan yashiring");}
 const duplicate=await c.query("SELECT 1 FROM variants WHERE store_id=$1 AND sku=$2 AND id<>$3",[store,sku,b.id]);if(duplicate.rowCount)return await fail("SKU band");
 const r=await c.query("UPDATE variants SET sku=$3,color=$4,storage_label=$5,price_uzs=$6,active=$7,image_url=$8,option_values=$9::jsonb,revision=revision+1 WHERE store_id=$1 AND id=$2 RETURNING id",[store,b.id,sku,color,storage,b.price,b.active,b.imageUrl===undefined?v.rows[0].image_url:b.imageUrl,JSON.stringify(nextSelection)]);id=r.rows[0].id;
 }
 }
 await c.query("INSERT INTO audit_events(store_id,actor_id,action,entity_type,entity_id) VALUES($1,$2,$3,$4,$5)",[store,actor.account_id,"catalog_"+action,product?"product":"variant",id]);
 await c.query("COMMIT");return reply({id},create?201:200);
 }catch(e){await c.query("ROLLBACK");return reply({error:"Katalog ma’lumotlarini saqlab bo‘lmadi"},503);}finally{c.release();}
 }catch{return reply({error:"Xizmat vaqtincha ishlamayapti"},503);}
}
