import "server-only";
import {randomUUID} from "node:crypto";
import type {PoolClient} from "pg";
import {validGroups,validSelection,canonicalGroups,type OptionGroup,type OptionSelection} from "../catalog-options";
import {planOptionChange,planProblemText,selectionKey,type OptionPlan,type PlanProblem} from "../catalog-option-plan";
import {approvedImageUrl,localMediaId} from "./catalog-media";
import {isUuid} from "./http";
import {validBody,validSpecs,tidyBody,tidySpecs,type Block,type SpecSection} from "../product-content";

// One save for the whole product page: details, pictures, attributes, every variant's price, stock,
// picture and on/off, and new variants. Everything is validated here and applied in one transaction.
type VariantInput={id?:string;key?:string;revision?:number;sku?:string;price:string;active:boolean;imageUrl:string|null;quantity:number;expectedQuantity?:number;optionValues?:OptionSelection;color?:string;storage?:string};
export type SaveInput={id?:string;key?:string;revision?:number;name:string;category:string;model:string|null;description:string;position?:number|null;body?:Block[];specs?:SpecSection[];media:string[];published:boolean;optionGroups:OptionGroup[];optionPlan:OptionPlan;variants:VariantInput[]};
export type SaveResult={ok:true;id:string;created:boolean;repeated?:boolean}|{ok:false;status:number;error:string;problems?:PlanProblem[]};

const text=(v:unknown,min:number,max:number):v is string=>typeof v==="string"&&v.trim().length>=min&&v.trim().length<=max;
const whole=(v:unknown,max:number):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0&&v<=max;
const price=(v:unknown):v is string=>typeof v==="string"&&/^[1-9][0-9]{0,8}$/.test(v);
const image=(v:unknown):v is string|null=>v===null||(typeof v==="string"&&approvedImageUrl(v));
const plain=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const label=(v:unknown):v is string=>typeof v==="string"&&v.length>0&&v.length<=80;

/** Shape only. What the names refer to is checked against the stored product when the save is applied. */
export function parseSave(b:Record<string,unknown>):SaveInput|null{
 const create=b.id===undefined;
 if(create?!isUuid(b.key):!isUuid(b.id)||!whole(b.revision,2147483646))return null;
 if(!text(b.name,1,120)||!text(b.category,1,80)||!(b.model===null||b.model===undefined||text(b.model,0,80))||!text(b.description,0,3000)||typeof b.published!=="boolean")return null;
 // Older clients send neither; the stored values are then kept (see applySave).
 if(b.position!==undefined&&b.position!==null&&!(Number.isInteger(b.position)&&(b.position as number)>=1&&(b.position as number)<=9999))return null;
 if(b.body!==undefined&&!validBody(b.body))return null;
 if(b.specs!==undefined&&!validSpecs(b.specs))return null;
 if(!Array.isArray(b.media)||b.media.length>12||!b.media.every(m=>typeof m==="string"&&approvedImageUrl(m))||new Set(b.media).size!==b.media.length)return null;
 if(!validGroups(b.optionGroups,approvedImageUrl))return null;
 const plan=b.optionPlan===undefined?{}:b.optionPlan;
 if(!plain(plan))return null;
 const renames=plan.renames===undefined?[]:plan.renames;
 if(!Array.isArray(renames)||renames.length>8||!renames.every(r=>plain(r)&&label(r.group)&&(r.to===undefined||label(r.to))&&(r.values===undefined||(Array.isArray(r.values)&&r.values.length<=30&&r.values.every(x=>plain(x)&&label(x.from)&&label(x.to))))))return null;
 const assign=plan.assign===undefined?{}:plan.assign;
 if(!plain(assign)||Object.keys(assign).length>1000||!Object.entries(assign).every(([id,v])=>isUuid(id)&&plain(v)&&Object.entries(v).every(([g,x])=>label(g)&&label(x))))return null;
 if(!Array.isArray(b.variants)||b.variants.length>400)return null;
 const variants:VariantInput[]=[];
 for(const v of b.variants){
  if(!plain(v)||!price(v.price)||typeof v.active!=="boolean"||!image(v.imageUrl)||!whole(v.quantity,100000))return null;
  if(v.sku!==undefined&&!text(v.sku,0,80))return null;
  if(v.id!==undefined){if(!isUuid(v.id)||!whole(v.revision,2147483646)||!whole(v.expectedQuantity,2147483647))return null;}
  else if(!isUuid(v.key)||(v.optionValues!==undefined&&!(plain(v.optionValues)&&Object.entries(v.optionValues).every(([g,x])=>label(g)&&label(x))))||(v.color!==undefined&&!text(v.color,0,80))||(v.storage!==undefined&&!text(v.storage,0,80)))return null;
  variants.push(v as unknown as VariantInput);
 }
 if(new Set(variants.map(v=>v.id??v.key)).size!==variants.length)return null;
 return {id:create?undefined:String(b.id),key:create?String(b.key):undefined,revision:create?undefined:Number(b.revision),name:b.name.trim(),category:b.category.trim(),
  model:typeof b.model==="string"&&b.model.trim()?b.model.trim():null,description:b.description.trim(),position:b.position as number|null|undefined,body:b.body===undefined?undefined:tidyBody(b.body),specs:b.specs===undefined?undefined:tidySpecs(b.specs),media:b.media as string[],published:b.published,
  optionGroups:b.optionGroups,optionPlan:{renames:renames as OptionPlan["renames"],assign:assign as OptionPlan["assign"]},variants};
}

const STOCK_NOTE="Mahsulot sahifasida o‘zgartirildi";
const autoSku=(name:string)=>(name.toUpperCase().replace(/[^A-Z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,24)||"SKU")+"-"+randomUUID().slice(0,8).toUpperCase();

/** The caller has started the transaction and commits on `ok`, rolls back otherwise. */
export async function saveProduct(c:PoolClient,store:string,actor:string,input:SaveInput):Promise<SaveResult>{
 const fail=(error:string,status=409,problems?:PlanProblem[]):SaveResult=>({ok:false,status,error,problems});
 const groups=input.optionGroups;
 const refs=[...input.media,...groups.flatMap(g=>g.values.map(v=>v.imageUrl)),...input.variants.map(v=>v.imageUrl)].filter((v):v is string=>typeof v==="string");
 const local=[...new Set(refs.map(localMediaId).filter((v):v is string=>v!==null))];
 if(local.length){const found=await c.query("SELECT id FROM catalog_media WHERE store_id=$1 AND id=ANY($2::uuid[])",[store,local]);if(found.rowCount!==local.length)return fail("Rasm ushbu katalogda topilmadi",400);}
 const cover=input.media[0]??null;
 let id:string;let created=false;
 if(input.id===undefined){
  const r=await c.query("INSERT INTO products(store_id,name,category,description,image_url,media,published,request_key,option_groups,model,body,specs,position) VALUES($1,$2,$3,$4,$5,$6::jsonb,false,$7,$8::jsonb,$9,$10::jsonb,$11::jsonb,$12) ON CONFLICT(store_id,request_key) DO NOTHING RETURNING id",
   [store,input.name,input.category,input.description,cover,JSON.stringify(input.media),input.key,JSON.stringify(groups),input.model,JSON.stringify(input.body??[]),JSON.stringify(input.specs??[]),input.position??null]);
  if(!r.rowCount){
   // The same request again: the product was created the first time, nothing is applied twice.
   const d=(await c.query("SELECT id,name,option_groups FROM products WHERE store_id=$1 AND request_key=$2",[store,input.key])).rows[0];
   return d&&d.name===input.name&&canonicalGroups(d.option_groups)===canonicalGroups(groups)?{ok:true,id:d.id,created:false,repeated:true}:fail("So‘rov kaliti band");
  }
  id=r.rows[0].id;created=true;
  if(input.variants.some(v=>v.id!==undefined))return fail("Yangi mahsulotda mavjud variant bo‘lmaydi",400);
 }else{
  const lock=await c.query("SELECT revision FROM products WHERE store_id=$1 AND id=$2 FOR UPDATE",[store,input.id]);
  if(!lock.rowCount)return fail("Mahsulot topilmadi",404);
  if(lock.rows[0].revision!==input.revision)return fail("Mahsulot o‘zgargan. Sahifani yangilang.");
  id=input.id;
 }
 const existing=(await c.query("SELECT id,sku,active,option_values,price_uzs::text AS price,quantity,revision,image_url,color,storage_label FROM variants WHERE store_id=$1 AND product_id=$2 ORDER BY sku,id FOR UPDATE",[store,id])).rows;
 const byId=new Map(existing.map(v=>[v.id as string,v]));
 const edits=new Map<string,VariantInput>();
 for(const v of input.variants.filter(v=>v.id!==undefined)){
  const row=byId.get(v.id!);
  if(!row)return fail("Variant topilmadi. Sahifani yangilang.",404);
  if(row.revision!==v.revision)return fail(`Variant o‘zgargan (${row.sku}). Sahifani yangilang.`);
  if(row.quantity!==v.expectedQuantity)return fail(`Qoldiq o‘zgargan (${row.sku}): hozir ${row.quantity} dona. Sahifani yangilang.`);
  edits.set(v.id!,v);
 }
 // The rule for the whole result: every active variant has exactly one value per attribute and
 // no two active variants share a combination. Switched-off variants may keep an outdated one.
 const plan=planOptionChange(groups,existing.map(v=>({id:v.id,sku:v.sku,active:edits.get(v.id)?.active??v.active,option_values:v.option_values})),input.optionPlan);
 const fresh=input.variants.filter(v=>v.id===undefined);
 const problems=[...plan.problems];
 const taken=new Map<string,string>();
 if(groups.length)for(const p of plan.variants.filter(p=>p.valid))taken.set(selectionKey(groups,p.selection),p.sku);
 for(const v of fresh){
  const selection=v.optionValues??{};
  if(!validSelection(groups,selection))return fail("Yangi variant har bir xususiyat uchun bitta qiymatga ega bo‘lishi kerak",400);
  if(!groups.length){if(!v.color?.trim())return fail("Variant nomini (rang yoki tur) kiriting",400);continue;}
  const k=selectionKey(groups,selection);
  if(taken.has(k))return fail(`Bu kombinatsiyali variant bor (${taken.get(k)}): ${Object.values(selection).join(" · ")}.`);
  taken.set(k,Object.values(selection).join(" · "));
 }
 if(problems.length)return fail(problems.map(planProblemText).join(" "),409,problems);
 const has=(name:string)=>groups.some(g=>g.name===name);
 // SKUs: unique in the store. A new variant without one gets a generated SKU.
 const skus=new Map<string,string>();
 for(const p of plan.variants)skus.set(p.id,(edits.get(p.id)?.sku?.trim()||p.sku));
 for(const v of fresh)skus.set(v.key!,v.sku?.trim()||autoSku(input.name));
 const list=[...skus.values()];
 const twice=list.find((s,i)=>list.indexOf(s)!==i);
 if(twice)return fail(`SKU ikki marta ishlatilgan: ${twice}.`,400);
 const foreign=await c.query("SELECT sku FROM variants WHERE store_id=$1 AND sku=ANY($2::text[]) AND product_id<>$3 LIMIT 1",[store,list,id]);
 if(foreign.rowCount)return fail(`SKU boshqa mahsulotda band: ${foreign.rows[0].sku}.`);

 // Apply. Two passes over combinations and SKUs, so swaps never meet a unique index halfway.
 const touched=plan.variants.filter(p=>p.changed||edits.has(p.id)||p.deactivated);
 for(const p of touched)await c.query("UPDATE variants SET active=false,option_values=jsonb_build_object('__moving',id::text),sku='__moving-'||id::text WHERE store_id=$1 AND id=$2",[store,p.id]);
 for(const p of touched){
  const row=byId.get(p.id)!;const e=edits.get(p.id);
  await c.query("UPDATE variants SET option_values=$3::jsonb,sku=$4,price_uzs=$5,active=$6,image_url=$7,color=COALESCE($8,color),storage_label=CASE WHEN $9::boolean THEN $10 ELSE storage_label END,revision=revision+1 WHERE store_id=$1 AND id=$2",
   [store,p.id,JSON.stringify(p.selection),skus.get(p.id),e?.price??row.price,p.active,e?e.imageUrl:row.image_url,has("Rang")?p.selection["Rang"]??null:null,has("Xotira"),p.selection["Xotira"]??null]);
 }
 const stock=async(variant:string,before:number,after:number)=>{
  if(before===after)return;
  await c.query("UPDATE variants SET quantity=$3 WHERE store_id=$1 AND id=$2",[store,variant,after]);
  const m=await c.query("INSERT INTO stock_movements(store_id,variant_id,delta,reason,created_by) VALUES($1,$2,$3,'adjustment',$4) RETURNING id",[store,variant,after-before,actor]);
  const a=await c.query("INSERT INTO stock_adjustments(store_id,variant_id,quantity_before,quantity_after,note,request_key,recorded_by,stock_movement_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id",[store,variant,before,after,STOCK_NOTE,randomUUID(),actor,m.rows[0].id]);
  await c.query("INSERT INTO audit_events(store_id,actor_id,action,entity_type,entity_id) VALUES($1,$2,'stock_adjusted','stock_adjustment',$3)",[store,actor,a.rows[0].id]);
 };
 for(const [variant,e] of edits)await stock(variant,byId.get(variant)!.quantity,e.quantity);
 for(const v of fresh){
  const selection=v.optionValues??{};
  const r=await c.query("INSERT INTO variants(store_id,product_id,sku,color,storage_label,price_uzs,active,quantity,request_key,option_values,image_url) VALUES($1,$2,$3,$4,$5,$6,$7,0,$8,$9::jsonb,$10) ON CONFLICT DO NOTHING RETURNING id",
   [store,id,skus.get(v.key!),groups.length?selection["Rang"]??Object.values(selection)[0]:v.color!.trim(),groups.length?selection["Xotira"]??null:v.storage?.trim()||null,v.price,v.active,v.key,JSON.stringify(selection),v.imageUrl]);
  if(!r.rowCount)return fail("Variantni yaratib bo‘lmadi: SKU yoki kombinatsiya band. Sahifani yangilang.");
  await stock(r.rows[0].id,0,v.quantity);
 }
 if(input.published){const live=await c.query("SELECT 1 FROM variants WHERE store_id=$1 AND product_id=$2 AND active=true LIMIT 1",[store,id]);if(!live.rowCount)return fail("E’lon qilish uchun kamida bitta faol variant kerak. Variantni yoqing yoki holatni «Qoralama» qiling.");}
 await c.query("UPDATE products SET name=$3,category=$4,description=$5,image_url=$6,media=$7::jsonb,published=$8,option_groups=$9::jsonb,model=$10,body=COALESCE($11::jsonb,body),specs=COALESCE($12::jsonb,specs),position=CASE WHEN $13::boolean THEN $14::int ELSE position END,revision=revision+1 WHERE store_id=$1 AND id=$2",
  [store,id,input.name,input.category,input.description,cover,JSON.stringify(input.media),input.published,JSON.stringify(groups),input.model,input.body===undefined?null:JSON.stringify(input.body),input.specs===undefined?null:JSON.stringify(input.specs),input.position!==undefined,input.position??null]);
 await c.query("INSERT INTO audit_events(store_id,actor_id,action,entity_type,entity_id) VALUES($1,$2,$3,'product',$4)",[store,actor,created?"catalog_createProduct":"catalog_saveProduct",id]);
 return {ok:true,id,created};
}
