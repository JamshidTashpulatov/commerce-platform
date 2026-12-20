"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRightIcon, MinusIcon, PlusIcon } from "lucide-react";
import { toast } from "sonner";
import { BackLink, EmptyState, ErrorState, LoadingBlock, Money, MoneyInput, Notice, PageHeader, SummaryList, TextField, errorText } from "@/components/admin/kit";
import { Choice, Segmented } from "@/components/admin/choice";
import { FormRow } from "@/components/admin/form-layout";
import { BuyerPicker, passportOk, phoneDigits, type Buyer, type BuyerRecord } from "@/components/admin/new-order-buyer";
import { Stepper, type StepDef } from "@/components/admin/stepper";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { minimumInitial, priceInstallment, type PricingPolicy } from "@/lib/installment-pricing";
import { staffFetch, type StaffVariant } from "@/lib/staff-client";

type Setup = { pricing_policy: PricingPolicy | null; customers_enabled: boolean };
const validSum = (s: string) => /^(0|[1-9][0-9]{0,8})$/.test(s);
const positive = (s: string) => validSum(s) && BigInt(s) > BigInt(0);
const variantLabel = (v: StaffVariant) => [v.name, v.storage_label, v.color].filter(Boolean).join(" · ");

/**
 * A new order in three steps: what and to whom, how it is paid, check. Nothing is written until the last
 * button; it then creates the order, links the buyer and saves the terms in turn. If one of the later calls
 * fails, the same button picks up where it stopped, so nothing is created twice. Investors, receipts and the
 * sale are done on the order page.
 */
function NewOrder({ variants, setup }: { variants: StaffVariant[]; setup: Setup }) {
  const router = useRouter();
  const [variantId, setVariantId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [buyer, setBuyer] = useState<Buyer>(null);
  const [type, setType] = useState<"cash" | "installment">("cash");
  // The agreed sum follows the price until someone types their own.
  const [total, setTotal] = useState<string | null>(null);
  const [cost, setCost] = useState("");
  const [initial, setInitial] = useState("0");
  const [months, setMonths] = useState(6);
  const [createdId, setCreatedId] = useState("");
  const [buyerSaved, setBuyerSaved] = useState(false);
  const progress = useRef<{ order?: string; customer?: string; linked?: boolean; terms?: boolean }>({});
  const orderKey = useRef("");

  const variant = variants.find(v => v.id === variantId);
  const max = Math.min(100, variant?.quantity ?? 1);
  const quantityOk = Number.isSafeInteger(quantity) && quantity >= 1 && quantity <= max;
  const productTotal = variant ? BigInt(variant.price_uzs) * BigInt(quantityOk ? quantity : 1) : BigInt(0);
  const agreed = total ?? (variant ? productTotal.toString() : "");
  const policy = setup.pricing_policy;
  const locked = !!createdId;

  let quote: ReturnType<typeof priceInstallment> | null = null;
  if (type === "installment" && policy && positive(cost) && validSum(initial))
    try {
      quote = priceInstallment(BigInt(cost), BigInt(initial), months, policy);
    } catch {}
  const suggested = type === "installment" && policy && positive(cost) ? minimumInitial(BigInt(cost), policy) : null;
  const initialBad = type === "installment" && positive(cost) && validSum(initial) && BigInt(initial) >= BigInt(cost);
  const cashCostBad = type === "cash" && cost !== "" && !positive(cost);
  const buyerName = buyer?.kind === "existing" ? `${buyer.customer.name}, ${buyer.customer.phone_masked}` : buyer?.kind === "new" ? `${buyer.name.trim()}, ${buyer.phone} (yangi)` : "Biriktirilmagan";
  const buyerHasPassport = buyer?.kind === "existing" ? buyer.customer.has_passport : buyer?.kind === "new" ? !!buyer.passport : false;

  const setQty = (n: number) => {
    setQuantity(n);
    orderKey.current = "";
  };

  async function checkBuyer() {
    if (buyer?.kind !== "new") return;
    if (buyer.name.trim().length < 2) return "Xaridorning ismini kiriting.";
    if (phoneDigits(buyer.phone) < 9) return "Xaridorning telefon raqamini to‘liq kiriting.";
    if (buyer.passport && !passportOk(buyer.passport)) return "Pasport yoki ID raqami 6–20 ta harf va raqamdan iborat bo‘ladi.";
    // A number that already has a buyer: pick that record instead of failing at the very end.
    const d = await staffFetch<{ customer: BuyerRecord | null }>("/api/admin/customers", "POST", { action: "find", phone: buyer.phone });
    if (d.customer) {
      setBuyer({ kind: "existing", customer: d.customer });
      return "Bu raqamli xaridor bazada bor, u tanlandi. Tekshirib, davom eting.";
    }
  }

  async function create() {
    const done = progress.current;
    const step = async (what: string, run: () => Promise<void>) => {
      try {
        await run();
      } catch (e) {
        const reason = errorText(e, "Saqlab bo‘lmadi");
        throw new Error(done.order ? `Buyurtma yaratildi, lekin ${what} saqlanmadi: ${reason} Qayta bosing yoki buyurtma sahifasida davom eting.` : reason);
      }
    };
    await step("buyurtma", async () => {
      if (done.order) return;
      orderKey.current ||= crypto.randomUUID();
      const d = await staffFetch<{ id: string }>("/api/admin/orders", "POST", { variantId, quantity, requestKey: orderKey.current });
      done.order = d.id;
      setCreatedId(d.id);
    });
    const endpoint = "/api/admin/orders/" + done.order;
    if (buyer && !done.linked)
      await step("xaridor", async () => {
        if (buyer.kind === "new" && !done.customer) {
          const d = await staffFetch<{ customer: BuyerRecord }>("/api/admin/customers", "POST", { action: "create", name: buyer.name.trim(), phone: buyer.phone, passport: buyer.passport });
          done.customer = d.customer.id;
        }
        await staffFetch(endpoint + "/customer", "PUT", { customerId: buyer.kind === "existing" ? buyer.customer.id : done.customer });
        done.linked = true;
        setBuyerSaved(true);
      });
    if (!done.terms)
      await step("to‘lov shartlari", async () => {
        await staffFetch(endpoint + "/payments", "POST", { action: "terms", type, total: type === "cash" ? agreed : "0", cost, months, initial: type === "cash" ? "0" : initial });
        done.terms = true;
      });
    toast.success("Buyurtma yaratildi.");
    router.push("/staff/orders/" + done.order);
  }

  const steps: StepDef[] = [
    {
      id: "what",
      title: "Mahsulot va xaridor",
      description: "Nima sotilyapti, nechta va kimga.",
      validate: async () => {
        if (!variant) return "Mahsulotni tanlang.";
        if (!quantityOk) return `Miqdor 1 dan ${max} gacha bo‘ladi.`;
        return checkBuyer();
      },
      content: (
        <>
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_9rem]">
            <TextField label="Mahsulot">
              {fieldId => (
                <Choice
                  id={fieldId}
                  name="variantId"
                  required
                  search
                  value={variantId}
                  disabled={locked}
                  placeholder="Mahsulotni tanlang"
                  searchPlaceholder="Nomi, xotira yoki rang"
                  onValueChange={v => {
                    setVariantId(v);
                    setQty(1);
                  }}
                  options={variants.map(v => ({ value: v.id, label: `${variantLabel(v)} · ${v.quantity ? v.quantity + " dona" : "qolmagan"}`, disabled: !v.quantity }))}
                />
              )}
            </TextField>
            <TextField label="Miqdor" error={variant && !quantityOk ? `1 dan ${max} gacha.` : undefined}>
              {fieldId => (
                <div className="flex items-center gap-1">
                  <Button type="button" variant="outline" size="icon" aria-label="Kamaytirish" disabled={locked || !variant || quantity <= 1} onClick={() => setQty(Math.max(1, quantity - 1))}>
                    <MinusIcon />
                  </Button>
                  <Input id={fieldId} name="quantity" type="number" inputMode="numeric" min={1} max={max} className="text-center tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none" disabled={locked || !variant} value={quantity} onChange={e => setQty(Number(e.target.value))} />
                  <Button type="button" variant="outline" size="icon" aria-label="Ko‘paytirish" disabled={locked || !variant || quantity >= max} onClick={() => setQty(Math.min(max, quantity + 1))}>
                    <PlusIcon />
                  </Button>
                </div>
              )}
            </TextField>
          </div>
          {variant && quantityOk && <SummaryList rows={[["Narxi", <Money key="p" value={productTotal} />]]} />}
          <div className="flex flex-col gap-2 border-t pt-4">
            <h3 className="text-sm font-semibold">
              Xaridor <span className="font-normal text-muted-foreground">· ixtiyoriy</span>
            </h3>
            {setup.customers_enabled ? <BuyerPicker value={buyer} onChange={setBuyer} disabled={buyerSaved} /> : <p className="text-sm text-muted-foreground">Mijozlar moduli o‘chirilgan. Xaridorsiz davom etasiz.</p>}
          </div>
        </>
      ),
    },
    {
      id: "pay",
      title: "To‘lov",
      description: "To‘liq to‘lov yoki nasiya. Pul shu yerda qabul qilinmaydi.",
      validate: () => {
        if (type === "cash") {
          if (!positive(agreed)) return "Kelishilgan summani kiriting.";
          if (cashCostBad) return "Tan narxini to‘g‘ri kiriting yoki bo‘sh qoldiring.";
          return;
        }
        if (!policy) return "Nasiya stavkalari serverda sozlanmagan.";
        if (!positive(cost)) return "Tan narxini kiriting.";
        if (initialBad) return "Boshlang‘ich to‘lov tan narxidan kam bo‘lishi kerak.";
        if (!quote) return "Muddat 1 oydan 60 oygacha bo‘ladi.";
      },
      content: (
        <>
          <Segmented name="type" aria-label="To‘lov turi" className="sm:max-w-xs" value={type} disabled={locked} onValueChange={v => setType(v as "cash" | "installment")} options={[{ value: "cash", label: "To‘liq to‘lov" }, { value: "installment", label: "Nasiya" }]} />
          {type === "cash" ? (
            <FormRow>
              <TextField label="Kelishilgan summa" description={variant && total !== null && total !== productTotal.toString() ? <>Narxi <Money value={productTotal} /></> : undefined}>
                {id => <MoneyInput id={id} name="total" value={agreed} disabled={locked} onChange={setTotal} />}
              </TextField>
              <TextField label="Tan narxi" description="Ixtiyoriy. Investorlar shu summaga biriktiriladi." error={cashCostBad ? "Tan narxini to‘g‘ri kiriting." : undefined}>
                {id => <MoneyInput id={id} name="cost" value={cost} disabled={locked} onChange={setCost} />}
              </TextField>
            </FormRow>
          ) : !policy ? (
            <Notice tone="warning">Nasiya stavkalari serverda sozlanmagan. Hozircha faqat to‘liq to‘lov.</Notice>
          ) : (
            <>
              <FormRow cols={3}>
                <TextField label="Tan narxi">
                  {id => (
                    <MoneyInput
                      id={id}
                      name="cost"
                      value={cost}
                      disabled={locked}
                      onChange={value => {
                        setCost(value);
                        if (positive(value)) setInitial(minimumInitial(BigInt(value), policy).toString());
                      }}
                    />
                  )}
                </TextField>
                <TextField label="Boshlang‘ich to‘lov" description={suggested !== null ? <>Tavsiya <Money value={suggested} /> ({policy.minimumInitialBps / 100}%). Kamroq yoki 0 ham bo‘ladi.</> : undefined} error={initialBad ? "Tan narxidan kam bo‘lishi kerak." : undefined}>
                  {id => <MoneyInput id={id} name="initial" value={initial} disabled={locked} onChange={setInitial} />}
                </TextField>
                <TextField label="Muddat, oy">{id => <Input id={id} name="months" type="number" inputMode="numeric" min={1} max={60} className="tabular-nums" value={months} disabled={locked} onChange={e => setMonths(Number(e.target.value))} />}</TextField>
              </FormRow>
              {quote ? (
                <SummaryList
                  rows={[
                    ["Qolgan tan narxi", <Money key="a" value={quote.principal} />],
                    ["Ustama, oyiga " + policy.monthlyMarkupBps / 100 + "%", <Money key="b" value={quote.markup} />],
                    ["Nasiya jami", <Money key="c" value={quote.total} className="font-semibold" />],
                  ]}
                />
              ) : (
                <p className="text-sm text-muted-foreground">
                  Tavsiya etilgan boshlang‘ich to‘lov {policy.minimumInitialBps / 100}%, ustama oyiga {policy.monthlyMarkupBps / 100}%.
                </p>
              )}
              {!buyerHasPassport && <Notice tone="warning">Nasiya jadvali uchun xaridor va uning pasporti kerak bo‘ladi. Ularni buyurtma sahifasida ham qo‘shsa bo‘ladi.</Notice>}
            </>
          )}
        </>
      ),
    },
    {
      id: "check",
      title: "Tekshirish",
      description: "Hammasi to‘g‘rimi? Buyurtma faqat shu tugmadan keyin yaratiladi.",
      content: (
        <>
          <SummaryList
            rows={[
              ["Mahsulot", variant ? `${variantLabel(variant)}${quantity > 1 ? ` · ${quantity} dona` : ""}` : "—"],
              ["Xaridor", buyerName],
              ["To‘lov", type === "cash" ? "To‘liq to‘lov" : `Nasiya, ${months} oy`],
              ...((type === "cash"
                ? [["Kelishilgan summa", <Money key="t" value={agreed || "0"} className="font-semibold" />], ...(cost ? [["Tan narxi", <Money key="c" value={cost} />]] : [])]
                : quote
                  ? [
                      ["Tan narxi", <Money key="c" value={cost} />],
                      ["Boshlang‘ich to‘lov", <Money key="i" value={initial} />],
                      ["Nasiya jami", <Money key="q" value={quote.total} className="font-semibold" />],
                    ]
                  : []) as [string, ReactNode][]),
            ]}
          />
          <p className="text-sm text-muted-foreground">Ombor qoldig‘i band qilinmaydi. To‘lovni qabul qilish, investorlar va sotuvni tasdiqlash buyurtma sahifasida.</p>
        </>
      ),
    },
  ];

  return (
    <Stepper
      className="max-w-3xl"
      steps={steps}
      onFinish={create}
      finishLabel="Buyurtmani yaratish"
      aside={
        createdId ? (
          <Link href={"/staff/orders/" + createdId} className={buttonVariants({ variant: "ghost" })}>
            Buyurtma sahifasi
            <ArrowRightIcon data-icon="inline-end" />
          </Link>
        ) : undefined
      }
    />
  );
}

export default function StaffNew() {
  const [data, setData] = useState<{ variants: StaffVariant[]; setup: Setup } | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([staffFetch<{ items: StaffVariant[] }>("/api/admin/variants", "GET", undefined, controller.signal), staffFetch<Setup>("/api/admin/order-setup", "GET", undefined, controller.signal)])
      .then(([v, setup]) => setData({ variants: v.items, setup }))
      .catch(e => !controller.signal.aborted && setError(errorText(e, "Ma’lumotlarni yuklab bo‘lmadi")));
    return () => controller.abort();
  }, [attempt]);

  return (
    <>
      <div className="flex flex-col gap-1">
        <BackLink href="/staff">Buyurtmalar</BackLink>
        <PageHeader title="Yangi buyurtma" />
      </div>
      {error ? (
        <ErrorState message={error} onRetry={() => {
            setError("");
            setAttempt(a => a + 1);
          }} />
      ) : !data ? (
        <LoadingBlock rows={4} label="Yuklanmoqda" />
      ) : !data.variants.length ? (
        <EmptyState title="Sotuvdagi mahsulot yo‘q" description="Avval katalogga mahsulot va faol variant qo‘shing." />
      ) : (
        <NewOrder variants={data.variants} setup={data.setup} />
      )}
    </>
  );
}
