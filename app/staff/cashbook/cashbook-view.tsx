"use client";

import { useEffect, useRef, useState } from "react";
import { MoneyBars, chartColors } from "@/components/admin/charts";
import { CashbookReconciliation } from "@/components/admin/cashbook-reconciliation";
import { PeriodPicker, type Period } from "@/components/admin/period-picker";
import { CardList, CardListItem, FoldSection, EmptyState, ErrorState, Figure, Figures, LoadingBlock, Money, Notice, PageHeader, Section, TableFrame, errorText, formatDay } from "@/components/admin/kit";
import { ReviewList, type ReceiptReview } from "@/components/admin/reviews";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { staffFetch } from "@/lib/staff-client";
import type { CashbookData, CashbookLedger } from "@/lib/server/finance-reports";

const labels: Record<string, string> = { capital_contribution: "Investor kapitali kiritildi", capital_withdrawal: "Kapitaldan yechildi", profit_distribution: "Foyda taqsimoti qaydi", initial_receipt: "Boshlang‘ich to‘lov", cash_sale_receipt: "To‘liq to‘lov", manual_receipt_reversal: "To‘lov qaydi bekor qilindi", monthly_receipt: "Oylik to‘lov", monthly_receipt_reversal: "Oylik to‘lov qaydi bekor qilindi" };
const negative = (v: string) => v.startsWith("-");

const headers: Record<CashbookLedger, { title: string; description: string }> = {
  investors: { title: "Kassa", description: "Investorlar hisobidagi qayd etilgan kirim va chiqimlar. Yakuniy naqd yoki bank qoldig‘i emas." },
  private: { title: "Xususiy kassa", description: "Saytdan kelib, xususiy hisobga olingan buyurtmalar tushumlari. Investorlar kassasiga aralashmaydi." },
};

export function CashbookView({ period: initialPeriod, initial, ledger = "investors" }: { period: Period; initial: CashbookData | null; ledger?: CashbookLedger }) {
  const [period, setPeriod] = useState<Period>(initialPeriod);
  const [data, setData] = useState<CashbookData | null>(initial);
  const [loading, setLoading] = useState(!initial);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  // The server already read the first period; skip that one request.
  const skip = useRef(!!initial);

  useEffect(() => {
    if (skip.current) {
      skip.current = false;
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError("");
    staffFetch<CashbookData>("/api/admin/cashbook?" + new URLSearchParams({ ...period, ledger }).toString(), "GET", undefined, controller.signal)
      .then(setData)
      .catch(e => !controller.signal.aborted && setError(errorText(e, "Hisobot yuklanmadi")))
      .finally(() => !controller.signal.aborted && setLoading(false));
    return () => controller.abort();
  }, [period, revision, ledger]);

  const daily = (() => {
    const days = new Map<string, { day: string; incoming: number; outgoing: number }>();
    for (const e of [...(data?.entries ?? [])].reverse()) {
      const row = days.get(e.movement_date) ?? { day: formatDay(e.movement_date).slice(0, 5), incoming: 0, outgoing: 0 };
      const n = Number(e.amount_uzs);
      if (n >= 0) row.incoming += n;
      else row.outgoing -= n;
      days.set(e.movement_date, row);
    }
    return [...days.values()];
  })();
  const reload = () => setRevision(r => r + 1);
  const reviews = (data?.reviews ?? []) as ReceiptReview[];
  const openReviews = reviews.filter(r => !r.resolved_at).length;
  const outgoing = data ? BigInt(data.outgoing_uzs) : BigInt(0);
  return (
    <>
      <PageHeader title={headers[ledger].title} description={headers[ledger].description} />
      <PeriodPicker initial="month" value={period} onChange={setPeriod} busy={loading} />

      {loading && !data ? (
        <LoadingBlock rows={6} label="Kassa hisoboti yuklanmoqda" />
      ) : error && !data ? (
        <ErrorState message={error} onRetry={reload} />
      ) : data ? (
        <div aria-busy={loading || undefined} className="flex flex-col gap-6 transition-opacity aria-busy:opacity-60">
          {error && <ErrorState message={error} onRetry={reload} />}
          <div className="flex flex-col gap-3">
            <Figures>
              <Figure label="Davr boshida" value={<Money value={data.opening_uzs} />} hint={formatDay(data.from)} tone="muted" />
              <Figure label="Kirim" value={<Money value={data.incoming_uzs} />} tone={data.incoming_uzs !== "0" ? "success" : undefined} />
              <Figure label="Chiqim" value={<Money value={outgoing} />} tone={outgoing > BigInt(0) ? "danger" : undefined} hint="Tuzatishlar bilan" />
              <Figure label="Davr oxirida" value={<Money value={data.closing_uzs} />} hint={formatDay(data.to)} />
            </Figures>
            <p className="text-xs text-muted-foreground">Kapitalni buyurtmaga ajratish va qaytimni investorga yozish ichki harakat, kassa kirimida takrorlanmaydi.</p>
          </div>

          {openReviews > 0 && (
            <Section title="To‘lov tafovutlari" description="Bekor qilib bo‘lmaydigan xato to‘lov qaydlari. Har birini haqiqiy qaytim yoki tuzatish hujjati bilan yoping.">
              <Notice tone="warning">{openReviews} ta tafovut yopilishini kutmoqda.</Notice>
              <ReviewList reviews={reviews} showOrder onResolved={reload} />
            </Section>
          )}

          {daily.length > 0 && (
            <Section title="Kunlik kirim va chiqim">
              <MoneyBars
                label="Kunlik kirim va chiqim"
                data={daily}
                xKey="day"
                series={[
                  { key: "incoming", label: "Kirim", color: chartColors[1] },
                  { key: "outgoing", label: "Chiqim va tuzatishlar", color: chartColors[2] },
                ]}
              />
              {data.truncated && <p className="text-xs text-muted-foreground">Diagramma oxirgi 200 ta qayd asosida. Yuqoridagi jami summalar to‘liq.</p>}
            </Section>
          )}

          <Section title="Operatsiya turi bo‘yicha">
            {data.groups.length ? (
              <ul className="flex flex-col divide-y rounded-xl border text-sm">
                {data.groups.map(g => (
                  <li key={g.kind} className="flex items-baseline justify-between gap-4 px-3 py-2">
                    <span className="min-w-0">
                      <span className="font-medium">{labels[g.kind] ?? g.kind}</span>
                      <span className="ml-2 text-xs text-muted-foreground tabular-nums">{g.count} ta</span>
                    </span>
                    <Money value={g.amount_uzs} className={negative(g.amount_uzs) ? "font-medium text-danger-foreground" : "font-medium"} />
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="Ushbu davrda qaydlar yo‘q" />
            )}
          </Section>

          {data.entries.length > 0 && (
            <Section title="Kirim-chiqim tarixi" description="Tuzatishlar haqiqiy pul qaytarilishi degani emas. Xarid xarajatlari va tarixiy qoldiq hali ulanmagan.">
              <div className="hidden sm:block">
                <TableFrame>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Sana</TableHead>
                        <TableHead>Operatsiya</TableHead>
                        <TableHead className="text-right">Summa</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.entries.map(r => (
                        <TableRow key={r.kind + ":" + r.source_id}>
                          <TableCell className="text-muted-foreground tabular-nums">{formatDay(r.movement_date)}</TableCell>
                          <TableCell>{labels[r.kind] ?? r.kind}</TableCell>
                          <TableCell className="text-right">
                            <Money value={r.amount_uzs} className={negative(r.amount_uzs) ? "text-danger-foreground" : undefined} />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableFrame>
              </div>
              <CardList label="Kirim-chiqim tarixi">
                {data.entries.map(r => (
                  <CardListItem key={r.kind + ":" + r.source_id} title={labels[r.kind] ?? r.kind} meta={<span className="tabular-nums">{formatDay(r.movement_date)}</span>} value={<Money value={r.amount_uzs} className={negative(r.amount_uzs) ? "text-danger-foreground" : undefined} />} />
                ))}
              </CardList>
              {data.truncated && <Notice>Oxirgi 200 ta qayd ko‘rsatilmoqda. Jami summalar barcha qaydlarni o‘z ichiga oladi.</Notice>}
            </Section>
          )}

          <div className="flex flex-col gap-3">
            {openReviews === 0 && reviews.length > 0 && (
              <FoldSection title="Yopilgan tafovutlar" description="Shu davrda yopilgan to‘lov tafovutlari." count={reviews.length}>
                <ReviewList reviews={reviews} showOrder onResolved={reload} />
              </FoldSection>
            )}
            <FoldSection title="Manba hujjat bilan solishtirish" description="Daftar yoki Excel’dagi summalarni kiritib, farqni ko‘ring. Raqamlar saqlanmaydi.">
              <CashbookReconciliation key={data.from + data.to} opening={data.opening_uzs} groups={data.groups} />
            </FoldSection>
          </div>
        </div>
      ) : null}
    </>
  );
}
