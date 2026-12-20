import type {ReactNode} from "react";
import Link from "next/link";
import type {Block,Inline,SpecSection} from "../../lib/product-content";

// The long description: only the blocks lib/product-content.ts allows, drawn as plain elements.
function Runs({c}:{c:Inline[]}){
  return <>{c.map((x,i)=>{
    let node:ReactNode=x.text;
    if(x.i)node=<em>{node}</em>;
    if(x.b)node=<strong className="font-semibold text-sf-ink">{node}</strong>;
    if(x.href)node=x.href.startsWith("/")
      ?<Link className="text-sf-link hover:underline" href={x.href}>{node}</Link>
      :<a className="text-sf-link hover:underline" href={x.href} target="_blank" rel="noopener noreferrer nofollow">{node}</a>;
    return <span key={i}>{node}</span>;
  })}</>;
}

export function ProductBody({body}:{body:Block[]}){
  return <div className="flex flex-col gap-4 text-[17px] leading-[1.6] text-sf-ink-2">
    {body.map((b,i)=>{
      if("items" in b){
        const List=b.t==="ol"?"ol":"ul";
        return <List key={i} className={(b.t==="ol"?"list-decimal":"list-disc")+" flex flex-col gap-1.5 pl-6 marker:text-sf-ink-2/60"}>
          {b.items.map((item,j)=><li key={j}><Runs c={item}/></li>)}
        </List>;
      }
      if(b.t==="h2")return <h3 key={i} className="mt-4 text-[21px] leading-[1.2] font-semibold text-sf-ink first:mt-0"><Runs c={b.c}/></h3>;
      if(b.t==="h3")return <h4 key={i} className="mt-2 text-[17px] font-semibold text-sf-ink first:mt-0"><Runs c={b.c}/></h4>;
      return <p key={i} className="whitespace-pre-line"><Runs c={b.c}/></p>;
    })}
  </div>;
}

/** Specifications: one block per section, label and value side by side from tablet width up. */
export function ProductSpecs({specs}:{specs:SpecSection[]}){
  return <div className="flex flex-col gap-10">
    {specs.map((s,i)=><div key={i} className="grid gap-3 tablet:grid-cols-[220px_1fr] tablet:gap-8">
      {s.title?<h3 className="text-[17px] font-semibold">{s.title}</h3>:<span aria-hidden/>}
      <dl className="divide-y divide-sf-line/70 border-y border-sf-line/70">
        {s.rows.map((r,j)=><div key={j} className="grid gap-1 py-3 tablet:grid-cols-[200px_1fr] tablet:gap-6">
          <dt className="text-sm text-sf-ink-2">{r.label}</dt>
          <dd className="text-sm font-medium whitespace-pre-line">{r.value}</dd>
        </div>)}
      </dl>
    </div>)}
  </div>;
}
