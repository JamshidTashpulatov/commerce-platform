import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
import {statusTones,toneFor} from "../lib/ui/status-tone.ts";

test("status tones map known states and fall back to neutral", () => {
  assert.equal(toneFor("installment","overdue"),"danger");
  assert.equal(toneFor("installment","paid"),"success");
  assert.equal(toneFor("request","new"),"info");
  assert.equal(toneFor("order","cancelled"),"danger");
  assert.equal(toneFor("installment","something-new"),"neutral");
  assert.equal(toneFor("signIn",null),"neutral");
});

test("every tone used by the map has badge and alert styles and theme tokens", async () => {
  const tones=new Set(Object.values(statusTones).flatMap(m=>Object.values(m)));
  const badge=await readFile(new URL("../components/ui/badge.tsx",import.meta.url),"utf8");
  const css=await readFile(new URL("../app/globals.css",import.meta.url),"utf8");
  for(const tone of tones){
    assert.match(badge,new RegExp(`\\b${tone}: "`),`badge variant ${tone}`);
    if(tone==="neutral") continue;
    for(const role of ["","-soft","-foreground","-border"]){
      const decl=new RegExp(`--${tone}${role}: oklch`,"g");
      assert.equal(css.match(decl)?.length,2,`--${tone}${role} in light and dark`);
    }
  }
});
