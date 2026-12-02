import "server-only";
import {createHmac,randomBytes} from "node:crypto";
import {database,configuredStoreId} from "./db";
import {sortCategories,type StoreProduct} from "./storefront";

// The home page under the banner: four featured tiles chosen in the staff workspace,
// then the newest products, then the most viewed ones.

export const FEATURED_SLOTS=4;
/** Popular means most product-page views in this many days. */
export const POPULAR_WINDOW_DAYS=30;
/** Below this many views in the window the ranking is too thin, so the shelf uses the fallback order. */
export const POPULAR_MIN_VIEWS=30;
/** Raw view rows are kept for the window plus a week, then pruned. */
export const VIEW_RETENTION_DAYS=POPULAR_WINDOW_DAYS+7;
// Integration tests read the ranking right after recording views, so they skip the cache.
const RANKING_TTL_MS=process.env.COMMERCE_TEST_MODE==="1"?0:5*60*1000;
const SHELF_SIZE=12;

export type FeaturedSelection={ids:string[];revision:number;updatedAt:string}|null;
export type Tile={product:StoreProduct;source:"chosen"|"auto"};

export async function featuredSelection():Promise<FeaturedSelection>{
  const r=await database().query("SELECT product_ids,revision,updated_at FROM home_featured WHERE store_id=$1",[configuredStoreId()]);
  const row=r.rows[0];
  return row?{ids:row.product_ids as string[],revision:row.revision,updatedAt:(row.updated_at as Date).toISOString()}:null;
}

// Highest price first, products with a photo before those without.
const byFlagship=(a:StoreProduct,b:StoreProduct)=>Number(!!b.image)-Number(!!a.image)
  ||(BigInt(b.fromPrice)>BigInt(a.fromPrice)?1:BigInt(b.fromPrice)<BigInt(a.fromPrice)?-1:0)||a.name.localeCompare(b.name);

/** The automatic choice: each category's flagship, in the usual category order, then the next most expensive products. */
export function autoChoice(products:StoreProduct[]):StoreProduct[]{
  const byCategory=new Map<string,StoreProduct[]>();
  for(const p of products)byCategory.set(p.category,[...(byCategory.get(p.category)??[]),p]);
  const leads=sortCategories([...byCategory.keys()]).map(c=>[...byCategory.get(c)!].sort(byFlagship)[0]);
  const leadIds=new Set(leads.map(p=>p.id));
  return [...leads,...[...products].filter(p=>!leadIds.has(p.id)).sort(byFlagship)];
}

/**
 * The four tiles: the admin's choice in order, with gaps (fewer than four chosen, or a chosen
 * product no longer published) filled from the automatic choice, so no slot is ever empty.
 * `exclude` keeps a product shown elsewhere above (the hero) out of the automatic fill.
 */
export function resolveTiles(products:StoreProduct[],chosen:string[],exclude:Set<string>=new Set()){
  const byId=new Map(products.map(p=>[p.id,p]));
  const tiles:Tile[]=[];const missing:string[]=[];
  for(const id of chosen){const p=byId.get(id);if(p&&!tiles.some(t=>t.product.id===id))tiles.push({product:p,source:"chosen"});else if(!p)missing.push(id);}
  for(const p of autoChoice(products)){
    if(tiles.length>=FEATURED_SLOTS)break;
    if(!exclude.has(p.id)&&!tiles.some(t=>t.product.id===p.id))tiles.push({product:p,source:"auto"});
  }
  return {tiles:tiles.slice(0,FEATURED_SLOTS),missing};
}

export function newestProducts(products:StoreProduct[],n=SHELF_SIZE){
  return [...products].sort((a,b)=>(b.createdAt??"").localeCompare(a.createdAt??"")||a.name.localeCompare(b.name)).slice(0,n);
}

// The day in Tashkent, the store's time zone, as YYYY-MM-DD.
export const storeDay=(at=new Date())=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tashkent",year:"numeric",month:"2-digit",day:"2-digit"}).format(at);

type Ranking={at:number;total:number;views:Map<string,number>};
let ranking:Ranking|null=null;
/** Views per product over the window, recomputed at most every five minutes per server instance. */
export async function viewRanking(fresh=false):Promise<Ranking>{
  if(!fresh&&ranking&&Date.now()-ranking.at<RANKING_TTL_MS)return ranking;
  const r=await database().query(`SELECT product_id,count(*)::int AS views FROM product_views
    WHERE store_id=$1 AND day>$2::date-$3::int GROUP BY product_id`,[configuredStoreId(),storeDay(),POPULAR_WINDOW_DAYS]);
  const views=new Map(r.rows.map(x=>[x.product_id as string,x.views as number]));
  ranking={at:Date.now(),total:[...views.values()].reduce((s,v)=>s+v,0),views};
  return ranking;
}

/** Most viewed first. Thin data falls back to in-stock flagships, and the list is always filled. */
export function popularFrom(products:StoreProduct[],rank:Pick<Ranking,"total"|"views">,n=SHELF_SIZE){
  const fallback=[...products].sort((a,b)=>Number(b.inStock)-Number(a.inStock)||byFlagship(a,b));
  if(rank.total<POPULAR_MIN_VIEWS)return fallback.slice(0,n);
  const ranked=products.filter(p=>(rank.views.get(p.id)??0)>0)
    .sort((a,b)=>(rank.views.get(b.id)??0)-(rank.views.get(a.id)??0)||a.name.localeCompare(b.name));
  const ids=new Set(ranked.map(p=>p.id));
  return [...ranked,...fallback.filter(p=>!ids.has(p.id))].slice(0,n);
}

// Obvious automated clients. Real browsers always send a user agent.
const BOT=/bot\b|bot\/|crawl|spider|slurp|archiver|facebookexternalhit|embedly|preview|headless|lighthouse|pagespeed|curl|wget|python|httpclient|axios|node-fetch|undici|go-http|java\/|okhttp|monitor|pingdom|uptime|vercel/i;
export const isBot=(userAgent:string|null)=>!userAgent||userAgent.length<20||BOT.test(userAgent);

let salt:{day:string;value:Buffer}|null=null;
let lastPrune=0;
/**
 * Records one product page view: once per visitor, product and day. The visitor is an HMAC of
 * address and user agent under a random salt kept for the day only; the address is never stored.
 * Returns whether a new view was counted.
 */
export async function recordView(productId:string,address:string,userAgent:string):Promise<boolean>{
  const store=configuredStoreId(),day=storeDay(),db=database();
  if(salt?.day!==day){
    await db.query("INSERT INTO product_view_salts(store_id,day,salt) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",[store,day,randomBytes(32)]);
    const r=await db.query("SELECT salt FROM product_view_salts WHERE store_id=$1 AND day=$2",[store,day]);
    salt={day,value:r.rows[0].salt as Buffer};
  }
  const visitor=createHmac("sha256",salt.value).update(JSON.stringify([address,userAgent])).digest("hex");
  const r=await db.query(`INSERT INTO product_views(store_id,product_id,day,visitor_hash)
    SELECT $1,p.id,$3,$4 FROM products p WHERE p.store_id=$1 AND p.id=$2 AND p.published ON CONFLICT DO NOTHING`,[store,productId,day,visitor]);
  if(Date.now()-lastPrune>60*60*1000){
    lastPrune=Date.now();
    await db.query("DELETE FROM product_views WHERE store_id=$1 AND day<$2::date-$3::int",[store,day,VIEW_RETENTION_DAYS]);
    await db.query("DELETE FROM product_view_salts WHERE store_id=$1 AND day<$2::date-1",[store,day]);
  }
  return r.rowCount===1;
}

/**
 * What the top of the home page shows. Without a published banner the iPhone flagship leads as
 * the hero, so it is kept out of the automatic tile fill. Used by the home page and by the admin
 * preview, so both always agree.
 */
export function homeLayout(products:StoreProduct[],hasBanner:boolean,chosen:string[]){
  const iphone=products.filter(p=>p.category.toLowerCase()==="iphone").sort(byFlagship)[0];
  const heroLead=hasBanner?null:iphone??autoChoice(products)[0]??null;
  return {heroLead,...resolveTiles(products,chosen,new Set(heroLead?[heroLead.id]:[]))};
}
