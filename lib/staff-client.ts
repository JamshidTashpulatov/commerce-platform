import {formatMoney} from "./money";
export type StaffOrder={id:string;number:number;source:"staff"|"website";request_status:string;sale_status:string;fulfillment_status:string;revision:number;created_at:string;total_uzs?:string;website_reference?:string|null;customer_name?:string|null;product?:string|null;payment_type?:string|null;contract_status?:string|null};
export type StaffVariant={id:string;name:string;color:string;storage_label:string|null;quantity:number;price_uzs:string};
export type StaffItem={variant_id:string;name:string;color:string;storage_label:string|null;quantity:number;unit_price_uzs:string};
export const requestLabels:Record<string,string>={new:"Yangi",in_progress:"Jarayonda",cancelled:"Bekor qilingan"};
export const saleLabels:Record<string,string>={not_sold:"Sotilmagan",sold:"Sotilgan"};
export const deliveryLabels:Record<string,string>={not_delivered:"Yetkazilmagan",in_transit:"Yo‘lda",delivered:"Yetkazilgan"};
export const sourceLabels:Record<string,string>={staff:"Sotuvchi",website:"Sayt"};
/** Legacy name: amounts are whole US dollars now, formatted by the shared money module. */
export const formatUzs=(value:string|bigint)=>formatMoney(value);
export function formatDate(value:string){const date=new Date(value);return Number.isNaN(date.getTime())?"—":new Intl.DateTimeFormat("uz-UZ",{dateStyle:"medium",timeZone:"Asia/Tashkent"}).format(date);}
/** `signal`: abort a stale read (a newer filter, an unmounted page) so its answer never lands. */
export async function staffFetch<T>(url:string,method="GET",body?:unknown,signal?:AbortSignal):Promise<T>{
 const res=await fetch(url,{method,credentials:"same-origin",cache:"no-store",signal,...(body===undefined?{}:{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})});
 const data=await res.json().catch(()=>null);
 if(!res.ok)throw new Error(typeof data?.error==="string"?data.error:"So‘rov bajarilmadi. Qayta urinib ko‘ring.");
 return data as T;
}
