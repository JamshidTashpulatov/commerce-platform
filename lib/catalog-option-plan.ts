// What happens to a product's variants when its attributes change.
// One pure function, used by the server (the authority) and by the editor (the preview).
import type {OptionGroup,OptionSelection} from "./catalog-options";
// Same rule as validSelection in catalog-options (kept local so this file has no runtime import and runs in plain Node tests).
const validSelection=(groups:readonly OptionGroup[],selection:OptionSelection)=>Object.keys(selection).length===groups.length&&groups.every(g=>Object.prototype.hasOwnProperty.call(selection,g.name)&&g.values.some(v=>v.label===selection[g.name]));

export type PlanVariant={id:string;sku:string;active:boolean;option_values:OptionSelection};
/** How the administrator wants existing variants carried over. Everything is optional. */
export type OptionPlan={
 /** Renamed attributes and values: old name to new name. Anything not listed and not present any more counts as removed. */
 renames?:{group:string;to?:string;values?:{from:string;to:string}[]}[];
 /** Per variant: the value for an attribute it has no valid value for (a new attribute, or a removed value). */
 assign?:Record<string,Record<string,string>>;
 /** Variants to switch off, for example those that used a removed value. Variants are never deleted. */
 deactivate?:string[];
};
export type PlannedVariant={id:string;sku:string;active:boolean;selection:OptionSelection;valid:boolean;changed:boolean;deactivated:boolean};
export type PlanProblem={kind:"invalid"|"clash";ids:string[];skus:string[]};
export const selectionKey=(groups:readonly OptionGroup[],selection:OptionSelection)=>JSON.stringify(groups.map(g=>selection[g.name]??null));
const same=(a:OptionSelection,b:OptionSelection)=>{const ka=Object.keys(a),kb=Object.keys(b);return ka.length===kb.length&&ka.every(k=>a[k]===b[k]);};

/**
 * The rule: after the change every active variant has exactly one value for every attribute, and no
 * two active variants share a combination. Switched-off variants may keep an outdated combination.
 */
export function planOptionChange(next:OptionGroup[],variants:readonly PlanVariant[],plan:OptionPlan={}){
 const off=new Set(plan.deactivate??[]);
 const planned:PlannedVariant[]=variants.map(v=>{
  const active=v.active&&!off.has(v.id);
  let selection:OptionSelection={...v.option_values};
  for(const r of plan.renames??[]){
   if(!Object.prototype.hasOwnProperty.call(selection,r.group))continue;
   let value=selection[r.group];
   const renamed=r.values?.find(x=>x.from===value);
   if(renamed)value=renamed.to;
   delete selection[r.group];
   selection[r.to??r.group]=value;
  }
  const carried:OptionSelection={};
  for(const g of next){
   const current=selection[g.name];
   const wanted=plan.assign?.[v.id]?.[g.name];
   if(current!==undefined&&g.values.some(x=>x.label===current))carried[g.name]=current;
   else if(wanted!==undefined)carried[g.name]=wanted;
   // A new attribute: the first value unless the administrator chose another one. Not for a
   // switched-off variant with no values at all (an old "Standart" left from before the attributes):
   // it keeps what it had, or it would take a combination a real variant already holds.
   else if(current===undefined&&(active||Object.keys(v.option_values).length>0))carried[g.name]=g.values[0].label;
   else if(current===undefined)continue;
   else carried[g.name]=current;
  }
  selection=carried;
  const valid=validSelection(next,selection);
  // A switched-off variant that no longer fits keeps what it had.
  const kept=valid||active?selection:v.option_values;
  return {id:v.id,sku:v.sku,active,selection:kept,valid,changed:!same(kept,v.option_values),deactivated:v.active&&!active};
 });
 const problems:PlanProblem[]=[];
 const invalid=planned.filter(p=>p.active&&!p.valid);
 if(invalid.length)problems.push({kind:"invalid",ids:invalid.map(p=>p.id),skus:invalid.map(p=>p.sku)});
 if(next.length){
  const seen=new Map<string,PlannedVariant[]>();
  for(const p of planned.filter(p=>p.active&&p.valid)){const k=selectionKey(next,p.selection);seen.set(k,[...(seen.get(k)??[]),p]);}
  for(const group of seen.values())if(group.length>1)problems.push({kind:"clash",ids:group.map(p=>p.id),skus:group.map(p=>p.sku)});
 }
 return {variants:planned,problems};
}
/** In plain Uzbek: what is wrong and what to do about it. */
export function planProblemText(problem:PlanProblem){
 const list=problem.skus.slice(0,6).join(", ")+(problem.skus.length>6?" va yana "+(problem.skus.length-6)+" ta":"");
 return problem.kind==="invalid"
  ?`${problem.skus.length} ta faol variantda olib tashlangan yoki yo‘q qiymat qoldi (${list}). Ularga boshqa qiymat tanlang yoki ularni o‘chirib qo‘ying.`
  :`Bir xil kombinatsiyali faol variantlar chiqdi (${list}). Bittasini qoldirib, qolganlarini o‘chirib qo‘ying.`;
}
/** Combinations of the attribute values that no variant has yet, in attribute order. */
export function missingCombinations(groups:readonly OptionGroup[],existing:readonly OptionSelection[],limit=200){
 if(!groups.length)return [];
 const taken=new Set(existing.map(s=>selectionKey(groups,s)));
 let all:OptionSelection[]=[{}];
 for(const g of groups){
  all=all.flatMap(s=>g.values.map(v=>({...s,[g.name]:v.label})));
  if(all.length>5000)throw new Error("TOO_MANY_COMBINATIONS");
 }
 const missing=all.filter(s=>!taken.has(selectionKey(groups,s)));
 if(missing.length>limit)throw new Error("TOO_MANY_COMBINATIONS");
 return missing;
}
