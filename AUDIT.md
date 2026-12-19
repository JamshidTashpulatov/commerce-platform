# Frontend Audit — commerce-platform (Techs)
2026-12-20 · `060a10d` / `claude/elastic-kowalevski-8a0b7f` · frontend-audit v1.0.1, muallif Asadbek Azamov (asadbekazamov.uz)
**Stack:** Next 16.4.6 (App Router) · React 19.3.1 · TS 5.9 strict · Tailwind 4 · shadcn/ui (Base UI) · PostgreSQL (`pg`) · npm
**Bajarilgan tekshiruvlar:** statik ✓ · build ✓ · runtime ✓ (Lighthouse mobile, 5 ta route) · UI skillar ✓ · jonli CVE tekshiruvi ✓ · git ✓ · PR ✓ (`gh`)
**Eslatma:** runtime o'lchovlar **ma'lumotlar bazasisiz** qilindi: storefront "Katalog vaqtincha ochilmadi" holatini ko'rsatdi. Mahsulotli sahifalar va staff panel ichki ekranlari Lighthouse bilan o'lchanmadi. O'rnatish va build natijasida `.next` yangilandi (`node_modules` oldindan bor edi).

## Ballar
| | Ball | |
|---|---|---|
| **Project** | **6.9 / 10** | 10 kategoriya, vaznli |
| **Code** | **6.5 / 10** | |
| **Developer** | **7.0 / 10** | Strong Middle (yakka muallif) |

| Kategoriya | Vazn | Ball | Sabab (bir qator) |
|---|---|---|---|
| Xavfsizlik | 20 | 6.5 | next 16.4.6 → 15-dekabr advisory'lari (6 High); security header'lar umuman yo'q |
| Kod sifati va arxitektura | 15 | 4.5 | 2 ta parallel UI tizimi, 40 ta raw `<button>`, minifikatsiyalangan uslub, 300+ qatorli fayllar |
| Type xavfsizligi va lint | 10 | 7.3 | `any` 0, tsc 0 xato, strict ✓; linter yo'q (oxlint strict: 283 error) |
| Testlar | 10 | 7.5 | 76 unit + integration + Playwright CI'da; 9 ta integration fayl CI'da ishlamaydi |
| Performance va bundle | 10 | 7.0 | Har route ~190–266 kB JS (gzip); staff sahifalari to'liq `'use client'` + `useEffect` fetch |
| UI/UX va dizayn | 10 | 7.0 | Storefront sifatli; admin binafsha vs storefront ko'k; 171 ta arbitrary `px` |
| Accessibility | 8 | 8.3 | Lighthouse a11y 98–100; galereya klaviaturadan ochilmaydi |
| Dependencies | 7 | 8.3 | next bitta minor orqada; `shadcn` CLI runtime dependency'da; Renovate yo'q |
| Mantiq, state, xatolar | 5 | 8.0 | `error.tsx` yo'q; effect'larda abort yo'q |
| DX, CI, hujjatlar | 5 | 8.5 | CI typecheck+build+test bor; lint/format/hook yo'q |

**Qo'shimcha:** SEO 9.0 · i18n 3.0 (faqat o'zbekcha; atayin shunday bo'lsa e'tiborsiz qoldiring) · AI-kod gigiyenasi 6.5
**Jarayon:** Commitlar 10.0 · PR 4.0 (36 PR, 0 review, 58% > 400 qator)
**Qo'llangan cap'lar:** yo'q.
**Hisob-kitob:** Project = 6.5×20 + 4.5×15 + 7.3×10 + 7.5×10 + 7×10 + 7×10 + 8.3×8 + 8.3×7 + 8×5 + 8.5×5 = 692.5/100 = 6.9 · Code = (4.5×15 + 7.3×10 + 8×5 + 7.5×10 + 7×5)/45 = 290.5/45 = 6.5 · Developer = Craft 6.6×0.5 + Tests 7.5×0.15 + Commits 10×0.2 + PRs 4×0.15 = 7.0

## Topilmalar
🟠 HIGH · Security · `package.json` — next 16.4.6 quyidagi advisory'lar oralig'ida: GHSA-88fg-wmqf-r2vf (streaming route handler HEAD DoS), GHSA-v7pf-f7p7-pj9g (prefetch orqali XSS), GHSA-7v27-pfr2-q832 / GHSA-8887-pcm3-cj28 (image optimizer DoS), GHSA-rq6j-fh97-5944, GHSA-4f2j-f7g9-g3gf, GHSA-v3w4-h9c5-whmh, GHSA-ccxq-p9j9-rxm5 [github.com/vercel/next.js/security/advisories] → ≥ 16.5.2 ga, hozirgi eng so'nggisi 16.5.3 ga yangilash
🟡 MEDIUM · Security · `next.config.mjs:1` — CSP, HSTS, `frame-ancestors`/X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy yo'q; `X-Powered-By: Next.js` yuboriladi → `headers()` + `poweredByHeader:false`
⚪ LOW · Security · `app/api/auth/admin/route.ts:37` — do'kon bo'yicha umumiy 60/min limit: hujumchi haqiqiy adminlarni bloklab qo'yishi mumkin → IP + email bo'yicha limit
⚪ LOW · Security · `.github/workflows/verify.yml:36` — `npm ci` lifecycle skriptlar yoqilgan holda ishlaydi → `--ignore-scripts` + zarur paketlar uchun alohida rebuild
🟠 HIGH · Code · 40 joy — `components/ui/button.tsx` bor, lekin raw `<button>` va eski global klasslar (`primary`, `secondary`, `surface`, 18 joy) ishlatilgan (`app/dashboard/orders/[id]/page.tsx:31`, `app/investor/page.tsx:14`) → `<Button variant>`
🟡 MEDIUM · Code · `app/api/**/route.ts`, `lib/**` — kod bir qatorga siqilgan (masalan `app/api/admin/cashbook/route.ts`, `capital-returns/route.ts`), komponentlar esa formatlangan; formatter yo'q → Prettier/Biome + bir martalik formatlash
🟡 MEDIUM · Code · `components/admin/product-editor.tsx` (645), `order-installments.tsx` (461), `app/staff/orders/[id]/page.tsx` (440), `order-payments.tsx` (386) — juda katta fayllar → bo'limlarga va hook'larga ajratish
🟡 MEDIUM · Code · `app/(store)/page.tsx:85-89` va boshqa 48+13 joy — hex ranglar (`#a1a1a6`, `#f5f5f7`) token'lardan tashqarida → `globals.css` token'lariga ko'chirish
⚪ LOW · Code · 45 ta route — har birida `reply=` helper qayta yozilgan; jscpd 5.7% (107 klon) → `lib/server/http.ts` ga umumiy helper
⚪ LOW · Code · `app/dashboard/*`, `lib/demo-requests.ts` — "Fictional management demo" production build'ga kiradi → o'chirish yoki dev-only
⚪ LOW · Code · knip — ~30 ta ishlatilmagan export (`lib/server/home.ts`, `lib/server/banner.ts`, …)
🟠 HIGH · Types · repo — ESLint/oxlint/Biome sozlanmagan; strict oxlint 283 error beradi (46 `set-state-in-effect`, 15 `exhaustive-effect-dependencies`) → oxlint/ESLint qo'shish va CI'ga ulash
⚪ LOW · Types · 35 ta non-null `!` (`app/api/admin/orders/[id]/capital-returns/route.ts:74,77,144,176`) → aniq tekshiruv
⚪ LOW · Types · `tsconfig.json` — `noUncheckedIndexedAccess` yo'q, `allowJs: true`
🟡 MEDIUM · Tests · `.github/workflows/verify.yml:66-73` — 16 integration fayldan 8 tasi CI'da; `catalog-save`, `catalog-attributes`, `home`, `investor-phone`, `optional-initial`, `order-overview`, `profit-distribution`, `website-order`, `workspace.browser` ishlamaydi → glob bilan barchasini ishga tushirish
⚪ LOW · Tests · komponent testlari va coverage chegarasi yo'q
🟡 MEDIUM · Perf · `app/staff/**/page.tsx` — butun sahifa `'use client'`, ma'lumot `useEffect`+`fetch` bilan (`app/staff/catalog/page.tsx:26-38`) → Server Component'da yuklash yoki SWR/TanStack Query
⚪ LOW · Perf · `components/store/*.tsx` — 7 ta raw `<img>` (`next(no-img-element)`); srcset qo'lda yozilgan, CDN optimizatsiyasi yo'q
🟡 MEDIUM · UI · `app/globals.css:14` — admin/login `--primary` binafsha, storefront ko'k pill; `/dashboard` eski CSS bilan → bitta brend palitrasi
🟡 MEDIUM · UI · 171 joy — arbitrary o'lchamlar (`text-[32px]`, `text-[19px]`, `rounded-[18px]`) → tipografiya shkalasini token/utility qilish
🟡 MEDIUM · A11y · `components/store/gallery.tsx:51` — lightbox faqat `div onClick` bilan ochiladi, klaviaturadan ochilmaydi → `<button>`
⚪ LOW · A11y · `components/store/checkout-form.tsx:136` — label control'ga bog'lanmagan
⚪ LOW · A11y · `components/admin/catalog-image-upload.tsx:66`, `banner-video-upload.tsx:69` — dropzone interaktiv bo'lmagan element'da
⚪ LOW · A11y · storefront footer — `h3` `h2`siz keladi (Lighthouse heading-order)
🟡 MEDIUM · Deps · `package.json` — `shadcn` CLI `dependencies`da → ts-morph, minimatch, cross-spawn (GHSA-ghv9-86vm-4v8m, faqat Windows) prod tree'ga kiradi → `devDependencies` ga
⚪ LOW · Deps · Dependabot/Renovate yo'q
🟡 MEDIUM · Logic · `app/**` — `error.tsx` / `global-error.tsx` yo'q; render xatosi Next'ning standart sahifasini chiqaradi → `(store)`, `staff` va root uchun error boundary
🟡 MEDIUM · Logic · 46 joy — async effect'larda abort/ignore flag yo'q (`app/staff/investors/[id]/page.tsx:30-45`, `components/admin/order-funding.tsx:38`) → tez navigatsiyada eski javob yangisini bosib ketadi
⚪ LOW · DX · `package.json` `engines: >=20.9.0`, README esa "Node 22.13 yoki yangiroq" deydi → bir xil qilish
⚪ LOW · DX · git hook'lar (lint-staged) yo'q
⚪ LOW · SEO · `app/(store)/products/[id]/page.tsx` — `Product` JSON-LD yo'q
⚪ LOW · AI · agent qoidalari fayli (CLAUDE.md/AGENTS.md) yo'q; 26% commit AI bilan, uslub fayldan faylga farq qiladi

**Kuchli tomonlar (ballga kiritilgan):** barcha 28 ta `/api/admin/*` route `requireStoreRole` bilan himoyalangan; mutatsiyalarda `sameOrigin` tekshiruvi bor; cookie `__Host-` + `httpOnly`/`secure`/`sameSite=lax`; parol scrypt va `timingSafeEqual`; Telegram webhook secret tekshiriladi; pul summalari string/bigint'da; tranzaksiyalarda `FOR UPDATE` ishlatilgan.

## Asosiy metrikalar
LOC 22.8k · fayllar 280 · unit testlar 76 (hammasi o'tdi) · integration fayllari 16 · `any` 0 · `as unknown as` 2 · `!` 35 · tsc 0 xato · oxlint strict 283 err / 694 warn (`components/ui` hisobga olinmagan) · dublikat 5.7% · knip: 0 fayl, ~30 export · client komponentlar 92/139 · JS (gzip) home 213 kB, catalog 248, staff 266 · Lighthouse mobile: home P100 A98 BP100 SEO100, catalog P92 A98 (CLS 0.174), login/staff P100 A98 · npm audit: 1 crit / 0 high / 4 mod (barchasi `shadcn` CLI zanjirida) · OSV 0 · commitlar 409 (conventional 70%, huge 2%) · PR 36 (review 0%)

## O'lchanmadi
- Mahsulot, savat va staff sahifalari real ma'lumot bilan: lokal DB va sessiya yo'q edi.
- React Doctor: vaqt tejash uchun ishga tushirilmadi.

## Qo'lda tekshirish kerak
- `/catalog` CLS 0.174: bazasiz holatda o'lchandi, real katalog bilan qayta o'lchash kerak.
- Vercel production'da HSTS va boshqa header'lar platforma tomonidan qo'shilayotganini tekshirish.

---

# Ticketlar

Ustuvorlik: **P0** darhol · **P1** shu sprint · **P2** keyingi sprint · **P3** bo'sh vaqtda.

### AUD-01 · P0 · Security — Next.js ni 16.5.3 ga yangilash
**Muammo:** `next@16.4.6` 15-dekabr 2026 dagi 8 ta advisory oralig'ida (6 High). Tuzatish faqat 16.5.2+ da bor.
**Qilish kerak:** `next` ni 16.5.3 ga ko'tarish; typecheck, build va barcha integration testlarni ishga tushirish; image optimizer va streaming route'lar (`/api/banner/video/[id]`, `/api/catalog/media/[id]`) ishini tekshirish.
**Qabul mezoni:** `npm ls next` → 16.5.3; CI yashil; `npm audit` da next bo'yicha advisory yo'q.

### AUD-02 · P1 · Security — HTTP security header'lar
**Muammo:** `next.config.mjs` da `headers()` yo'q, `X-Powered-By` yoqilgan.
**Qilish kerak:** CSP (Telegram widget va rasm hostlari uchun allowlist), HSTS, `frame-ancestors 'none'` (Telegram Mini App kerak bo'lsa allowlist), `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`; `poweredByHeader:false`.
**Qabul mezoni:** `curl -I /` barcha header'larni ko'rsatadi; Telegram login va Mini App ishlaydi.

### AUD-03 · P1 · Types/DX — Linter va formatter qo'shish, CI'ga ulash
**Muammo:** linter/formatter yo'q; strict oxlint 283 error topadi; kod uslubi aralash (siqilgan va formatlangan).
**Qilish kerak:** oxlint (yoki ESLint + `eslint-config-next`) va Prettier/Biome; avval `components/ui` dan tashqari kodni bir martalik formatlash (alohida commit); CI'ga `lint` qadamini qo'shish; ixtiyoriy lint-staged hook.
**Qabul mezoni:** `npm run lint` 0 error; CI lint qadami bilan yashil.

### AUD-04 · P1 · Tests — Barcha integration testlarni CI'da ishga tushirish
**Muammo:** `verify.yml` 16 tadan 8 ta integration faylni nomma-nom chaqiradi; 9 tasi (`catalog-save`, `profit-distribution`, `website-order`, `workspace.browser` va boshqalar) hech qachon ishlamaydi.
**Qilish kerak:** `node --test tests/*.integration.mjs` (glob) va browser testi uchun alohida qadam.
**Qabul mezoni:** CI logida barcha integration fayllar bor va o'tadi.

### AUD-05 · P1 · Logic — Error boundary'lar
**Muammo:** loyihada birorta `error.tsx` / `global-error.tsx` yo'q.
**Qilish kerak:** `app/global-error.tsx`, `app/(store)/error.tsx` (storefront uslubida, "Telegram'da yozish" bilan), `app/staff/error.tsx` (`ErrorState` + "Qayta urinish").
**Qabul mezoni:** komponentda ataylab chiqarilgan xato o'zbekcha xabar va qayta urinish tugmasini ko'rsatadi.

### AUD-06 · P2 · Code/UI — Yagona Button va dizayn tizimi
**Muammo:** 40 ta raw `<button>` va eski global klasslar (`primary`, `secondary`, `surface`) shadcn `<Button>` bilan parallel ishlatilgan.
**Qilish kerak:** barcha tugmalarni `<Button variant>` ga o'tkazish; `globals.css` dagi eski klasslarni o'chirish.
**Qabul mezoni:** `grep '<button className'` → faqat `components/ui` ichida; `className="primary|secondary|surface"` → 0.

### AUD-07 · P2 · UI — Brend palitrasi va tipografiya shkalasi
**Muammo:** admin/login `--primary` binafsha (`globals.css:14`), storefront ko'k; 171 ta arbitrary `text-[..px]`/`rounded-[..px]` va 60 dan ortiq hex rang token'lardan tashqarida.
**Qilish kerak:** bitta brend rangini tanlash; `--sf-*` token'larini kengaytirish; `heading-xl/lg/md` kabi utility'lar.
**Qabul mezoni:** login va storefront bir xil asosiy rangda; komponentlarda hex ranglar faqat OG-image fayllarida qoladi.

### AUD-08 · P2 · Code — Katta fayllarni bo'lish
**Muammo:** `product-editor.tsx` 645, `order-installments.tsx` 461, `staff/orders/[id]/page.tsx` 440, `order-payments.tsx` 386 qator.
**Qilish kerak:** forma bo'limlari, hisob-kitob hook'lari (`useInstallmentPlan` kabi) va ko'rinish komponentlarini ajratish.
**Qabul mezoni:** har bir fayl 300 qatordan kam; testlar o'zgarishsiz o'tadi.

### AUD-09 · P2 · Perf/Logic — Staff sahifalarida ma'lumot yuklash
**Muammo:** staff sahifalari to'liq `'use client'`, `useEffect`+`fetch` (46 `set-state-in-effect`), abort yo'q, poyga holati bor.
**Qilish kerak:** birinchi yuklashni Server Component'ga ko'chirish yoki SWR/TanStack Query ishlatish; qolgan effect'larda `AbortController`.
**Qabul mezoni:** investor A → B ga tez o'tilganda B ma'lumoti ustidan A yozilmaydi; oxlint `set-state-in-effect` 0.

### AUD-10 · P2 · A11y — Galereya va formalar
**Muammo:** `gallery.tsx:51` lightbox faqat sichqoncha bilan ochiladi; `checkout-form.tsx:136` label bog'lanmagan; upload dropzone'lar `div` da; footer heading tartibi.
**Qilish kerak:** `<button aria-label="Rasmni kattalashtirish">`, `htmlFor`, dropzone'ni `<label>`/`<button>` qilish, footer'da `h2`.
**Qabul mezoni:** jsx-a11y error 0; galereya Tab+Enter bilan ochiladi.

### AUD-11 · P2 · Deps — `shadcn` CLI'ni devDependencies'ga o'tkazish, Renovate qo'shish
**Muammo:** `shadcn` runtime dependency'da, `npm audit` dagi 1 critical va 4 moderate shu zanjirdan.
**Qilish kerak:** `devDependencies` ga ko'chirish; `.github/renovate.json` yoki Dependabot.
**Qabul mezoni:** `npm audit --omit=dev` → 0.

### AUD-12 · P3 · Security — Admin login limiti
**Muammo:** do'kon bo'yicha umumiy 60/min limit tufayli hujumchi adminlarni bloklashi mumkin.
**Qilish kerak:** limitni IP va email bo'yicha ajratish (Vercel `x-forwarded-for`); umumiy limitni yuqoriroq zaxira sifatida qoldirish.
**Qabul mezoni:** bir IP dan 60+ urinish boshqa IP dagi admin kirishiga to'sqinlik qilmaydi (integration test).

### AUD-13 · P3 · Code — Demo va o'lik kodni tozalash
**Muammo:** `/dashboard` "fictional demo" (`lib/demo-requests.ts`, `lib/demo-order-details.ts`) production'da; ~30 ta ishlatilmagan export; 45 ta route'da bir xil `reply` helper.
**Qilish kerak:** demoni o'chirish yoki dev-only qilish; knip topgan export'larni o'chirish; `lib/server/http.ts` ga `jsonReply()` helper.
**Qabul mezoni:** `knip` toza; `/dashboard` production'da 404.

### AUD-14 · P3 · Types — tsconfig'ni kuchaytirish
**Muammo:** `noUncheckedIndexedAccess` yo'q, `allowJs: true`, 35 ta `!`.
**Qilish kerak:** `noUncheckedIndexedAccess: true`, `allowJs` ni olib tashlash (`.mjs` testlar `tsc` ga kirmaydi), `!` larni aniq tekshiruvga almashtirish.
**Qabul mezoni:** `npm run typecheck` 0 xato.

### AUD-15 · P3 · DX/SEO — Mayda ishlar
- `engines.node` ni `>=22.13` qilish (README bilan bir xil).
- CI'da `npm ci --ignore-scripts`.
- Mahsulot sahifasiga `Product` JSON-LD (narx, mavjudlik).
- `CLAUDE.md` yoki `AGENTS.md`: Button, token'lar va formatlash qoidalari.
- PR jarayoni: katta PR'larni (>400 qator, hozir 58%) bo'lish; o'z-o'zini review qilish uchun checklist.
