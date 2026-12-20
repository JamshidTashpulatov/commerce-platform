import "server-only";
import {customerKeys,unseal,fieldContext} from "./customer-crypto";
export function customerConfig(){
 if(process.env.CUSTOMER_RECORDS_ENABLED!=="true")throw new Error("CUSTOMER_RECORDS_DISABLED");
 // During a key rotation CUSTOMER_DATA_KEY_NEXT is set: new data is sealed with it, and
 // /api/maintenance/rekey moves the existing rows over. See docs/CUSTOMER-KEY-ROTATION.md.
 return customerKeys(process.env.CUSTOMER_DATA_KEY_NEXT||process.env.CUSTOMER_DATA_KEY);
}
type CustomerRow={id:string;name_cipher:string;phone_cipher:string;has_passport:boolean;relation_cipher?:string|null};
// The phone is masked everywhere except the contract (`fullPhone`), which is handed to the buyer.
export function customerSummary(row:CustomerRow,store:string,key:Buffer,fullPhone=false){
 const name=unseal(key,row.name_cipher,fieldContext(store,row.id,"name"));
 const phone=unseal(key,row.phone_cipher,fieldContext(store,row.id,"phone"));
 const relation=row.relation_cipher?unseal(key,row.relation_cipher,fieldContext(store,row.id,"relation")):null;
 return {id:row.id,name,phone_masked:phone.slice(0,4)+" ••• •• "+phone.slice(-2),...(fullPhone?{phone}:{}),relation,has_passport:row.has_passport};
}
