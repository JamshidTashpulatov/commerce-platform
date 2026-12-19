"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeftIcon, ArrowRightIcon, MinusIcon, PlusIcon } from "lucide-react";
import { EmptyState, ErrorState, InlineError, LoadingBlock, Money, PageHeader, SubmitButton, SummaryList, TextField, errorText } from "@/components/admin/kit";
import { Choice } from "@/components/admin/choice";
import { OrderCustomer } from "@/components/admin/order-customer";
import { OrderFunding } from "@/components/admin/order-funding";
import { OrderPayments } from "@/components/admin/order-payments";
import { useOrderProgress } from "@/components/admin/order-progress";
import { StepperProgress, type StepDef, type StepperState } from "@/components/admin/stepper";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { staffFetch, type StaffItem, type StaffOrder, type StaffVariant } from "@/lib/staff-client";

const isUuid = (value: string | null): value is string => !!value && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

function Back() {
  return (
    <Link href="/staff" className={buttonVariants({ variant: "ghost", className: "-ml-2.5 self-start" })}>
      <ArrowLeftIcon data-icon="inline-start" />
      Buyurtmalar
    </Link>
  );
}

/** Step 1: choose the product. Creating the order is what makes the buyer, terms and investor steps possible. */
function ProductForm({ onCreated }: { onCreated: (id: string) => void }) {
  const [variants, setVariants] = useState<StaffVariant[]>([]);
  const [id, setId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const key = useRef("");
  const pending = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    staffFetch<{ items: StaffVariant[] }>("/api/admin/variants", "GET", undefined, controller.signal)
      .then(d => setVariants(d.items))
      .catch(e => !controller.signal.aborted && setLoadError(e instanceof Error ? e.message : "Mahsulotlarni yuklab bo‘lmadi"))
      .finally(() => !controller.signal.aborted && setLoading(false));
    return () => controller.abort();
  }, [attempt]);

  const selected = variants.find(v => v.id === id);
  const max = Math.min(100, selected?.quantity ?? 1);
  const quantityOk = Number.isSafeInteger(quantity) && quantity >= 1 && quantity <= max;
  const setQty = (n: number) => {
    setQuantity(n);
    key.current = "";
  };

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending.current || !selected || !quantityOk) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      key.current ||= crypto.randomUUID();
      const d = await staffFetch<{ id: string }>("/api/admin/orders", "POST", { variantId: id, quantity, requestKey: key.current });
      onCreated(d.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Buyurtmani yaratib bo‘lmadi");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  if (loading) return <LoadingBlock rows={2} label="Mahsulotlar yuklanmoqda" />;
  if (loadError) return <ErrorState message={loadError} onRetry={() => setAttempt(a => a + 1)} />;
  if (!variants.length) return <EmptyState title="Sotuvdagi mahsulot yo‘q" description="Avval katalogga mahsulot va faol variant qo‘shing." />;
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_9rem]">
        <TextField label="Mahsulot">
          {fieldId => (
            <Choice
              id={fieldId}
              name="variantId"
              required
              search
              value={id}
              disabled={busy}
              placeholder="Mahsulotni tanlang"
              searchPlaceholder="Nomi, xotira yoki rang"
              onValueChange={v => {
                setId(v);
                setQty(1);
              }}
              options={variants.map(v => ({ value: v.id, label: `${v.name} · ${[v.storage_label, v.color].filter(Boolean).join(" · ")} · ${v.quantity ? v.quantity + " dona" : "qolmagan"}`, disabled: !v.quantity }))}
            />
          )}
        </TextField>
        <TextField label="Miqdor" error={selected && !quantityOk ? `1 dan ${max} gacha.` : undefined}>
          {fieldId => (
            <div className="flex items-center gap-1">
              <Button type="button" variant="outline" size="icon" aria-label="Kamaytirish" disabled={busy || !selected || quantity <= 1} onClick={() => setQty(Math.max(1, quantity - 1))}>
                <MinusIcon />
              </Button>
              <Input id={fieldId} name="quantity" type="number" inputMode="numeric" required min={1} max={max} className="text-center tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none" disabled={busy || !selected} value={quantity} onChange={e => setQty(Number(e.target.value))} />
              <Button type="button" variant="outline" size="icon" aria-label="Ko‘paytirish" disabled={busy || !selected || quantity >= max} onClick={() => setQty(Math.min(max, quantity + 1))}>
                <PlusIcon />
              </Button>
            </div>
          )}
        </TextField>
      </div>
      {selected && quantityOk && (
        <SummaryList
          rows={[
            ["Narxi", <Money key="p" value={selected.price_uzs} />],
            ...(quantity > 1 ? ([["Jami", <Money key="t" value={BigInt(selected.price_uzs) * BigInt(quantity)} />]] as [string, ReactNode][]) : []),
          ]}
        />
      )}
      <InlineError message={error} />
      <div className="flex flex-col gap-2 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted-foreground">Buyurtma yaratiladi, ombor qoldig‘i band qilinmaydi.</p>
        <SubmitButton busy={busy} disabled={!selected || !quantityOk}>
          Davom etish
          <ArrowRightIcon data-icon="inline-end" />
        </SubmitButton>
      </div>
    </form>
  );
}

type FlowStep = StepDef & { done: boolean; /** Next is allowed without finishing it (it can be done later on the order page). */ skippable?: boolean };

function NewOrder() {
  const router = useRouter();
  const params = useSearchParams();
  const orderId = isUuid(params.get("order")) ? params.get("order")! : "";
  const endpoint = "/api/admin/orders/" + orderId;
  const [detail, setDetail] = useState<{ order: StaffOrder; items: StaffItem[] } | null>(null);
  const [loadError, setLoadError] = useState("");
  const [version, setVersion] = useState(0);
  const [active, setActive] = useState<number | null>(null);

  const loadDetail = useCallback(
    async (signal?: AbortSignal) => {
      if (!orderId) return;
      setLoadError("");
      try {
        const d = await staffFetch<{ order: StaffOrder; items: StaffItem[] }>(endpoint, "GET", undefined, signal);
        if (!signal?.aborted) setDetail(d);
      } catch (e) {
        if (signal?.aborted) return;
        setDetail(null);
        setLoadError(errorText(e, "Buyurtmani yuklab bo‘lmadi"));
      }
    },
    [endpoint, orderId]
  );
  // The order and its progress load side by side; an action reloads both.
  useEffect(() => {
    const controller = new AbortController();
    void loadDetail(controller.signal);
    return () => controller.abort();
  }, [loadDetail]);
  const refresh = useCallback(() => {
    setVersion(v => v + 1);
    void loadDetail();
  }, [loadDetail]);
  const { progress } = useOrderProgress(endpoint, version, false, !!orderId);

  const terms = progress.payments?.terms ?? null;
  const installment = terms?.payment_type === "installment";
  const principal = progress.funding?.principal ? BigInt(progress.funding.principal) : null;
  const funded = (progress.funding?.allocations ?? []).reduce((n, a) => n + BigInt(a.amount_uzs), BigInt(0));
  const fundingDone = principal !== null && funded === principal;
  const fundingOn = progress.funding?.enabled !== false;
  const item = detail?.items[0];
  const buyer = progress.customer?.linked ?? null;
  const customersOff = progress.customer?.enabled === false;
  const cancelled = detail?.order.request_status === "cancelled";
  const locked = detail ? detail.order.sale_status === "sold" || !!cancelled : false;

  const productText = item ? (
    <>
      {[item.name, item.storage_label, item.color].filter(Boolean).join(" · ")}
      {item.quantity > 1 && ` · ${item.quantity} dona`}
    </>
  ) : null;

  const steps: FlowStep[] = [
    {
      id: "product",
      title: "Mahsulot",
      description: "Nima sotilyapti va nechta.",
      done: !!orderId,
      content: orderId ? (
        <SummaryList rows={[["Mahsulot", productText ?? "—"], ...(item ? ([["Narxi", <Money key="p" value={BigInt(item.unit_price_uzs) * BigInt(item.quantity)} />]] as [string, ReactNode][]) : [])]} />
      ) : (
        <ProductForm onCreated={id => router.replace("/staff/new?order=" + id)} />
      ),
    },
    {
      id: "buyer",
      title: "Xaridor",
      description: "Telefon yoki ism bo‘yicha toping yoki yangisini qo‘shing.",
      done: !!buyer || customersOff,
      skippable: true,
      content: orderId ? <OrderCustomer plain endpoint={endpoint} cancelled={!!cancelled} passportRequired={installment} onLinked={refresh} /> : null,
    },
    {
      id: "terms",
      title: "To‘lov",
      description: "To‘liq to‘lov yoki nasiya, kelishilgan summa va tan narxi.",
      done: !!terms,
      content: orderId ? <OrderPayments plain part="terms" endpoint={endpoint} cancelled={!!cancelled} onChanged={refresh} /> : null,
    },
    ...(fundingOn
      ? [
          {
            id: "investors",
            title: "Investorlar",
            description: "Tan narxini qaysi investorlar qoplaydi. Summa to‘liq taqsimlanadi.",
            done: fundingDone,
            skippable: true,
            content:
              orderId && principal !== null ? (
                <OrderFunding plain endpoint={endpoint} locked={locked} cash={!installment} onChanged={refresh} />
              ) : (
                <p className="text-sm text-muted-foreground">Tan narxi kiritilmagan. Investorlarni keyin, tan narxini saqlagach biriktirasiz.</p>
              ),
          } satisfies FlowStep,
        ]
      : []),
    {
      id: "review",
      title: "Yakun",
      description: "Buyurtma saqlandi. To‘lov qabul qilish va sotuvni tasdiqlash buyurtma sahifasida.",
      done: false,
      content: (
        <SummaryList
          rows={[
            ["Mahsulot", productText ?? "—"],
            ["Xaridor", buyer ? `${buyer.name}, ${buyer.phone_masked}` : customersOff ? "Modul o‘chirilgan" : "Biriktirilmagan"],
            [
              "To‘lov",
              terms ? (
                <>
                  {installment ? `Nasiya, ${terms.term_months} oy · ` : "To‘liq · "}
                  <Money value={terms.agreed_total_uzs} />
                </>
              ) : (
                "Kiritilmagan"
              ),
            ],
            ...(fundingOn
              ? ([
                  [
                    "Investorlar",
                    principal === null ? (
                      "—"
                    ) : (
                      <>
                        <Money value={funded} /> / <Money value={principal} />
                      </>
                    ),
                  ],
                ] as [string, ReactNode][])
              : []),
          ]}
        />
      ),
    },
  ];
  const last = steps.length - 1;

  // Where to start when the page opens on an existing order: the first unfinished step.
  const firstOpen = steps.findIndex(s => !s.done);
  const index = active ?? (orderId && !progress.ready ? 0 : Math.max(0, firstOpen));
  const step = steps[Math.min(index, last)];

  // When the step on screen gets saved, move on by itself: one less click per step.
  const wasDone = useRef<{ id: string; done: boolean } | null>(null);
  useEffect(() => {
    const prev = wasDone.current;
    wasDone.current = { id: step.id, done: step.done };
    if (prev && prev.id === step.id && !prev.done && step.done && index < last) setActive(index + 1);
  }, [step.id, step.done, index, last]);

  const state: StepperState = {
    index,
    count: steps.length,
    step,
    isFirst: index === 0,
    isLast: index === last,
    busy: false,
    error: "",
    next: async () => setActive(Math.min(last, index + 1)),
    back: () => setActive(Math.max(0, index - 1)),
    goTo: i => i >= 0 && i <= last && (i < index || steps[i].done) && setActive(i),
  };

  const canNext = step.done || step.skippable;
  const nextLabel = step.done || !step.skippable ? "Davom etish" : "Keyinroq";

  return (
    <>
      <Back />
      <PageHeader title="Yangi buyurtma" />
      {orderId && loadError ? (
        <ErrorState message={loadError} onRetry={refresh} />
      ) : orderId && (!progress.ready || !detail) ? (
        <LoadingBlock rows={4} label="Buyurtma yuklanmoqda" />
      ) : (
        <div className="flex max-w-3xl flex-col gap-6">
          <StepperProgress steps={steps} state={state} isDone={i => steps[i].done} />
          <div className="flex flex-col gap-1">
            <p className="text-xs text-muted-foreground tabular-nums">
              {index + 1} / {steps.length}
            </p>
            <h2 className="font-heading text-base font-semibold text-balance">{step.title}</h2>
            {step.description && <p className="max-w-prose text-sm text-pretty text-muted-foreground">{step.description}</p>}
          </div>
          {/* key: each step mounts fresh. Section refresh buttons are hidden: the flow reloads by itself. */}
          <div key={step.id} className="flex min-w-0 flex-col gap-4 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1 motion-safe:duration-200 [&_[data-section-action]]:hidden">
            {step.content}
          </div>
          {orderId && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
              <div>
                {!state.isFirst && (
                  <Button type="button" variant="ghost" onClick={state.back}>
                    <ArrowLeftIcon data-icon="inline-start" />
                    Ortga
                  </Button>
                )}
              </div>
              {state.isLast ? (
                <Link href={"/staff/orders/" + orderId} className={buttonVariants({})}>
                  Buyurtma sahifasiga o‘tish
                  <ArrowRightIcon data-icon="inline-end" />
                </Link>
              ) : (
                <Button type="button" variant={step.done ? "default" : "outline"} disabled={!canNext} onClick={() => void state.next()}>
                  {nextLabel}
                  <ArrowRightIcon data-icon="inline-end" />
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}

export default function StaffNew() {
  return (
    <Suspense fallback={<LoadingBlock rows={4} label="Yuklanmoqda" />}>
      <NewOrder />
    </Suspense>
  );
}
