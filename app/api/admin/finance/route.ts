import { NextResponse } from "next/server";
import { configuredStoreId } from "../../../../lib/server/db";
import { fundSummary } from "../../../../lib/server/finance-reports";
import { requireStoreRole } from "../../../../lib/server/auth";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store"};
export async function GET(){
  try{
    const storeId=configuredStoreId();
    if(!await requireStoreRole(storeId,["owner","admin"]))return NextResponse.json({error:"Ruxsat yo‘q"},{status:403,headers});
    const summary=await fundSummary(storeId);
    return NextResponse.json({currency:"USD",...summary},{headers});
  }catch{return NextResponse.json({error:"Xizmat vaqtincha ishlamayapti"},{status:503,headers});}
}
