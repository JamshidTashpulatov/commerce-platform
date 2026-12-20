"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { MoneyBars, chartColors } from "./charts";
import { PeriodPicker, presetPeriod, type Period } from "./period-picker";
import { CardList, CardListItem, FoldSection, EmptyState, ErrorState, Figure, Figures, LoadingBlock, Money, MoneyCents, Notice, TableFrame, errorText, formatStamp } from "./kit";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { staffFetch } from "@/lib/staff-client";

type Month = { month: string; contributed: string; withdrawn: string; distributed: string; returned: string; received_profit_cents: string; company_share_cents: string };
type OrderInfo = { number: number; product: string | null; sale_uzs: string | null; cost_uzs: string | null; payment_type: string | null; invested_uzs: string | null; funded_uzs: string | null };
type Activity = { from: string; to: string; months: Month[]; entries: { id: string; event_type: string; amount_uzs?: string; amount_cents?: string; created_at: string; order_id?: string | null }[]; orders?: Record<string, OrderInfo>; truncated: boolean };
const pct = (part: string, whole: string) => {
  const p = Number(part), w = Number(whole);
  return w > 0 ? (Math.round((p / w) * 1000) / 10).toLocaleString("uz-UZ", { maximumFractionDigits: 1 }) + "%" : null;
};

/** Which order a movement belongs to: number, product, what it sold for, the cost and this investor's part. */
function OrderFacts({ id, o, staff }: { id: string; o: OrderInfo; staff: boolean }) {
  const share = o.invested_uzs && o.funded_uzs ? pct(o.invested_uzs, o.funded_uzs) : null;
  const number = <span className="font-medium text-foreground">№{o.number}</span>;
  return (
    <span className="flex flex-wrap gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
      {staff ? <Link href={`/staff/orders/${id}`} className="hover:underline">{number}</Link> : number}
      {o.product && <span>· {o.product}</span>}
      {o.sale_uzs && <span>· {o.payment_type === "installment" ? "Nasiya" : "Sotuv"} <Money value={o.sale_uzs} className="text-foreground" /></span>}
      {o.cost_uzs && <span>· Tan narxi <Money value={o.cost_uzs} /></span>}
      {o.invested_uzs && <span>· Ulushi <span className="font-medium text-foreground">{share}</span> (<Money value={o.invested_uzs} />)</span>}
    </span>
  );
}
const labels: Record<string, string> = { principal_correction: "Kapital qaytimi tuzatildi", profit_correction: "Foyda tuzatildi", principal_return: "Kapital qaytimi", received_profit: "Foyda", company_share: "Kompaniya ulushidan", contribution: "Kapital kiritildi", withdrawal: "Kapitaldan yechildi", distribution: "Foyda taqsimoti qaydi" };
const profitOf = (m: Month) => BigInt(m.received_profit_cents) + BigInt(m.company_share_cents);

/**
 * Period report of one investor. Staff pass `accountId`; the investor portal leaves it out and the
 * same endpoint answers for the signed-in investor.
 */
export function InvestorReport({ accountId }: { accountId?: string }) {
  const [period, setPeriod] = useState<Period>(() => presetPeriod("year"));
  const [data, setData] = useState<Activity | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const q = new URLSearchParams(period);
    if (accountId) q.set("accountId", accountId);
    staffFetch<Activity>("/api/investor/activity?" + q.toString(), "GET", undefined, controller.signal)
      .then(setData)
      .catch(e => !controller.signal.aborted && setError(errorText(e, "Hisobot yuklanmadi")))
      .finally(() => !controller.signal.aborted && setLoading(false));
    return () => controller.abort();
  }, [accountId, period, attempt]);

  const sum = (key: "contributed" | "withdrawn" | "returned" | "distributed") => data?.months.reduce((s, m) => s + BigInt(m[key]), BigInt(0)) ?? BigInt(0);
  const company = data?.months.reduce((s, m) => s + BigInt(m.company_share_cents), BigInt(0)) ?? BigInt(0);
  const profit = data?.months.reduce((s, m) => s + profitOf(m), BigInt(0)) ?? BigInt(0);
  return (
    <div className="flex flex-col gap-4">
      <PeriodPicker initial="year" value={period} onChange={setPeriod} busy={loading} />
      {loading && !data ? (
        <LoadingBlock rows={4} label="Hisobot yuklanmoqda" />
      ) : error && !data ? (
        <ErrorState message={error} onRetry={() => setAttempt(a => a + 1)} />
      ) : data ? (
        <div aria-busy={loading || undefined} className="flex flex-col gap-4 transition-opacity aria-busy:opacity-60">
          {error && <ErrorState message={error} onRetry={() => setAttempt(a => a + 1)} />}
          <Figures>
            <Figure label="Kiritilgan" value={<Money value={sum("contributed")} />} />
            <Figure label="Yechilgan" value={<Money value={sum("withdrawn")} />} />
            <Figure label="Qaytgan kapital" value={<Money value={sum("returned")} />} />
            <Figure label="Foyda" value={<MoneyCents value={profit} />} tone={profit > BigInt(0) ? "success" : undefined} hint={company > BigInt(0) ? "Kompaniya ulushi bilan" : undefined} />
          </Figures>
          {data.months.length ? (
            <>
              <MoneyBars
                label="Oylik kesim"
                data={data.months.map(m => ({ month: m.month, contributed: Number(m.contributed), returned: Number(m.returned), profit: Number(profitOf(m)) / 100, withdrawn: Number(m.withdrawn) }))}
                xKey="month"
                series={[
                  { key: "contributed", label: "Kiritilgan", color: chartColors[0] },
                  { key: "returned", label: "Qaytgan kapital", color: chartColors[1] },
                  { key: "profit", label: "Tushgan foyda", color: chartColors[2] },
                  { key: "withdrawn", label: "Yechilgan", color: chartColors[3] },
                ]}
              />
              <FoldSection title="Oylik kesim" count={data.months.length}>
                <div className="hidden sm:block">
                  <TableFrame>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Oy</TableHead>
                          <TableHead className="text-right">Kiritilgan</TableHead>
                          <TableHead className="text-right">Yechilgan</TableHead>
                          <TableHead className="text-right">Qaytgan kapital</TableHead>
                          <TableHead className="text-right">Tushgan foyda</TableHead>
                          <TableHead className="text-right">Foyda qaydlari</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.months.map(m => (
                          <TableRow key={m.month}>
                            <TableCell className="font-medium tabular-nums">{m.month}</TableCell>
                            {(["contributed", "withdrawn", "returned"] as const).map(k => (
                              <TableCell key={k} className="text-right">
                                <Money value={m[k]} />
                              </TableCell>
                            ))}
                            <TableCell className="text-right">
                              <MoneyCents value={profitOf(m)} />
                            </TableCell>
                            <TableCell className="text-right">
                              <Money value={m.distributed} />
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableFrame>
                </div>
                <CardList label="Oylik kesim">
                  {data.months.map(m => (
                    <CardListItem
                      key={m.month}
                      title={<span className="tabular-nums">{m.month}</span>}
                      meta={
                        <>
                          <span>
                            Kiritilgan <Money value={m.contributed} />
                          </span>
                          <span>
                            Qaytgan <Money value={m.returned} />
                          </span>
                        </>
                      }
                      value={<MoneyCents value={profitOf(m)} />}
                      valueHint="foyda"
                    />
                  ))}
                </CardList>
              </FoldSection>
            </>
          ) : (
            <EmptyState title="Tanlangan davrda qaydlar yo‘q" />
          )}
          {data.entries.length > 0 && (
            <FoldSection title="Operatsiyalar tarixi" count={data.entries.length}>
              <ul className="flex flex-col divide-y text-sm">
                {data.entries.map(r => (
                  <li key={r.id + r.event_type} className="flex items-baseline justify-between gap-4 py-2 first:pt-0 last:pb-0">
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="block truncate">{labels[r.event_type] ?? r.event_type}</span>
                      {r.order_id && data.orders?.[r.order_id] && <OrderFacts id={r.order_id} o={data.orders[r.order_id]} staff={!!accountId} />}
                      <span className="text-xs text-muted-foreground tabular-nums">{formatStamp(r.created_at)}</span>
                    </span>
                    <span className="shrink-0 font-medium">{r.amount_cents !== undefined ? <MoneyCents value={r.amount_cents} /> : <Money value={r.amount_uzs} />}</span>
                  </li>
                ))}
              </ul>
              {data.truncated && <Notice>Oxirgi 200 ta qayd ko‘rsatilmoqda. Torroq davr tanlang. Oylik jami barcha qaydlarni qamrab oladi.</Notice>}
            </FoldSection>
          )}
          <p className="text-xs text-muted-foreground">Foyda har bir to‘lovdan tizim tomonidan o‘zi hisoblanadi: 15% ajratmalardan keyin, investor tarifi bo‘yicha.</p>
        </div>
      ) : null}
    </div>
  );
}
