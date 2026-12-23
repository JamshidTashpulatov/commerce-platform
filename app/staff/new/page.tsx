"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRightIcon, CheckCircle2Icon, MinusIcon, PlusIcon } from "lucide-react";
import { toast } from "sonner";
import { BackLink, EmptyState, ErrorState, LoadingBlock, Money, MoneyInput, Notice, PageHeader, SummaryList, TableFrame, TextField, errorText, formatDay, tashkentToday } from "@/components/admin/kit";
import { Choice, Segmented } from "@/components/admin/choice";
import { FormRow } from "@/components/admin/form-layout";
import { InvestorAllocator, type AllocatorInvestor } from "@/components/admin/investor-allocator";
import { phoneAllowed, phoneEmpty, phoneLabel } from "@/components/admin/customer-phone";
import { BuyerPicker, passportOk, type Buyer, type BuyerRecord } from "@/components/admin/new-order-buyer";
import { ScheduleExport } from "@/components/admin/schedule-export";
import { loadContract } from "@/components/admin/contract";
import { Stepper, type StepDef } from "@/components/admin/stepper";
import { paymentMethods } from "@/components/admin/order-payments";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { buildSchedule } from "@/lib/installment-schedule";
import { minimumInitial, priceInstallment, type PricingPolicy } from "@/lib/installment-pricing";
import { formatMoney } from "@/lib/money";
import { staffFetch, type StaffOrder, type StaffVariant } from "@/lib/staff-client";

type Setup = { pricing_policy: PricingPolicy | null; customers_enabled: boolean; schedule_enabled: boolean; investors: AllocatorInvestor[] | null };
const validSum = (s: string) => /^(0|[1-9][0-9]{0,8})$/.test(s);
const positive = (s: string) => validSum(s) && BigInt(s) > BigInt(0);
const variantLabel = (v: StaffVariant) => [v.name, v.storage_label, v.color].filter(Boolean).join(" · ");
const zero = BigInt(0);

/** The same day next month (the last day when the month is shorter): the default first due date. */
function nextMonth(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d, last))).toISOString().slice(0, 10);
}

/**
 * A new order in four steps: product, buyer, payment (with investors and the initial payment), schedule.
 * A cash sale ends at the payment step. Nothing is written until the last button; it then creates the
 * order, links the buyer, saves the terms and investors, records the payment, builds the schedule and
 * confirms the sale, in turn. If one call fails, the same button picks up where it stopped.
 */
function NewOrder({ variants, setup }: { variants: StaffVariant[]; setup: Setup }) {
  const router = useRouter();
  const today = tashkentToday();
  const [variantId, setVariantId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [buyer, setBuyer] = useState<Buyer>(null);
  const [type, setType] = useState<"cash" | "installment">("cash");
  // The agreed sum follows the price, and the cash received follows the agreed sum, until someone types their own.
  const [total, setTotal] = useState<string | null>(null);
  const [received, setReceived] = useState<string | null>(null);
  // In an installment the cost starts as the agreed price, and the initial payment as the policy minimum, until someone types their own.
  const [costInput, setCost] = useState<string | null>(null);
  const [initialInput, setInitial] = useState<string | null>(null);
  const [months, setMonths] = useState(6);
  const [first, setFirst] = useState(() => nextMonth(today));
  const [method, setMethod] = useState("cash");
  const [entries, setEntries] = useState<Record<string, string>>({});
  // "Qarzga": an instalment sold without investors; its payments wait on the Qarzlar page.
  const [debtChoice, setDebtChoice] = useState(false);
  const [createdId, setCreatedId] = useState("");
  const [buyerSaved, setBuyerSaved] = useState(false);
  const [finished, setFinished] = useState<{ facts: [string, string][]; rows: { sequence_no: number; due_date: string; amount_uzs: string }[] } | null>(null);
  const progress = useRef<{ order?: string; customer?: string; linked?: boolean; terms?: boolean; funding?: boolean; receipt?: boolean; schedule?: boolean; sale?: boolean }>({});
  const orderKey = useRef("");
  const receiptKey = useRef("");

  const variant = variants.find(v => v.id === variantId);
  const max = Math.min(100, variant?.quantity ?? 1);
  const quantityOk = Number.isSafeInteger(quantity) && quantity >= 1 && quantity <= max;
  const productTotal = variant ? BigInt(variant.price_uzs) * BigInt(quantityOk ? quantity : 1) : zero;
  const agreed = total ?? (variant ? productTotal.toString() : "");
  const paid = received ?? agreed;
  const policy = setup.pricing_policy;
  const locked = !!createdId;
  const installment = type === "installment";
  const cost = costInput ?? (installment ? agreed : "");
  const initial = initialInput ?? (installment && policy && positive(cost) ? minimumInitial(BigInt(cost), policy).toString() : "0");
  const product = variant ? `${variantLabel(variant)}${quantity > 1 ? ` · ${quantity} dona` : ""}` : "—";

  let quote: ReturnType<typeof priceInstallment> | null = null;
  if (installment && policy && positive(cost) && validSum(initial))
    try {
      quote = priceInstallment(BigInt(cost), BigInt(initial), months, policy);
    } catch {}
  let schedule: ReturnType<typeof buildSchedule> = [];
  if (quote)
    try {
      schedule = buildSchedule(BigInt(quote.total), BigInt(quote.initial), months, first);
    } catch {}
  const suggested = installment && policy && positive(cost) ? minimumInitial(BigInt(cost), policy) : null;
  const initialBad = installment && positive(cost) && validSum(initial) && BigInt(initial) >= BigInt(cost);
  const cashCostBad = !installment && cost !== "" && !positive(cost);
  const paidBad = !installment && validSum(paid) && validSum(agreed) && BigInt(paid) > BigInt(agreed);
  const buyerName = buyer?.kind === "existing" ? `${buyer.customer.name}, ${phoneLabel(buyer.customer.phone_masked)}` : buyer?.kind === "new" ? `${buyer.name.trim()}, ${phoneEmpty(buyer.phone) ? phoneLabel(null) : buyer.phone}` : "";
  const buyerHasPassport = buyer?.kind === "existing" ? buyer.customer.has_passport : buyer?.kind === "new" ? !!buyer.passport : false;

  // Investors cover the cost exactly; none chosen is allowed and leaves them for later.
  const investors = setup.investors;
  const principal = positive(cost) ? BigInt(cost) : null;
  const debt = installment && !!investors && debtChoice;
  const chosen = debt ? [] : Object.entries(entries).filter(([, v]) => positive(v || "0"));
  const allocated = chosen.reduce((n, [, v]) => n + BigInt(v), zero);
  const overInvestor = chosen.some(([id, v]) => !investors?.some(i => i.account_id === id && BigInt(v) <= BigInt(i.available_for_order_uzs)));

  const setQty = (n: number) => {
    setQuantity(n);
    // A typed price was for the old quantity; go back to the catalogue price.
    setTotal(null);
    orderKey.current = "";
  };

  async function checkBuyer() {
    if (buyer?.kind !== "new") return;
    if (buyer.name.trim().length < 2) return "Mijozning ismini kiriting.";
    if (!phoneAllowed(buyer.phone)) return "Mijozning telefon raqamini to‘liq kiriting yoki bo‘sh qoldiring.";
    if (buyer.passport && !passportOk(buyer.passport)) return "Pasport yoki ID raqami 6–20 ta harf va raqamdan iborat bo‘ladi.";
    if (phoneEmpty(buyer.phone)) return;
    // A number that already has a buyer: pick that record instead of failing at the very end.
    const d = await staffFetch<{ customer: BuyerRecord | null }>("/api/admin/customers", "POST", { action: "find", phone: buyer.phone });
    if (d.customer) {
      setBuyer({ kind: "existing", customer: d.customer });
      return "Bu raqamli mijoz bazada bor, u tanlandi. Tekshirib, davom eting.";
    }
  }

  function checkPayment() {
    if (installment) {
      if (!policy) return "Nasiya stavkalari serverda sozlanmagan.";
      if (!setup.schedule_enabled) return "Nasiya jadvali serverda yoqilmagan.";
      if (!buyer || !buyerHasPassport) return "Nasiya uchun pasporti kiritilgan mijoz kerak. «Mijoz» qadamiga qayting.";
      if (!positive(cost)) return "Tan narxini kiriting.";
      if (initialBad) return "Boshlang‘ich to‘lov tan narxidan kam bo‘lishi kerak.";
      if (!quote) return "Muddat 1 oydan 60 oygacha bo‘ladi.";
    } else {
      if (!positive(agreed)) return "Narxni 1-qadamda kiriting.";
      if (cashCostBad) return "Tan narxini to‘g‘ri kiriting yoki bo‘sh qoldiring.";
      if (!validSum(paid) || paidBad) return "Olingan summa kelishilgan summadan oshmasligi kerak.";
    }
    if (chosen.length) {
      if (principal === null || allocated !== principal) return "Investorlar ulushi tan narxiga teng bo‘lishi kerak yoki investorlarni olib tashlang.";
      if (overInvestor) return "Investorning bo‘sh kapitali yetmaydi.";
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
      await step("mijoz", async () => {
        if (buyer.kind === "new" && !done.customer) {
          const d = await staffFetch<{ customer: BuyerRecord }>("/api/admin/customers", "POST", { action: "create", name: buyer.name.trim(), phone: phoneEmpty(buyer.phone) ? "" : buyer.phone, relation: buyer.relation.trim(), passport: buyer.passport });
          done.customer = d.customer.id;
        }
        await staffFetch(endpoint + "/customer", "PUT", { customerId: buyer.kind === "existing" ? buyer.customer.id : done.customer });
        done.linked = true;
        setBuyerSaved(true);
      });
    if (!done.terms)
      await step("to‘lov shartlari", async () => {
        await staffFetch(endpoint + "/payments", "POST", { action: "terms", type, total: installment ? "0" : agreed, cost, months, initial: installment ? initial : "0" });
        done.terms = true;
      });
    if (debt && !done.funding)
      await step("«Qarzga» belgisi", async () => {
        await staffFetch(endpoint + "/funding", "PATCH", { debt: true });
        done.funding = true;
      });
    if (chosen.length && !done.funding)
      await step("investorlar", async () => {
        await staffFetch(endpoint + "/funding", "PUT", { allocations: chosen.map(([accountId, amount]) => ({ accountId, amount: BigInt(amount).toString() })) });
        done.funding = true;
      });
    const amount = installment ? initial : paid;
    if (positive(amount) && !done.receipt)
      await step("to‘lov", async () => {
        receiptKey.current ||= crypto.randomUUID();
        await staffFetch(endpoint + "/payments", "POST", { action: "receipt", amount, method, date: today, key: receiptKey.current });
        done.receipt = true;
      });
    if (installment && !done.schedule)
      await step("to‘lov jadvali", async () => {
        await staffFetch(endpoint + "/installments", "POST", { action: "activate", months, firstDate: first });
        done.schedule = true;
      });
    if (!done.sale)
      await step("sotuv", async () => {
        const d = await staffFetch<{ order: StaffOrder }>(endpoint);
        await staffFetch(endpoint + "/sale", "POST", { revision: d.order.revision });
        done.sale = true;
      });
    toast.success("Buyurtma yaratildi.");
    if (installment && quote)
      setFinished({
        facts: [
          ["Mijoz", buyerName],
          ["Nasiya jami", formatMoney(quote.total)],
          ["Boshlang‘ich to‘lov", formatMoney(quote.initial)],
          ["Muddat", `${months} oy`],
        ],
        rows: schedule,
      });
    else router.push("/staff/orders/" + done.order);
  }

  if (finished && createdId)
    return (
      <div className="flex max-w-3xl flex-col gap-5 rounded-xl border bg-card p-5">
        <div className="flex items-start gap-3">
          <CheckCircle2Icon className="mt-0.5 size-5 shrink-0 text-success" />
          <div className="flex flex-col gap-1">
            <h2 className="font-heading text-base font-semibold">Buyurtma yaratildi</h2>
            <p className="text-sm text-muted-foreground">Mahsulot ombordan chiqarildi, to‘lov jadvali tuzildi. Jadvalni mijozga berish uchun yuklab oling.</p>
          </div>
        </div>
        <SummaryList copy rows={finished.facts} />
        <ScheduleTable rows={finished.rows} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <ScheduleExport load={() => loadContract(createdId)} />
          <Link href={"/staff/orders/" + createdId} className={buttonVariants()}>
            Buyurtma sahifasi
            <ArrowRightIcon data-icon="inline-end" />
          </Link>
        </div>
      </div>
    );

  const steps: StepDef[] = [
    {
      id: "product",
      title: "Mahsulot",
      description: "Nima sotilyapti va nechta.",
      validate: () => {
        if (!variant) return "Mahsulotni tanlang.";
        if (!quantityOk) return `Miqdor 1 dan ${max} gacha bo‘ladi.`;
        if (!installment && !positive(agreed)) return "Narxni kiriting.";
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
          {variant && quantityOk && (
            <TextField
              label="Narxi"
              description={total !== null && total !== productTotal.toString() ? <>Katalog narxi <Money value={productTotal} />. <button type="button" className="underline underline-offset-2 hover:text-foreground" disabled={locked} onClick={() => setTotal(null)}>Qaytarish</button></> : "Kelishilgan narx boshqacha bo‘lsa, o‘zgartiring."}
            >
              {id => <MoneyInput id={id} name="total" value={agreed} disabled={locked} onChange={setTotal} />}
            </TextField>
          )}
        </>
      ),
    },
    {
      id: "buyer",
      title: "Mijoz",
      description: "Telefon yoki ism bo‘yicha toping yoki yangisini kiriting. Nasiya uchun pasport kerak.",
      validate: checkBuyer,
      content: setup.customers_enabled ? <BuyerPicker value={buyer} onChange={setBuyer} disabled={buyerSaved} /> : <Notice tone="warning">Mijozlar moduli o‘chirilgan. Faqat to‘liq to‘lovli buyurtma mijozsiz yaratiladi.</Notice>,
    },
    {
      id: "pay",
      title: "To‘lov",
      description: installment ? "Hisob-kitob, investorlar va boshlang‘ich to‘lov." : "Kelishilgan summa, investorlar va olingan to‘lov.",
      validate: checkPayment,
      content: (
        <>
          <Segmented name="type" aria-label="To‘lov turi" className="sm:max-w-xs" value={type} disabled={locked} onValueChange={v => setType(v as "cash" | "installment")} options={[{ value: "cash", label: "To‘liq to‘lov" }, { value: "installment", label: "Nasiya" }]} />
          {!installment ? (
            <FormRow>
              <TextField label="Narxi" description="1-qadamda kelishilgan.">
                {id => <Input id={id} value={positive(agreed) ? formatMoney(agreed) : "—"} readOnly disabled className="tabular-nums" />}
              </TextField>
              <TextField label="Tan narxi" description="Investor biriktirilsa, kerak." error={cashCostBad ? "Tan narxini to‘g‘ri kiriting." : undefined}>
                {id => <MoneyInput id={id} name="cost" value={cost} disabled={locked} onChange={setCost} />}
              </TextField>
            </FormRow>
          ) : !policy ? (
            <Notice tone="warning">Nasiya stavkalari serverda sozlanmagan. Hozircha faqat to‘liq to‘lov.</Notice>
          ) : (
            <>
              {(!buyer || !buyerHasPassport) && <Notice tone="warning">Nasiya uchun pasporti kiritilgan mijoz kerak. «Mijoz» qadamida tanlang yoki qo‘shing.</Notice>}
              <FormRow cols={3}>
                <TextField
                  label="Tan narxi"
                  description={
                    costInput !== null && costInput !== agreed && positive(agreed) ? (
                      <>
                        Mahsulot narxi <Money value={agreed} />.{" "}
                        <button type="button" className="underline underline-offset-2 hover:text-foreground" disabled={locked} onClick={() => { setCost(null); setInitial(null); }}>
                          Qaytarish
                        </button>
                      </>
                    ) : (
                      "Mahsulot narxidan olindi."
                    )
                  }
                >
                  {id => (
                    <MoneyInput
                      id={id}
                      name="cost"
                      value={cost}
                      disabled={locked}
                      onChange={value => {
                        setCost(value);
                        setInitial(null);
                      }}
                    />
                  )}
                </TextField>
                <TextField label="Boshlang‘ich to‘lov" description={suggested !== null ? <>Tavsiya <Money value={suggested} /> ({policy.minimumInitialBps / 100}%). Kamroq yoki 0 ham bo‘ladi.</> : undefined} error={initialBad ? "Tan narxidan kam bo‘lishi kerak." : undefined}>
                  {id => <MoneyInput id={id} name="initial" value={initial} disabled={locked} onChange={setInitial} />}
                </TextField>
                <TextField label="Muddat, oy">{id => <Input id={id} name="months" type="number" inputMode="numeric" min={1} max={60} className="tabular-nums" value={months} disabled={locked} onChange={e => setMonths(Number(e.target.value))} />}</TextField>
              </FormRow>
              {quote && (
                <SummaryList copy
                  rows={[
                    ["Qolgan tan narxi", <Money key="a" value={quote.principal} />],
                    ["Ustama, oyiga " + policy.monthlyMarkupBps / 100 + "%", <Money key="b" value={quote.markup} />],
                    ["Nasiya jami", <Money key="c" value={quote.total} className="font-semibold" />],
                    ["Oylik to‘lov", schedule.length ? <Money key="m" value={schedule[0].amount_uzs} /> : "—"],
                  ]}
                />
              )}
            </>
          )}

          {investors && principal !== null && (
            <div className="flex flex-col gap-3 border-t pt-4">
              <h3 className="text-sm font-semibold">
                Investorlar
              </h3>
              {installment && (
                <Field orientation="horizontal">
                  <Checkbox id="new-order-debt" checked={debtChoice} disabled={locked} onCheckedChange={v => setDebtChoice(v === true)} />
                  <FieldContent>
                    <FieldLabel htmlFor="new-order-debt">Qarzga</FieldLabel>
                    <FieldDescription>Investorlar hozir belgilanmaydi. Buyurtma «Qarzlar» sahifasiga tushadi; investorlarda pul paydo bo‘lgach, o‘sha yerda ularga taqsimlanadi.</FieldDescription>
                  </FieldContent>
                </Field>
              )}
              {!debt && <InvestorAllocator investors={investors} principal={principal} entries={entries} onChange={setEntries} disabled={locked} />}
            </div>
          )}

          {(!installment || positive(initial)) && (
            <div className="flex flex-col gap-3 border-t pt-4">
              <h3 className="text-sm font-semibold">{installment ? "Boshlang‘ich to‘lov" : "Olingan to‘lov"}</h3>
              {installment ? (
                <p className="text-sm text-muted-foreground">
                  Bugun <Money value={initial} /> qabul qilinadi.
                </p>
              ) : (
                <TextField label="Olingan summa" description="Bugun qabul qilingan. To‘liq bo‘lmasa, qoldig‘ini keyin qo‘shasiz." error={paidBad ? "Kelishilgan summadan oshmasligi kerak." : undefined}>
                  {id => <MoneyInput id={id} name="received" value={paid} disabled={locked} onChange={value => setReceived(value)} />}
                </TextField>
              )}
              <Segmented name="method" aria-label="To‘lov usuli" className="sm:max-w-md" value={method} disabled={locked} onValueChange={setMethod} options={Object.entries(paymentMethods).map(([value, label]) => ({ value, label }))} />
            </div>
          )}
          {!installment && <p className="text-sm text-muted-foreground">«Buyurtmani yaratish» bosilganda to‘lov qayd etiladi va mahsulot ombordan chiqariladi.</p>}
        </>
      ),
    },
    ...(installment
      ? [
          {
            id: "schedule",
            title: "Jadval",
            description: "Oylik to‘lovlar jadvali. Yaratilgach, uni Rasm yoki PDF qilib yuklab olasiz.",
            validate: () => {
              if (first <= today) return "Birinchi oylik to‘lov bugundan keyin bo‘lishi kerak.";
              if (!schedule.length) return "Birinchi to‘lov sanasini tekshiring.";
            },
            content: (
              <>
                <TextField label="Birinchi oylik to‘lov sanasi" className="sm:max-w-xs">
                  {id => <Input id={id} name="first" type="date" min={today} value={first} disabled={locked} onChange={e => setFirst(e.target.value)} />}
                </TextField>
                <SummaryList copy
                  rows={[
                    ["Mahsulot", product],
                    ["Mijoz", buyerName || "—"],
                    ["Nasiya jami", <Money key="t" value={quote?.total ?? "0"} className="font-semibold" />],
                    ["Boshlang‘ich to‘lov", <Money key="i" value={initial} />],
                    ...((chosen.length ? [["Investorlar", `${chosen.length} ta`]] : []) as [string, ReactNode][]),
                  ]}
                />
                <ScheduleTable rows={schedule} />
                <p className="text-sm text-muted-foreground">«Buyurtmani yaratish» bosilganda to‘lov qayd etiladi, jadval tuziladi va mahsulot ombordan chiqariladi.</p>
              </>
            ),
          } satisfies StepDef,
        ]
      : []),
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

function ScheduleTable({ rows }: { rows: { sequence_no: number; due_date: string; amount_uzs: string }[] }) {
  if (!rows.length) return null;
  const sum = rows.reduce((n, r) => n + BigInt(r.amount_uzs), zero);
  return (
    <TableFrame>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-16">Oy</TableHead>
            <TableHead>Sana</TableHead>
            <TableHead className="text-right">Summa</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(r => (
            <TableRow key={r.sequence_no}>
              <TableCell className="tabular-nums">{r.sequence_no}</TableCell>
              <TableCell>{formatDay(r.due_date)}</TableCell>
              <TableCell className="text-right">
                <Money value={r.amount_uzs} />
              </TableCell>
            </TableRow>
          ))}
          <TableRow>
            <TableCell className="font-medium">Jami</TableCell>
            <TableCell />
            <TableCell className="text-right font-medium">
              <Money value={sum} />
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </TableFrame>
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
        <ErrorState
          message={error}
          onRetry={() => {
            setError("");
            setAttempt(a => a + 1);
          }}
        />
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
