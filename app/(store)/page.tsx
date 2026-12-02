import Link from "next/link";
import type {CSSProperties} from "react";
import {ChevronRightIcon} from "lucide-react";
import {cn} from "@/lib/utils";
import {Card} from "@/components/ui/card";
import {ProductVisual} from "../../components/store/product-visual";
import {Shelf} from "../../components/store/shelf";
import {HeroVideo} from "../../components/store/hero-video";
import {imageSources} from "../../lib/image-sources";
import {Availability,eyebrow,pill,wrap} from "../../components/store/bits";
import {imageTone,listProducts,type StoreProduct,type Tone} from "../../lib/server/storefront";
import {publishedBanner} from "../../lib/server/banner";
import {featuredSelection,homeLayout,newestProducts,popularFrom,viewRanking} from "../../lib/server/home";
import {STORE_NAME,STORE_TAGLINE,TELEGRAM_URL,catalogHref,productHref} from "../../lib/storefront";
import {pageMeta} from "../../lib/server/seo";
import {formatFrom} from "../../lib/money";

export const dynamic="force-dynamic";
export const metadata=pageMeta({title:STORE_NAME+". "+STORE_TAGLINE,absoluteTitle:true,path:"/",
  description:"iPhone, iPad, Mac, Apple Watch, AirPods va aksessuarlar bir joyda. Narxlar dollarda, buyurtma saytda, sotuvchi qo‘ng‘iroq qilib tasdiqlaydi."});

// Uploaded photos lend their edge colour to the tile, so the photo bleeds into it.
const toneStyle=(tone:Tone|null,fallback:string)=>({"--tile-bg":tone?.background??fallback}) as CSSProperties;

// A titled horizontal shelf of product cards.
function ProductShelf({id,title,note,products,more}:{id:string;title:string;note:string;products:StoreProduct[];more?:{href:string;label:string}}){
  if(!products.length)return null;
  return <section className="pt-16 pb-2 tablet:pt-[88px]" aria-labelledby={id}>
    <div className={cn(wrap,"mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3")}>
      <h2 id={id} className="max-w-[640px] text-2xl leading-[1.17] font-semibold tablet:text-[28px] tablet:leading-[1.14]">{title} <span className="text-sf-ink-2">{note}</span></h2>
      {more&&<Link className="inline-flex items-center gap-1 text-[17px] text-sf-link hover:underline" href={more.href}>{more.label} <ChevronRightIcon className="size-4"/></Link>}
    </div>
    <Shelf label={title.replace(/\.$/,"")}>
      {products.map(p=><Link key={p.id} href={productHref(p.id)} className="block h-full">
        <Card className="h-full w-[min(72vw,300px)] gap-0 overflow-hidden rounded-[18px] bg-sf-alt py-0 shadow-none ring-0">
          <div className="relative aspect-3/2 bg-(--tile-bg)" style={toneStyle(p.tone,"#f5f5f7")}>
            <ProductVisual image={p.image} name={p.name} category={p.category} sizes="300px" className="absolute inset-0"/>
          </div>
          <div className="flex flex-col gap-1 px-6 pt-5 pb-6">
            <p className={eyebrow}>{p.category}</p>
            <h3 className="mb-1 text-[21px] leading-[1.19] font-semibold tracking-[0.011em]">{p.name}</h3>
            <p className="text-sm">{formatFrom(p.fromPrice)}</p>
            <Availability inStock={p.inStock} className="mt-1"/>
          </div>
        </Card>
      </Link>)}
    </Shelf>
  </section>;
}

type HeroLink={label:string;href:string};
type Hero={eyebrow:string;title:string;subtitle:string;image:string|null;video:string|null;category:string;tone:Tone|null;primary:HeroLink|null;secondary:HeroLink|null};

// Site paths open in place; https addresses from the banner open in a new tab.
function HeroButton({link,className}:{link:HeroLink;className:string}){
  return link.href.startsWith("/")?<Link className={className} href={link.href}>{link.label}</Link>
    :<a className={className} href={link.href} target="_blank" rel="noopener noreferrer">{link.label}</a>;
}

export default async function Home(){
  let products:StoreProduct[]=[];let failed=false;
  try{products=await listProducts();}catch{failed=true;}
  // The banner edited in the staff workspace leads the page. Without one, the iPhone flagship does.
  // Below it: four tiles chosen in the staff workspace (gaps filled automatically), the newest
  // products, then the most viewed ones.
  const [banner,selection,rank]=await Promise.all([publishedBanner(),featuredSelection().catch(()=>null),viewRanking().catch(()=>({total:0,views:new Map<string,number>()}))]);
  const {heroLead:lead,tiles}=homeLayout(products,!!banner,selection?.ids??[]);
  const hero:Hero|null=banner?{eyebrow:banner.eyebrow,title:banner.title,subtitle:banner.subtitle,image:banner.imageUrl,video:banner.videoUrl,category:"",tone:await imageTone(banner.imageUrl),
      primary:banner.primaryLabel?{label:banner.primaryLabel,href:banner.primaryHref}:null,secondary:banner.secondaryLabel?{label:banner.secondaryLabel,href:banner.secondaryHref}:null}
    :lead?{eyebrow:lead.category,title:lead.name,subtitle:`${formatFrom(lead.fromPrice)}. Savatga qo‘shing yoki bir bosishda xarid qiling.`,
      image:lead.image,video:null,category:lead.category,tone:lead.tone,
      primary:{label:"Batafsil",href:productHref(lead.id)},secondary:{label:"Barcha "+lead.category,href:catalogHref(lead.category)}}:null;
  const newest=newestProducts(products);
  const popular=popularFrom(products,rank);

  if(!hero)return <section className="flex min-h-[60vh] flex-col items-center justify-center gap-3 px-4 py-20 text-center">
    <h1 className="text-[40px] leading-[1.1] font-semibold">{failed?"Katalog vaqtincha ochilmadi.":"Mahsulotlar tez orada."}</h1>
    <p className="mb-3 max-w-[520px] text-[19px] text-sf-ink-2">{failed?"Birozdan keyin sahifani yangilang yoki Telegram orqali yozing.":"Hozircha e’lon qilingan mahsulot yo‘q. Savollar bo‘lsa, Telegram orqali yozing."}</p>
    <a className={pill()} href={TELEGRAM_URL} target="_blank" rel="noopener noreferrer">Telegram’da yozish</a>
  </section>;

  const heroDark=!!hero.tone?.dark;
  return <>
    {/* From tablet width a video fills the first screen under the nav with the text centred over it; on phones and for images the media sits below the text. */}
    <section data-tone className={cn("relative isolate flex flex-col items-center overflow-hidden bg-(--tile-bg) pt-12 text-center tablet:pt-14",heroDark&&"text-[#f5f5f7]",
        hero.video&&"tablet:h-[calc(100svh-2.75rem)] tablet:max-h-[1000px] tablet:min-h-[560px] tablet:justify-center tablet:pt-0",!hero.image&&!hero.video&&"pb-16 tablet:pb-20")}
      style={toneStyle(hero.tone,"#fff")} aria-labelledby="hero-title">
      <div className="flex max-w-[980px] flex-col items-center gap-1.5 px-4">
        {hero.eyebrow&&<p className={cn(eyebrow,"text-sm",heroDark&&"text-[#a1a1a6]")}>{hero.eyebrow}</p>}
        <h1 id="hero-title" className="text-[40px] leading-[1.1] font-semibold tracking-normal tablet:text-[56px] tablet:leading-[1.07] tablet:tracking-[-0.005em]">{hero.title}</h1>
        {hero.subtitle&&<p className="text-[21px] leading-[1.19] tracking-[0.011em] tablet:text-[28px] tablet:leading-[1.14]">{hero.subtitle}</p>}
        {(hero.primary||hero.secondary)&&<div className="mt-4 flex flex-wrap justify-center gap-x-4 gap-y-3">
          {hero.primary&&<HeroButton link={hero.primary} className={pill()}/>}
          {hero.secondary&&<HeroButton link={hero.secondary} className={pill({tone:"ghost",dark:heroDark})}/>}
        </div>}
      </div>
      {hero.video?<div className="relative mt-8 aspect-square w-full tablet:absolute tablet:inset-0 tablet:-z-10 tablet:mt-0 tablet:aspect-auto">
        <HeroVideo src={hero.video} poster={hero.image?imageSources(hero.image).src:null} dark={heroDark}/>
        {/* Keeps the centred text readable where the video is bright behind it. */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 hidden bg-radial-[ellipse_at_center] from-(--tile-bg)/60 via-(--tile-bg)/20 via-35% to-transparent to-65% tablet:block"/>
      </div>:hero.image&&(()=>{
        const art=<ProductVisual image={hero.image} name={hero.title} category={hero.category} priority fit="blend" sizes="(min-width:1180px) 1180px, 100vw" className="absolute inset-0"/>;
        const frame="relative mt-8 block aspect-4/3 w-full max-w-[1180px] tablet:aspect-video tablet:max-h-[72vh]";
        return hero.primary?.href.startsWith("/")?<Link href={hero.primary.href} tabIndex={-1} aria-hidden="true" className={frame}>{art}</Link>:<div aria-hidden="true" className={frame}>{art}</div>;
      })()}
    </section>

    {tiles.length>0&&<section className="grid gap-3 p-3 desktop:grid-cols-2" aria-label="Tanlangan mahsulotlar">
      {tiles.map(({product})=>{
        const dark=!!product.tone?.dark;
        return <article key={product.id} data-tone style={toneStyle(product.tone,"#f5f5f7")}
          className={cn("sf-reveal group flex flex-col items-center overflow-hidden bg-(--tile-bg) text-center",dark&&"text-[#f5f5f7]")}>
          <div className="flex flex-1 flex-col items-center gap-1 px-4 pt-11">
            <p className={cn(eyebrow,dark&&"text-[#a1a1a6]")}>{product.category}</p>
            <h2 className="text-[32px] leading-[1.125] font-semibold tracking-[0.004em] tablet:text-[40px] tablet:leading-[1.1] tablet:tracking-normal">{product.name}</h2>
            <p className="mb-4 text-[19px] leading-[1.21] tracking-[0.012em] tablet:text-[21px]">{formatFrom(product.fromPrice)}.</p>
            <div className="flex flex-wrap justify-center gap-x-3 gap-y-2">
              <Link className={pill({size:"sm"})} href={productHref(product.id)} aria-label={product.name+" haqida batafsil"}>Batafsil</Link>
              <Link className={pill({tone:"ghost",size:"sm",dark})} href={catalogHref(product.category)} aria-label={"Barcha "+product.category+" mahsulotlari"}>Barchasi</Link>
            </div>
          </div>
          <Link href={productHref(product.id)} tabIndex={-1} aria-hidden="true" className="relative mt-7 block aspect-4/3 w-full overflow-hidden tablet:aspect-16/10">
            <ProductVisual image={product.image} name={product.name} category={product.category} fit="blend"
              className="absolute inset-0 transition-transform duration-[900ms] ease-sf pointer-fine:group-hover:scale-[1.025]"/>
          </Link>
        </article>;
      })}
    </section>}

    <ProductShelf id="new-title" title="Yangi mahsulotlar." note="Katalogga eng so‘nggi qo‘shilganlar." products={newest} more={{href:"/catalog",label:"Barchasi"}}/>
    <ProductShelf id="popular-title" title="Mashhur mahsulotlar." note="Eng ko‘p ko‘rilganlar." products={popular}/>

    <section id="buyurtma" className="pt-14 pb-16 tablet:pt-20" aria-labelledby="how-title">
      <div className={cn(wrap,"mb-6")}>
        <h2 id="how-title" className="max-w-[640px] text-2xl leading-[1.17] font-semibold tablet:text-[28px] tablet:leading-[1.14]">Buyurtma berish. <span className="text-sf-ink-2">Uch qadam, ortiqcha shakllarsiz.</span></h2>
      </div>
      <ol className={cn(wrap,"grid gap-4 tablet:grid-cols-3 tablet:gap-5")}>
        {[["Tanlang","Model, rang va xotirani tanlang. Narx tanlovingizga qarab darhol yangilanadi."],
          ["Rasmiylashtiring","Savatga qo‘shing yoki bir bosishda xarid qiling. Ism va raqamingiz yetarli."],
          ["Sotuvchi tasdiqlaydi","Sotuvchi qo‘ng‘iroq qilib, narx va topshirishni kelishadi. Onlayn to‘lov yo‘q."]].map(([title,text],i)=>
          <li key={title} className="sf-reveal flex flex-col gap-2 rounded-[18px] bg-sf-alt p-7">
            <span className="mb-2 inline-flex size-8 items-center justify-center rounded-full bg-sf-ink text-sm font-semibold text-white">{i+1}</span>
            <h3 className="text-[21px] leading-[1.19] font-semibold">{title}</h3>
            <p className="text-sf-ink-2">{text}</p>
          </li>)}
      </ol>
    </section>
  </>;
}
