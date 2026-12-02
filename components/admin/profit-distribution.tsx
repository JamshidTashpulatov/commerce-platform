"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { EmptyState, ErrorState, InlineError, LoadingBlock, MoneyCents, Notice, Section, Stat, StatGrid, TableFrame, errorText, formatStamp } from "./kit";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { staffFetch } from "@/lib/staff-client";

type Data = {
  totals: { ehson_cents: string; buxgalteriya_cents: string; seller_cents: string; investors_cents: string; company_cents: string };
  founders: { account_id: string; name: string; company_cents: string; own_cents: string }[];
  investors: { account_id: string; name: string; cents: string }[];
  history: { order_id: string; source: string; receipt_id: string; at: string; product: string | null; total_cents: string; ehson_cents: string; buxgalteriya_cents: string; seller_cents: string; investors_cents: string; company_cents: string }[];
  truncated: boolean;
  pending: { id: string; reason: string; product: string | null }[];
};

/** Running totals of distributed profit and their history. Everything here is credited automatically. */
export function ProfitDistribution() {
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setLoadError("");
    try {
      setData(await staffFetch<Data>("/api/admin/finance/distribution"));
    } catch (e) {
      setData(null);
      setLoadError(errorText(e, "Yuklanmadi"));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  async function recompute() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await staffFetch<{ posted: number; pending: number }>("/api/admin/finance/distribution", "POST", {});
      toast.success(r.pending ? `Qayta hisoblandi. ${r.pending} ta sotuv hali taqsimlanmagan.` : "Qayta hisoblandi.");
      await load();
    } catch (e) {
      setError(errorText(e, "Qayta hisoblab bo‘lmadi"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section
      title="Foyda taqsimoti"
      action={
        <Button type="button" variant="outline" disabled={busy || loading} onClick={() => void recompute()}>
          Qayta hisoblash
        </Button>
      }
    >
      {loading ? (
        <LoadingBlock rows={4} label="Foyda taqsimoti yuklanmoqda" />
      ) : loadError ? (
        <ErrorState message={loadError} onRetry={() => void load()} />
      ) : data ? (
        <>
          <InlineError message={error} />
          <StatGrid className="xl:grid-cols-5">
            <Stat label="Ehson" value={<MoneyCents value={data.totals.ehson_cents} />} />
            <Stat label="Buxgalteriya" value={<MoneyCents value={data.totals.buxgalteriya_cents} />} />
            <Stat label="Sotuvchi (Izzat)" value={<MoneyCents value={data.totals.seller_cents} />} />
            <Stat label="Kompaniya ulushi" value={<MoneyCents value={data.totals.company_cents} />} />
            <Stat label="Investorlar foydasi" value={<MoneyCents value={data.totals.investors_cents} />} />
          </StatGrid>
          {data.pending.length > 0 && (
            <>
              <Notice>{data.pending.length} ta sotuv hali taqsimlanmagan. Yetishmayotgani kiritilishi bilan o‘zi taqsimlanadi.</Notice>
              <TableFrame>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Sotuv</TableHead>
                      <TableHead>Nima yetishmaydi</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.pending.map(p => (
                      <TableRow key={p.id}>
                        <TableCell className="whitespace-normal">
                          <Link href={"/staff/orders/" + p.id} className="font-medium underline-offset-4 hover:underline">
                            {p.product ?? "Buyurtma"} · № {p.id.slice(0, 8)}
                          </Link>
                        </TableCell>
                        <TableCell className="whitespace-normal">{p.reason}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableFrame>
            </>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-medium">Ta’sischilar</h3>
              {data.founders.length ? (
                <TableFrame>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Ta’sischi</TableHead>
                        <TableHead className="text-right">Kompaniya ulushidan</TableHead>
                        <TableHead className="text-right">O‘z sarmoyasidan</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.founders.map(f => (
                        <TableRow key={f.account_id}>
                          <TableCell className="font-medium whitespace-normal">{f.name}</TableCell>
                          <TableCell className="text-right">
                            <MoneyCents value={f.company_cents} />
                          </TableCell>
                          <TableCell className="text-right">
                            <MoneyCents value={f.own_cents} />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableFrame>
              ) : (
                <EmptyState title="Ta’sischilar belgilanmagan" description="Sozlamalarda belgilang." />
              )}
            </div>
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-medium">Investorlar foydasi</h3>
              {data.investors.length ? (
                <TableFrame>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Investor</TableHead>
                        <TableHead className="text-right">Foyda</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.investors.map(i => (
                        <TableRow key={i.account_id}>
                          <TableCell className="font-medium whitespace-normal">{i.name}</TableCell>
                          <TableCell className="text-right">
                            <MoneyCents value={i.cents} />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableFrame>
              ) : (
                <EmptyState title="Hozircha taqsimlangan foyda yo‘q" />
              )}
            </div>
          </div>
          <h3 className="text-sm font-medium">Tarix</h3>
          {data.history.length ? (
            <TableFrame>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Sana</TableHead>
                    <TableHead>Sotuv</TableHead>
                    <TableHead className="text-right">Foyda</TableHead>
                    <TableHead className="hidden text-right md:table-cell">Ehson</TableHead>
                    <TableHead className="hidden text-right md:table-cell">Buxgalteriya</TableHead>
                    <TableHead className="hidden text-right md:table-cell">Sotuvchi</TableHead>
                    <TableHead className="hidden text-right sm:table-cell">Investorlar</TableHead>
                    <TableHead className="hidden text-right sm:table-cell">Kompaniya</TableHead>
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
                        <span className="block text-muted-foreground">{h.source === "cash" ? "To‘liq to‘lov" : "Oylik to‘lov"}</span>
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        <MoneyCents value={h.total_cents} />
                      </TableCell>
                      <TableCell className="hidden text-right md:table-cell">
                        <MoneyCents value={h.ehson_cents} />
                      </TableCell>
                      <TableCell className="hidden text-right md:table-cell">
                        <MoneyCents value={h.buxgalteriya_cents} />
                      </TableCell>
                      <TableCell className="hidden text-right md:table-cell">
                        <MoneyCents value={h.seller_cents} />
                      </TableCell>
                      <TableCell className="hidden text-right sm:table-cell">
                        <MoneyCents value={h.investors_cents} />
                      </TableCell>
                      <TableCell className="hidden text-right sm:table-cell">
                        <MoneyCents value={h.company_cents} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableFrame>
          ) : (
            <EmptyState title="Hozircha taqsimot yo‘q" />
          )}
          {data.truncated && <Notice>Oxirgi 200 ta to‘lov ko‘rsatilmoqda. Jami summalar barchasini qamrab oladi.</Notice>}
        </>
      ) : null}
    </Section>
  );
}
