"use client";
import {useEffect} from "react";

/** Tells the server this product page was opened, once per page view. Nothing is shown. */
export function ViewBeacon({productId}:{productId:string}){
  useEffect(()=>{
    fetch("/api/views",{method:"POST",keepalive:true,credentials:"same-origin",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({productId})}).catch(()=>{});
  },[productId]);
  return null;
}
