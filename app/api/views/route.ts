import {NextResponse} from "next/server";
import {configuredStoreId} from "../../../lib/server/db";
import {currentSessionHash,requireStoreRole} from "../../../lib/server/auth";
import {isUuid,sameOrigin,smallJson} from "../../../lib/server/http";
import {clientAddress} from "../../../lib/server/checkout";
import {isBot,recordView} from "../../../lib/server/home";
export const runtime="nodejs";
export const dynamic="force-dynamic";

// A product page view, sent once by the page in the visitor's browser (not on render, so link
// prefetching never counts). Always answers 204: the page needs nothing back, and a caller cannot
// tell whether a view was counted. Skips bots, staff sessions and anything but a same-origin JSON post.
export async function POST(request:Request){
  const done=new NextResponse(null,{status:204,headers:{"Cache-Control":"no-store"}});
  if(!sameOrigin(request))return done;
  const body=await smallJson(request);
  const productId=body?.productId;
  if(!isUuid(productId))return done;
  const userAgent=request.headers.get("user-agent");
  if(isBot(userAgent))return done;
  try{
    if(await currentSessionHash()&&await requireStoreRole(configuredStoreId(),["owner","admin","seller"]))return done;
    await recordView(productId.toLowerCase(),clientAddress(request),userAgent!);
  }catch{/* a lost view is fine */}
  return done;
}
