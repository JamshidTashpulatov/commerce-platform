import test from "node:test";
import assert from "node:assert/strict";
import {planOptionChange,missingCombinations,planProblemText} from "../lib/catalog-option-plan.ts";
const group=(name,...labels)=>({name,affectsPrice:false,values:labels.map(label=>({label,imageUrl:null}))});
const variant=(id,option_values,active=true)=>({id,sku:"SKU-"+id,active,option_values});
const two=[variant("a",{Rang:"Qora"}),variant("b",{Rang:"Oq"})];
test("a new attribute gives every variant its first value unless one is chosen",()=>{
 const next=[group("Rang","Qora","Oq"),group("Aloqa turi","E-SIM","Dual SIM")];
 const plain=planOptionChange(next,two);
 assert.deepEqual(plain.problems,[]);
 assert.deepEqual(plain.variants.map(v=>v.selection),[{Rang:"Qora","Aloqa turi":"E-SIM"},{Rang:"Oq","Aloqa turi":"E-SIM"}]);
 const chosen=planOptionChange(next,two,{assign:{b:{"Aloqa turi":"Dual SIM"}}});
 assert.equal(chosen.variants[1].selection["Aloqa turi"],"Dual SIM");
 assert.ok(chosen.variants.every(v=>v.changed&&v.valid));
});
test("a renamed value or attribute is carried to every variant that uses it",()=>{
 const r=planOptionChange([group("Rangi","Qora","Kumush")],two,{renames:[{group:"Rang",to:"Rangi",values:[{from:"Oq",to:"Kumush"}]}]});
 assert.deepEqual(r.problems,[]);
 assert.deepEqual(r.variants.map(v=>v.selection),[{Rangi:"Qora"},{Rangi:"Kumush"}]);
 assert.deepEqual(r.variants.map(v=>v.changed),[true,true]);
});
test("a removed value in use is a problem until the variant is switched off or given another value",()=>{
 const next=[group("Rang","Qora")];
 const refused=planOptionChange(next,two);
 assert.deepEqual(refused.problems,[{kind:"invalid",ids:["b"],skus:["SKU-b"]}]);
 assert.match(planProblemText(refused.problems[0]),/1 ta faol variantda.*SKU-b.*o‘chirib qo‘ying/);
 const off=planOptionChange(next,two,{deactivate:["b"]});
 assert.deepEqual(off.problems,[]);
 assert.deepEqual([off.variants[1].active,off.variants[1].deactivated,off.variants[1].selection],[false,true,{Rang:"Oq"}]);
 // Giving it the remaining value makes it the same combination as the other variant: a clash.
 const merged=planOptionChange(next,two,{assign:{b:{Rang:"Qora"}}});
 assert.deepEqual(merged.problems,[{kind:"clash",ids:["a","b"],skus:["SKU-a","SKU-b"]}]);
});
test("removing an attribute makes variants that differed only by it clash",()=>{
 const four=[variant("a",{Rang:"Qora",Xotira:"128"}),variant("b",{Rang:"Qora",Xotira:"256"}),variant("c",{Rang:"Oq",Xotira:"128"})];
 const r=planOptionChange([group("Rang","Qora","Oq")],four);
 assert.deepEqual(r.problems,[{kind:"clash",ids:["a","b"],skus:["SKU-a","SKU-b"]}]);
 assert.deepEqual(planOptionChange([group("Rang","Qora","Oq")],four,{deactivate:["b"]}).problems,[]);
});
test("variants that are already off never block a change",()=>{
 const r=planOptionChange([group("Rang","Qora")],[variant("a",{Rang:"Qora"}),variant("b",{Rang:"Oq"},false)]);
 assert.deepEqual(r.problems,[]);assert.equal(r.variants[1].changed,false);
});
test("removing every attribute leaves plain variants",()=>{
 const r=planOptionChange([],two);
 assert.deepEqual(r.problems,[]);assert.deepEqual(r.variants.map(v=>v.selection),[{},{}]);
});
test("missing combinations are listed in attribute order",()=>{
 const groups=[group("Rang","Qora","Oq"),group("Aloqa turi","E-SIM","Dual SIM")];
 assert.deepEqual(missingCombinations(groups,[{Rang:"Qora","Aloqa turi":"E-SIM"},{Rang:"Oq","Aloqa turi":"E-SIM"}]),
  [{Rang:"Qora","Aloqa turi":"Dual SIM"},{Rang:"Oq","Aloqa turi":"Dual SIM"}]);
 assert.deepEqual(missingCombinations([],[]),[]);
 assert.throws(()=>missingCombinations([group("A",...Array.from({length:30},(_,i)=>"a"+i)),group("B",...Array.from({length:30},(_,i)=>"b"+i))],[]),/TOO_MANY/);
});
test("an old switched-off Standart keeps no values and never clashes with a real variant",()=>{
 const next=[group("Rang","Blue","Midnight")];
 const r=planOptionChange(next,[variant("blue",{Rang:"Blue"}),variant("mid",{Rang:"Midnight"}),variant("std",{},false)]);
 assert.deepEqual(r.problems,[]);
 const std=r.variants.find(v=>v.id==="std");
 assert.deepEqual(std.selection,{});assert.equal(std.valid,false);assert.equal(std.changed,false);
 // Switched on again, it needs a value of its own: a free one is fine, a taken one is a clash.
 const free=planOptionChange([group("Rang","Blue","Midnight","Orange")],[variant("blue",{Rang:"Blue"}),variant("std",{})],{assign:{std:{Rang:"Orange"}}});
 assert.deepEqual(free.problems,[]);
 const taken=planOptionChange(next,[variant("blue",{Rang:"Blue"}),variant("std",{})]);
 assert.equal(taken.problems[0].kind,"clash");
});
