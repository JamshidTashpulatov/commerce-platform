"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { EllipsisIcon } from "lucide-react";
import { toast } from "sonner";
import { ActionDialog, BackLink, ConfirmDialog, ErrorState, InlineError, LoadingBlock, Money, Figure, Figures, Notice, StatusBadge, TableFrame, errorText, formatDay, formatStamp, isAdminRole, useStaffRole } from "@/components/admin/kit";
import { Block, InvestorsBlock, PaymentsBlock } from "@/components/admin/order-blocks";
import { OrderCapitalReturns } from "@/components/admin/order-capital-returns";
import { phoneLabel } from "@/components/admin/customer-phone";
import { CustomerRatingCard } from "@/components/admin/customer-rating";
import { OrderCustomer, customersOffText } from "@/components/admin/order-customer";
import { OrderFunding } from "@/components/admin/order-funding";
import { OrderFundingMode, fundingModeHints } from "@/components/admin/order-funding-mode";
import { OrderInstallments } from "@/components/admin/order-installments";
import { ScheduleExport } from "@/components/admin/schedule-export";
import { loadContract } from "@/components/admin/contract";
import { OrderPayments } from "@/components/admin/order-payments";
import { useOrderProgress } from "@/components/admin/order-progress";
import { OrderReviews } from "@/components/admin/order-reviews";
import { OrderWebsite } from "@/components/admin/order-website";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { sourceLabels, staffFetch, type StaffItem, type StaffOrder } from "@/lib/staff-client";
import { orderState } from "@/components/admin/order-status";
import { toneFor } from "@/lib/ui/status-tone";

type Detail = { order: StaffOrder; items: StaffItem[] };
/** The one thing open in a dialog. Every action is a short dialog over the page, never a permanent section. */
type Sheet = { kind: "customer" | "terms" | "receipt" | "funding" | "mode" | "returns" | "schedule" } | { kind: "month"; id: string } | { kind: "correct"; of: "manual" | "month"; id: string } | null;


export default function StaffOrderDetails() {
  const { id } = useParams<{ id: string }>();
  const role = useStaffRole();
  const admin = isAdminRole(role);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [confirmSale, setConfirmSale] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const pending = useRef(false);
  const endpoint = "/api/admin/orders/" + encodeURIComponent(id);

  const loadDetail = useCallback(
    async (signal?: AbortSignal) => {
      setLoadError("");
      try {
        const data = await staffFetch<Detail>(endpoint, "GET", undefined, signal);
        if (!signal?.aborted) setDetail(data);
      } catch (e) {
        if (signal?.aborted) return;
        setDetail(null);
        setLoadError(errorText(e, "Buyurtmani yuklab bo‘lmadi"));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [endpoint]
  );
  // First paint: the order and its progress load side by side (the progress hook starts on its own).
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void loadDetail(controller.signal);
    return () => controller.abort();
  }, [loadDetail]);
  // After an action: reload both; bumping `version` re-runs the progress reads.
  const refresh = useCallback(async () => {
    setVersion(v => v + 1);
    await loadDetail();
  }, [loadDetail]);

  const { progress: p } = useOrderProgress(endpoint, version, true);

  async function mutate(method: string, path: string, body: Record<string, unknown>, success: string) {
    if (pending.current || !detail) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await staffFetch(path, method, { ...body, revision: detail.order.revision });
      toast.success(success);
      await refresh();
    } catch (e) {
      setError(errorText(e, "Saqlash imkoni bo‘lmadi"));
    } finally {
      setConfirmSale(false);
      setConfirmCancel(false);
      pending.current = false;
      setBusy(false);
    }
  }

  if (loading)
    return (
      <>
        <BackLink href="/staff">Buyurtmalar</BackLink>
        <LoadingBlock rows={6} label="Buyurtma yuklanmoqda" />
      </>
    );
  if (!detail)
    return (
      <>
        <BackLink href="/staff">Buyurtmalar</BackLink>
        <ErrorState title="Buyurtma ochilmadi" message={loadError || "Buyurtma topilmadi"} onRetry={() => void refresh()} />
      </>
    );

  const o = detail.order;
  const cancelled = o.request_status === "cancelled";
  const sold = o.sale_status === "sold";
  const refreshQuiet = () => void refresh();
  const close = () => setSheet(null);
  const done = () => {
    setSheet(null);
    refreshQuiet();
  };
  const setStatus = (status: string, message: string) => void mutate("PATCH", endpoint, { status }, message);

  // Where the order stands, read from the same data the blocks show.
  const terms = p.payments?.terms ?? null;
  const installment = terms?.payment_type === "installment";
  const linked = p.customer?.linked ?? null;
  const itemsTotal = detail.items.reduce((sum, item) => sum + BigInt(item.unit_price_uzs) * BigInt(item.quantity), BigInt(0));
  const total = terms ? BigInt(terms.agreed_total_uzs) : itemsTotal;
  const paid = BigInt(p.payments?.received_uzs ?? "0");
  const firstTarget = terms ? BigInt(installment ? terms.initial_due_uzs : terms.agreed_total_uzs) : BigInt(0);
  const manualReceived = BigInt(p.payments?.manual_received_uzs ?? "0");
  // An instalment may be agreed without an initial payment: then there is nothing to receive or return before the schedule.
  const noInitial = installment && firstTarget === BigInt(0);
  const firstPaid = !!terms && manualReceived >= firstTarget && (firstTarget > BigInt(0) || noInitial);
  const principal = p.funding?.principal ? BigInt(p.funding.principal) : null;
  const funded = (p.funding?.allocations ?? []).reduce((n, a) => n + BigInt(a.amount_uzs), BigInt(0));
  const fundingDone = principal !== null && funded === principal;
  const contract = p.installments?.contract ?? null;
  const settled = installment ? contract?.status === "settled" : !!terms && paid >= total;
  const nextMonth = contract?.status === "active" ? p.installments?.schedule.find(r => r.state !== "paid") : undefined;
  const unposted = (p.returns?.receipts ?? []).filter(r => !r.posted).length;
  // A hand-typed split that is off the proportion keeps the return open until the administrator corrects it.
  const correctionPending = !!p.returns?.correction;
  const canPostReturns = installment && !!p.returns?.canPost && sold && fundingDone && (unposted > 0 || correctionPending);
  const website = p.website?.checkout ?? null;
  // A website order is paid for privately or by the investors; the administrator chooses before the sale.
  const mode = p.funding?.enabled && p.funding.mode?.website ? p.funding.mode : null;
  const privateOrder = mode?.value === "private";
  const modeMissing = !!mode && !mode.value;
  // "Qarzga": sold before any investor pays; investors are assigned later on the Qarzlar page.
  const openDebt = !!p.funding?.debt?.value;
  const first = detail.items[0];

  // One status for the whole order. The three underlying fields stay in the data and appear as small facts.
  const status = orderState({ ...o, payment_type: terms?.payment_type, contract_status: contract?.status });

  // The next thing to do, chosen from the order's state. Everything else stays reachable in its block.
  type Step = { label: string; done: boolean; action?: { label: string; run: () => void }; skip?: boolean };
  const steps: Step[] = [
    { label: "Xaridor", done: !!linked, skip: !p.customer || !p.customer.enabled, action: { label: "Xaridorni biriktirish", run: () => setSheet({ kind: "customer" }) } },
    { label: "Shartlar", done: !!terms, action: { label: "To‘lov shartlari", run: () => setSheet({ kind: "terms" }) } },
    { label: installment ? "Boshlang‘ich to‘lov" : "To‘lov", done: firstPaid, skip: noInitial, action: { label: "To‘lov qo‘shish", run: () => setSheet({ kind: "receipt" }) } },
    { label: "Hisob", done: !modeMissing, skip: !mode, action: admin && mode?.changeable ? { label: "Hisobni tanlash", run: () => setSheet({ kind: "mode" }) } : undefined },
    // Only the administrator assigns investors, so a seller's next action moves on.
    { label: openDebt ? "Investorlar (qarzga)" : "Investorlar", done: fundingDone || openDebt, skip: principal === null || !p.funding?.enabled || privateOrder || (modeMissing && !openDebt), action: admin && !sold ? { label: "Investorlarni biriktirish", run: () => setSheet({ kind: "funding" }) } : undefined },
    { label: "Sotuv", done: sold, action: { label: "Sotuvni tasdiqlash", run: () => setConfirmSale(true) } },
    { label: "Jadval", done: !!contract, skip: !installment, action: { label: "Nasiya jadvalini yaratish", run: () => setSheet({ kind: "schedule" }) } },
    { label: "Oylik to‘lovlar", done: contract?.status === "settled", skip: !installment, action: nextMonth ? { label: "To‘lov qo‘shish", run: () => setSheet({ kind: "month", id: nextMonth.id }) } : undefined },
  ].filter(s => !s.skip);
  const next = cancelled ? undefined : (canPostReturns ? { label: "Qaytim", done: false, action: { label: correctionPending && !unposted ? "Qaytim taqsimotini tuzatish" : "Kapital qaytimini tasdiqlash", run: () => setSheet({ kind: "returns" }) } } : undefined) ?? steps.find(s => !s.done && s.action);

  return (
    <>
      <div className="flex flex-col gap-1">
        <BackLink href="/staff">Buyurtmalar</BackLink>
        <header className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <h1 className="font-heading text-xl font-semibold tracking-tight text-balance">
                {first ? first.name : "Buyurtma"}
                {detail.items.length > 1 && <span className="font-normal text-muted-foreground"> va yana {detail.items.length - 1} ta</span>}
              </h1>
              <StatusBadge tone={status.tone} dot>
                {status.label}
              </StatusBadge>
            </div>
            <p className="text-sm text-pretty text-muted-foreground">
              {first && [first.storage_label, first.color, first.quantity > 1 ? first.quantity + " dona" : null].filter(Boolean).map(part => part + " · ")}
              <span className="tabular-nums">№{o.number}</span> · {formatStamp(o.created_at)} · {sourceLabels[o.source]}
              {website ? " · " + website.reference : ""}
            </p>
            <p className="text-sm">
              {linked ? (
                <span className="font-medium">
                  {linked.name} <span className="font-normal text-muted-foreground tabular-nums">{phoneLabel(linked.phone_masked)}</span>
                </span>
              ) : website ? (
                <span className="font-medium">
                  {website.name} <span className="font-normal text-muted-foreground tabular-nums">{website.phone}</span>
                </span>
              ) : (
                <span className="text-muted-foreground">Xaridor biriktirilmagan</span>
              )}
            </p>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="icon" className="shrink-0" aria-label="Boshqa amallar" />}>
              <EllipsisIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-60">
              <DropdownMenuGroup>
                <DropdownMenuItem disabled={busy} onClick={refreshQuiet}>
                  Yangilash
                </DropdownMenuItem>
                {!sold && o.request_status === "in_progress" && (
                  <DropdownMenuItem disabled={busy} onClick={() => setStatus("new", "Buyurtma «Yangi» holatiga qaytarildi.")}>
                    «Yangi» holatiga qaytarish
                  </DropdownMenuItem>
                )}
                {cancelled && (
                  <DropdownMenuItem disabled={busy} onClick={() => setStatus("in_progress", "Buyurtma qayta ochildi.")}>
                    Qayta ochish
                  </DropdownMenuItem>
                )}
              </DropdownMenuGroup>
              {!sold && !cancelled && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuGroup>
                    <DropdownMenuItem variant="destructive" disabled={busy} onClick={() => setConfirmCancel(true)}>
                      Buyurtmani bekor qilish
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </header>
      </div>

      <Figures className="max-lg:grid-cols-3 max-lg:[&>*:last-child:nth-child(odd)]:col-span-1">
        <Figure label="Jami" value={<Money value={total} />} hint={terms ? (installment ? `Nasiya, ${terms.term_months} oy` : "To‘liq to‘lov") : "Shartlar yo‘q"} />
        <Figure label="To‘langan" value={<Money value={paid} />} />
        <Figure label="Qoldiq" value={<Money value={terms ? total - paid : null} />} tone={terms && total - paid > BigInt(0) ? undefined : "muted"} hint={nextMonth ? `Keyingi: ${formatDay(nextMonth.due_date)}` : undefined} />
      </Figures>

      {cancelled ? (
        <Notice tone="danger" title="Buyurtma bekor qilingan">
          Qayta ochish uchun yuqoridagi «Boshqa amallar» menyusidan foydalaning.
        </Notice>
      ) : !p.ready ? (
        <Skeleton className="h-16 w-full rounded-xl" />
      ) : next?.action ? (
        // Only the one thing left to do, if any. Everything else stays in its block below.
        <section aria-label="Keyingi amal" className="flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
          <p className="text-sm">
            <span className="text-muted-foreground">Keyingi: </span>
            <span className="font-medium">{next.label}</span>
          </p>
          <Button type="button" className="shrink-0 max-sm:w-full" disabled={busy} onClick={next.action.run}>
            {next.action.label}
          </Button>
        </section>
      ) : null}
      <InlineError message={error} />

      {p.website && <OrderWebsite request={p.website} />}

      {detail.items.length > 1 && (
        <Block title="Mahsulotlar">
          <TableFrame>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Mahsulot</TableHead>
                  <TableHead className="text-right">Miqdor</TableHead>
                  <TableHead className="text-right">Narxi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {detail.items.map(i => (
                  <TableRow key={i.variant_id}>
                    <TableCell className="font-medium whitespace-normal">
                      {i.name}
                      <span className="block font-normal text-muted-foreground">{[i.storage_label, i.color].filter(Boolean).join(" · ")}</span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{i.quantity}</TableCell>
                    <TableCell className="text-right">
                      <Money value={i.unit_price_uzs} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableFrame>
        </Block>
      )}

      {terms && p.payments && (
        <Block
          title="To‘lovlar"
          action={
            !p.payments.receipts.length && !p.payments.has_schedule && !cancelled ? (
              <Button type="button" variant="outline" onClick={() => setSheet({ kind: "terms" })}>
                Shartlarni o‘zgartirish
              </Button>
            ) : installment && !contract && !cancelled ? (
              <Button type="button" variant="outline" onClick={() => setSheet({ kind: "schedule" })}>
                Jadval yaratish
              </Button>
            ) : contract ? (
              <ScheduleExport load={() => loadContract(id)} />
            ) : undefined
          }
        >
          <PaymentsBlock progress={p} cancelled={cancelled} onPay={t => setSheet(t.kind === "manual" ? { kind: "receipt" } : { kind: "month", id: t.id })} onCorrect={r => setSheet({ kind: "correct", of: r.kind, id: r.id })} />
        </Block>
      )}

      {mode && (
        <Block
          title="Hisob"
          action={
            admin && mode.changeable && !cancelled ? (
              <Button type="button" variant="outline" onClick={() => setSheet({ kind: "mode" })}>
                {mode.value ? "O‘zgartirish" : "Tanlash"}
              </Button>
            ) : undefined
          }
        >
          {mode.value ? (
            <div className="flex flex-col gap-1 rounded-xl border p-4 text-sm">
              <span className="font-medium">{mode.value === "private" ? "Xususiy kassa" : "Investorlar"}</span>
              <span className="text-pretty text-muted-foreground">{fundingModeHints[mode.value]}</span>
            </div>
          ) : (
            <Notice tone="warning">Hisob tanlanmagan. Sotuvdan oldin «Xususiy» yoki «Investorlar»ni tanlang.</Notice>
          )}
        </Block>
      )}

      {terms && principal !== null && p.funding?.enabled && !privateOrder && (!modeMissing || openDebt) && (
        <Block
          title="Investorlar"
          action={
            admin ? (
              <span className="flex flex-wrap justify-end gap-2">
                {canPostReturns && (
                  <Button type="button" variant="outline" onClick={() => setSheet({ kind: "returns" })}>
                    {correctionPending && !unposted ? "Taqsimotni tuzatish" : "Qaytimni tasdiqlash"}
                  </Button>
                )}
                {!sold && !cancelled && (
                  <Button type="button" variant="outline" onClick={() => setSheet({ kind: "funding" })}>
                    {funded > BigInt(0) ? "O‘zgartirish" : "Biriktirish"}
                  </Button>
                )}
              </span>
            ) : undefined
          }
        >
          {openDebt ? (
            <Notice>
              Buyurtma qarzga belgilangan. To‘lovlar investorlarga taqsimlanmay turadi; investorlarni{" "}
              <Link href="/staff/debts" className="font-medium underline underline-offset-4">
                Qarzlar
              </Link>{" "}
              sahifasida biriktirasiz.
            </Notice>
          ) : (
            <InvestorsBlock data={p.investors} />
          )}
        </Block>
      )}

      {p.customer && (
        <Block
          title="Xaridor"
          action={
            p.customer.enabled && !cancelled && (!linked || (!linked.has_passport && !sold)) ? (
              <Button type="button" variant="outline" onClick={() => setSheet({ kind: "customer" })}>
                {linked ? "Pasport qo‘shish" : "Biriktirish"}
              </Button>
            ) : undefined
          }
        >
          {!p.customer.enabled ? (
            <Notice>{customersOffText}</Notice>
          ) : linked ? (
            <div className="flex flex-col gap-4 rounded-xl border p-4">
              <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-muted-foreground">Ism</dt>
                  <dd className="font-medium">{linked.name}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Telefon</dt>
                  <dd className="font-medium tabular-nums">{phoneLabel(linked.phone_masked)}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Pasport</dt>
                  <dd>
                    <StatusBadge tone={toneFor("requirement", linked.has_passport ? "ready" : "missing")}>{linked.has_passport ? "Kiritilgan" : "Kiritilmagan"}</StatusBadge>
                  </dd>
                </div>
              </dl>
              <div className="border-t pt-4">
                <CustomerRatingCard bare customerId={linked.id} warn={!sold} />
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Xaridor biriktirilmagan.</p>
          )}
        </Block>
      )}

      {admin && <OrderReviews orderId={o.id} version={version} hideEmpty />}

      <ActionDialog open={sheet?.kind === "customer"} title="Xaridor" onClose={close}>
        <OrderCustomer plain endpoint={endpoint} cancelled={cancelled} passportRequired={installment} onLinked={done} websiteContact={website && !linked ? { name: website.name, phone: website.phone, existing: !!p.website?.existing_customer } : null} />
      </ActionDialog>
      <ActionDialog open={sheet?.kind === "terms"} title="To‘lov shartlari" onClose={close}>
        <OrderPayments plain part="terms" endpoint={endpoint} cancelled={cancelled} onChanged={refreshQuiet} onDone={close} />
      </ActionDialog>
      <ActionDialog open={sheet?.kind === "receipt"} title={installment ? "Boshlang‘ich to‘lov" : "To‘lov qo‘shish"} onClose={close}>
        <OrderPayments plain part="form" endpoint={endpoint} cancelled={cancelled} onChanged={refreshQuiet} onDone={close} />
      </ActionDialog>
      <ActionDialog open={sheet?.kind === "funding"} title="Investorlar" onClose={close}>
        <OrderFunding plain endpoint={endpoint} locked={sold || cancelled} cash={!installment} onChanged={done} />
      </ActionDialog>
      <ActionDialog open={sheet?.kind === "mode"} title="Hisob" onClose={close}>
        <OrderFundingMode endpoint={endpoint} value={mode?.value ?? null} onSaved={done} />
      </ActionDialog>
      <ActionDialog open={sheet?.kind === "returns"} title="Kapital qaytimi" onClose={close}>
        <OrderCapitalReturns plain endpoint={endpoint} onChanged={refreshQuiet} version={version} />
      </ActionDialog>
      <ActionDialog open={sheet?.kind === "schedule"} title="Nasiya jadvali" onClose={close}>
        <OrderInstallments plain endpoint={endpoint} cancelled={cancelled} onChanged={done} onBuyerChanged={refreshQuiet} onPay={id => setSheet({ kind: "month", id })} onCorrect={id => setSheet({ kind: "correct", of: "month", id })} />
      </ActionDialog>
      {sheet?.kind === "month" && <OrderInstallments only="pay" target={sheet.id} endpoint={endpoint} cancelled={cancelled} onChanged={refreshQuiet} onDone={close} />}
      {sheet?.kind === "correct" && sheet.of === "month" && <OrderInstallments only="correct" target={sheet.id} endpoint={endpoint} cancelled={cancelled} onChanged={refreshQuiet} onDone={close} />}
      {sheet?.kind === "correct" && sheet.of === "manual" && <OrderPayments part="correct" target={sheet.id} endpoint={endpoint} cancelled={cancelled} onChanged={refreshQuiet} onDone={close} />}

      <ConfirmDialog open={confirmSale} onOpenChange={setConfirmSale} title="Sotuvni tasdiqlaysizmi?" description="Mahsulot ombordan chiqariladi. Bu amalni bekor qilib bo‘lmaydi." confirmLabel="Sotuvni tasdiqlash" busy={busy} onConfirm={() => void mutate("POST", endpoint + "/sale", {}, "Sotuv tasdiqlandi.")}>
        {modeMissing && <Notice tone="warning">Hisob tanlanmagan: avval «Xususiy» yoki «Investorlar»ni tanlang.</Notice>}
        {principal !== null && !fundingDone && !openDebt && !privateOrder && !modeMissing && <Notice tone="warning">Investorlar biriktirilmagan. Sotuvdan keyin ularni biriktirib bo‘lmaydi.</Notice>}
        {terms && !firstPaid && <Notice tone="warning">{installment ? "Boshlang‘ich to‘lov" : "To‘lov"} hali to‘liq qayd etilmagan.</Notice>}
      </ConfirmDialog>
      <ConfirmDialog open={confirmCancel} onOpenChange={setConfirmCancel} title="Buyurtmani bekor qilasizmi?" description="To‘lov qayd etilgan buyurtmani bekor qilib bo‘lmaydi." confirmLabel="Bekor qilish" destructive busy={busy} onConfirm={() => setStatus("cancelled", "Buyurtma bekor qilindi.")} />
    </>
  );
}
