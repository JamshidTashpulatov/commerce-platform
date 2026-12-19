"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { CardList, CardListItem, FoldSection, EmptyState, Figure, Figures, InlineError, MoneyCents, Notice, Section, TableFrame, errorText, formatStamp } from "./kit";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { staffFetch } from "@/lib/staff-client";
import type { ProfitDistributionData } from "@/lib/server/finance-reports";

/** People and their credited profit as a short ranked list (founders, investors). */
function PeopleList({ title, rows, empty }: { title: string; rows: { id: string; name: string; value: string; hint?: React.ReactNode }[]; empty: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      {rows.length ? (
        <ul className="flex flex-col divide-y rounded-xl border text-sm">
          {rows.map(r => (
            <li key={r.id} className="flex items-baseline justify-between gap-4 px-3 py-2">
              <span className="min-w-0">
                <span className="block truncate font-medium">{r.name}</span>
                {r.hint && <span className="block text-xs text-muted-foreground">{r.hint}</span>}
              </span>
              <MoneyCents value={r.value} className="font-medium" />
            </li>
          ))}
        </ul>
      ) : (
        empty
      )}
    </div>
  );
}

/** Running totals of distributed profit and their history. Everything here is credited automatically. */
export function ProfitDistribution({ data, onChanged }: { data: ProfitDistributionData; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function recompute() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await staffFetch<{ posted: number; pending: number }>("/api/admin/finance/distribution", "POST", {});
      toast.success(r.pending ? `Qayta hisoblandi. ${r.pending} ta sotuv hali taqsimlanmagan.` : "Qayta hisoblandi.");
      await onChanged();
    } catch (e) {
      setError(errorText(e, "Qayta hisoblab bo‘lmadi"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section
      title="Foyda taqsimoti"
      description="Har bir to‘lovdan o‘zi hisoblanadi: avval fondlar, qolgani investor va kompaniya o‘rtasida tarif bo‘yicha."
      action={
        <Button type="button" variant="outline" disabled={busy} onClick={() => void recompute()}>
          {busy && <Spinner data-icon="inline-start" />}
          Qayta hisoblash
        </Button>
      }
    >
      <InlineError message={error} />
      <Figures>
        <Figure label="Investorlar foydasi" value={<MoneyCents value={data.totals.investors_cents} />} />
        <Figure label="Kompaniya ulushi" value={<MoneyCents value={data.totals.company_cents} />} />
        <Figure label="Sotuvchi (Izzat)" value={<MoneyCents value={data.totals.seller_cents} />} />
        <Figure label="Ehson" value={<MoneyCents value={data.totals.ehson_cents} />} />
        <Figure label="Buxgalteriya" value={<MoneyCents value={data.totals.buxgalteriya_cents} />} />
      </Figures>
      {data.pending.length > 0 && (
        <Notice tone="warning" title={`${data.pending.length} ta sotuv hali taqsimlanmagan`}>
          Yetishmayotgani kiritilishi bilan o‘zi taqsimlanadi.
          <ul className="mt-2 flex flex-col gap-1">
            {data.pending.slice(0, 5).map(p => (
              <li key={p.id} className="flex flex-wrap gap-x-2">
                <Link href={"/staff/orders/" + p.id} className="font-medium underline underline-offset-4">
                  {p.product ?? "Buyurtma"} · № {p.id.slice(0, 8)}
                </Link>
                <span>— {p.reason}</span>
              </li>
            ))}
            {data.pending.length > 5 && <li>va yana {data.pending.length - 5} ta</li>}
          </ul>
        </Notice>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <PeopleList
          title="Ta’sischilar"
          rows={data.founders.map(f => ({ id: f.account_id, name: f.name, value: String(BigInt(f.company_cents) + BigInt(f.own_cents)), hint: <>Kompaniya ulushidan <MoneyCents value={f.company_cents} /> · o‘z sarmoyasidan <MoneyCents value={f.own_cents} /></> }))}
          empty={
            <EmptyState title="Ta’sischilar belgilanmagan">
              <Link href="/staff/settings" className={"text-sm font-medium text-primary underline-offset-4 hover:underline"}>
                Sozlamalarda belgilash
              </Link>
            </EmptyState>
          }
        />
        <PeopleList title="Investorlar foydasi" rows={data.investors.map(i => ({ id: i.account_id, name: i.name, value: i.cents }))} empty={<EmptyState title="Hozircha taqsimlangan foyda yo‘q" />} />
      </div>
      {data.history.length > 0 ? (
        <FoldSection title="Taqsimot tarixi" description="Har bir to‘lov bo‘yicha kimga qancha yozilgani." count={data.history.length}>
          <div className="hidden sm:block">
            <TableFrame>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Sana</TableHead>
                    <TableHead>Sotuv</TableHead>
                    <TableHead className="text-right">Foyda</TableHead>
                    <TableHead className="hidden text-right lg:table-cell">Ehson</TableHead>
                    <TableHead className="hidden text-right lg:table-cell">Buxgalteriya</TableHead>
                    <TableHead className="hidden text-right lg:table-cell">Sotuvchi</TableHead>
                    <TableHead className="text-right">Investorlar</TableHead>
                    <TableHead className="text-right">Kompaniya</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.history.map(h => (
                    <TableRow key={h.source + h.receipt_id}>
                      <TableCell className="text-muted-foreground tabular-nums">{formatStamp(h.at)}</TableCell>
                      <TableCell className="whitespace-normal">
                        <Link href={"/staff/orders/" + h.order_id} className="font-medium underline-offset-4 hover:underline">
                          {h.product ?? "Buyurtma"}
                        </Link>
                        <span className="block text-xs text-muted-foreground">{h.source === "cash" ? "To‘liq to‘lov" : "Oylik to‘lov"}</span>
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        <MoneyCents value={h.total_cents} />
                      </TableCell>
                      {(["ehson_cents", "buxgalteriya_cents", "seller_cents"] as const).map(k => (
                        <TableCell key={k} className="hidden text-right text-muted-foreground lg:table-cell">
                          <MoneyCents value={h[k]} />
                        </TableCell>
                      ))}
                      <TableCell className="text-right">
                        <MoneyCents value={h.investors_cents} />
                      </TableCell>
                      <TableCell className="text-right">
                        <MoneyCents value={h.company_cents} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableFrame>
          </div>
          <CardList label="Taqsimot tarixi">
            {data.history.map(h => (
              <CardListItem
                key={h.source + h.receipt_id}
                title={
                  <Link href={"/staff/orders/" + h.order_id} className="after:absolute after:inset-0">
                    {h.product ?? "Buyurtma"}
                  </Link>
                }
                meta={
                  <>
                    <span className="tabular-nums">{formatStamp(h.at)}</span>
                    <span>{h.source === "cash" ? "To‘liq to‘lov" : "Oylik to‘lov"}</span>
                  </>
                }
                value={<MoneyCents value={h.total_cents} />}
                valueHint={
                  <>
                    Investorlar <MoneyCents value={h.investors_cents} />
                  </>
                }
              />
            ))}
          </CardList>
          {data.truncated && <Notice>Oxirgi 200 ta to‘lov ko‘rsatilmoqda. Jami summalar barchasini qamrab oladi.</Notice>}
        </FoldSection>
      ) : (
        <EmptyState title="Hozircha taqsimot yo‘q" description="Birinchi to‘lov qayd etilganda bu yerda ko‘rinadi." />
      )}
    </Section>
  );
}
