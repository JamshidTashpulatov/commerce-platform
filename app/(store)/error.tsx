"use client";

import { pill, eyebrow } from "@/components/store/bits";
import { TELEGRAM_URL } from "@/lib/storefront";

export default function StoreError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section className="flex min-h-[60vh] flex-col items-center justify-center gap-3 px-4 py-20 text-center">
      <p className={eyebrow}>Xatolik</p>
      <h1 className="text-[40px] leading-[1.1] font-semibold">Sahifa ochilmadi.</h1>
      <p className="mb-3 max-w-[520px] text-[19px] text-sf-ink-2">Bir oz kutib, qayta urinib ko‘ring. Muammo takrorlansa, bizga Telegram’da yozing.</p>
      <div className="flex flex-wrap justify-center gap-x-4 gap-y-3">
        <button type="button" className={pill()} onClick={reset}>Qayta urinish</button>
        <a className={pill({ tone: "ghost" })} href={TELEGRAM_URL} target="_blank" rel="noreferrer">Telegram’da yozish</a>
      </div>
    </section>
  );
}
