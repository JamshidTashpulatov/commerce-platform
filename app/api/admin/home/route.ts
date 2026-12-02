import {NextResponse} from "next/server";
import {database,configuredStoreId} from "../../../../lib/server/db";
import {requireStoreRole} from "../../../../lib/server/auth";
import {isUuid,sameOrigin,smallJson,privateHeaders} from "../../../../lib/server/http";
import {listProducts} from "../../../../lib/server/storefront";
import {publishedBanner} from "../../../../lib/server/banner";
import {FEATURED_SLOTS,autoChoice,featuredSelection,homeLayout} from "../../../../lib/server/home";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:privateHeaders});
const revision=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0&&v<2147483647;

// The four home page tiles: the saved choice, the published products to choose from, and a
// preview resolved exactly as the home page resolves it, gaps filled automatically.
export async function GET(){
  try{
    const store=configuredStoreId();if(!await requireStoreRole(store,["owner","admin"]))return reply({error:"Ruxsat yo‘q"},403);
    const [selection,products,banner]=await Promise.all([featuredSelection(),listProducts(),publishedBanner()]);
    const chosen=selection?.ids??[];
    const layout=homeLayout(products,!!banner,chosen);
    const names=chosen.length?(await database().query("SELECT id,name,published FROM products WHERE store_id=$1 AND id=ANY($2::uuid[])",[store,chosen])).rows:[];
    const nameOf=new Map(names.map(r=>[r.id as string,r.name as string]));
    return reply({
      selection:chosen,revision:selection?.revision??null,updatedAt:selection?.updatedAt??null,
      enabled:process.env.CATALOG_ADMIN_ENABLED==="true",
      products:products.map(p=>({id:p.id,name:p.name,category:p.category,image:p.image,fromPrice:p.fromPrice})),
      preview:layout.tiles.map(t=>({id:t.product.id,name:t.product.name,category:t.product.category,image:t.product.image,fromPrice:t.product.fromPrice,source:t.source})),
      missing:layout.missing.map(id=>({id,name:nameOf.get(id)??null})),
      heroLead:layout.heroLead?{id:layout.heroLead.id,name:layout.heroLead.name}:null,
      // The automatic order, so the editor can preview unsaved changes the way the home page will fill them.
      auto:autoChoice(products).map(p=>p.id).filter(id=>id!==layout.heroLead?.id),
    });
  }catch{return reply({error:"Bosh sahifa sozlamasini yuklab bo‘lmadi"},503);}
}

// Saves the choice: up to four distinct published products, in tile order. revision is null for
// the first save and the last revision read afterwards, so two editors never overwrite each other.
export async function POST(request:Request){
  if(!sameOrigin(request))return reply({error:"Ruxsat yo‘q"},403);
  const b=await smallJson(request);if(!b)return reply({error:"Ma’lumotlarni tekshiring"},400);
  if(b.revision!==null&&!revision(b.revision))return reply({error:"So‘rov ma’lumotlarini tekshiring"},400);
  const ids=b.productIds;
  if(!Array.isArray(ids)||ids.length>FEATURED_SLOTS||!ids.every(isUuid))return reply({error:`Ko‘pi bilan ${FEATURED_SLOTS} ta mahsulot tanlang`},400);
  const list=(ids as string[]).map(id=>id.toLowerCase());
  if(new Set(list).size!==list.length)return reply({error:"Bitta mahsulot ikki marta tanlangan"},400);
  try{
    const store=configuredStoreId();const actor=await requireStoreRole(store,["owner","admin"]);if(!actor)return reply({error:"Ruxsat yo‘q"},403);
    if(process.env.CATALOG_ADMIN_ENABLED!=="true")return reply({error:"Katalog tahriri hali yoqilmagan"},503);
    const c=await database().connect();
    try{
      await c.query("BEGIN");
      const ok=await c.query(`SELECT p.id FROM products p WHERE p.store_id=$1 AND p.id=ANY($2::uuid[]) AND p.published
        AND EXISTS(SELECT 1 FROM variants v WHERE v.store_id=p.store_id AND v.product_id=p.id AND v.active)`,[store,list]);
      if(ok.rowCount!==list.length){await c.query("ROLLBACK");return reply({error:"Faqat saytda e’lon qilingan mahsulotlarni tanlash mumkin"},400);}
      const r=b.revision===null
        ?await c.query(`INSERT INTO home_featured(store_id,product_ids,updated_by) VALUES($1,$2::uuid[],$3) ON CONFLICT(store_id) DO NOTHING RETURNING revision`,[store,list,actor.account_id])
        :await c.query(`UPDATE home_featured SET product_ids=$2::uuid[],updated_by=$3,updated_at=now(),revision=revision+1 WHERE store_id=$1 AND revision=$4 RETURNING revision`,[store,list,actor.account_id,b.revision]);
      if(!r.rowCount){await c.query("ROLLBACK");return reply({error:"Bosh sahifani boshqa xodim o‘zgartirgan. Sahifani yangilang."},409);}
      await c.query("INSERT INTO audit_events(store_id,actor_id,action,entity_type,entity_id) VALUES($1,$2,'home_featured_saved','home_featured',$1)",[store,actor.account_id]);
      await c.query("COMMIT");
      return reply({revision:r.rows[0].revision});
    }catch{await c.query("ROLLBACK");return reply({error:"Saqlab bo‘lmadi"},503);}finally{c.release();}
  }catch{return reply({error:"Xizmat vaqtincha ishlamayapti"},503);}
}
