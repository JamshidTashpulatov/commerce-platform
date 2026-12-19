import {NextResponse} from "next/server";
import {database,configuredStoreId} from "../../../../../lib/server/db";
import {requireStoreRole} from "../../../../../lib/server/auth";
import {isUuid,privateHeaders} from "../../../../../lib/server/http";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const missing=()=>NextResponse.json({error:"Rasm topilmadi"},{status:404,headers:privateHeaders});
// Bytes never change for an id (uploads are deduplicated by content hash), so an
// image the storefront shows can be kept by browsers and Vercel's CDN. Once it is
// unpublished it stays reachable by its URL until the cached copy expires.
// Kept short so an unpublished or removed image stops being served within about an hour.
const publicCache="public, max-age=300, s-maxage=3600, stale-while-revalidate=600";
export async function GET(_request:Request,{params}:{params:Promise<{id:string}>}){
 try{
 const {id}=await params;if(!isUuid(id))return missing();
 const store=configuredStoreId();const path="/api/catalog/media/"+id.toLowerCase();
 const r=await database().query(`SELECT m.image_bytes,(EXISTS(
 SELECT 1 FROM products p JOIN variants v ON v.store_id=p.store_id AND v.product_id=p.id AND v.active=true
 WHERE p.store_id=m.store_id AND p.published=true AND (p.image_url=$3 OR p.media ? $3 OR v.image_url=$3 OR EXISTS(
 SELECT 1 FROM jsonb_array_elements(p.option_groups) g CROSS JOIN LATERAL jsonb_array_elements(g->'values') val
 WHERE val->>'imageUrl'=$3
 ))
 ) OR EXISTS(SELECT 1 FROM store_banners b WHERE b.store_id=m.store_id AND b.published AND b.image_url=$3)) AS visible
 FROM catalog_media m WHERE m.store_id=$1 AND m.id=$2`,[store,id,path]);
 if(!r.rowCount)return missing();
 const visible=r.rows[0].visible===true;
 // Images not on the public site are for admins only and never enter shared caches.
 if(!visible&&!await requireStoreRole(store,["owner","admin"]))return missing();
 return new Response(new Uint8Array(r.rows[0].image_bytes),{headers:{"Content-Type":"image/webp","X-Content-Type-Options":"nosniff",
  "Content-Security-Policy":"default-src 'none'","Cache-Control":visible?publicCache:"private, no-store"}});
 }catch{return NextResponse.json({error:"Rasmni yuklab bo‘lmadi"},{status:503,headers:privateHeaders});}
}
