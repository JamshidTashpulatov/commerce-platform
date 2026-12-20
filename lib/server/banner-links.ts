import type {Pool,PoolClient} from "pg";
import {catalogHref,productHref,sortCategories} from "../storefront";

export type BannerLink={value:string;label:string;group:string};

/** Pages a banner button may open: the fixed pages, every visible category and every visible product. */
export async function bannerLinks(c:Pool|PoolClient,store:string):Promise<BannerLink[]>{
  const r=await c.query(`SELECT p.id,p.name,p.category FROM products p WHERE p.store_id=$1 AND p.published
    AND EXISTS (SELECT 1 FROM variants v WHERE v.store_id=p.store_id AND v.product_id=p.id AND v.active) ORDER BY p.name,p.id`,[store]);
  const rows=r.rows as {id:string;name:string;category:string}[];
  return [
    {value:"/",label:"Bosh sahifa",group:"Sahifalar"},
    {value:catalogHref(),label:"Katalog",group:"Sahifalar"},
    ...sortCategories([...new Set(rows.map(p=>p.category))]).map(c=>({value:catalogHref(c),label:c,group:"Kategoriyalar"})),
    ...rows.map(p=>({value:productHref(p.id),label:p.name,group:"Mahsulotlar"})),
  ];
}
