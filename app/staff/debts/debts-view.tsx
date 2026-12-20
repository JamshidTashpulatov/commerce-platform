"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { CardList, CardListItem, EmptyState, ErrorState, InlineError, LoadingBlock, Money, Notice, PageHeader, RefreshButton, StatusBadge, TableFrame, ActionDialog, errorText, formatDay, formatStamp } from "@/components/admin/kit";
import { OrderFunding } from "@/components/admin/order-funding";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger, TabsTriggerCount } from "@/components/ui/tabs";
import { saleLabels, staffFetch } from "@/lib/staff-client";
import type { OpenDebt, OverduePayment } from "@/lib/server/debts-report";

export type DebtsData = { debts: OpenDebt[]; overdue: OverduePayment[]; enabled: boolean };

const orderHref = (id: string) => "/staff/orders/" + id;
const lateTone = (days: number) => (days > 30 ? "danger" : "warning");

export function DebtsView({ initial }: { initial: DebtsData | null }) {
  const [data, setData] = useState<DebtsData | null>(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("debts");
  const [settling, setSettling] = useState<OpenDebt | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await staffFetch<DebtsData>("/api/admin/debts"));
    } catch (e) {
      setError(errorText(e, "Yuklab bo‘lmadi"));
    } finally {
      setLoading(false);
    }
  }, []);

  return (
    <>
      <PageHeader title="Qarzlar" description="Investorsiz sotilgan nasiyalar va muddati o‘tgan oylik to‘lovlar.">
        <RefreshButton busy={loading} onClick={() => void load()} />
      </PageHeader>

      {!data ? (
        loading ? <LoadingBlock rows={6} label="Qarzlar yuklanmoqda" /> : <ErrorState message={error || "Yuklab bo‘lmadi"} onRetry={() => void load()} />
      ) : (
        <div aria-busy={loading || undefined} className="flex flex-col gap-4 transition-opacity aria-busy:opacity-60">
          <InlineError message={error} />
          <Tabs value={tab} onValueChange={v => setTab(v as string)} className="gap-4">
            <TabsList variant="line" className="w-full justify-start border-b">
              <TabsTrigger value="debts" className="px-3">
                Qarzlar
                {data.debts.length > 0 && <TabsTriggerCount>{data.debts.length}</TabsTriggerCount>}
              </TabsTrigger>
              <TabsTrigger value="overdue" className="px-3">
                Muddati o‘tgan to‘lovlar
                {data.overdue.length > 0 && <TabsTriggerCount className="text-danger-foreground">{data.overdue.length}</TabsTriggerCount>}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="debts" className="flex flex-col gap-3">
              {!data.enabled && <Notice tone="warning">Moliyalashtirish moduli server sozlamalarida o‘chirilgan. Qarzlarni taqsimlab bo‘lmaydi.</Notice>}
              {!data.debts.length ? (
                <EmptyState title="Qarzlar yo‘q" description="Nasiya buyurtmaning investorlar bosqichida «Qarzga» belgilansa, u shu yerda turadi." />
              ) : (
                <DebtsTable items={data.debts} enabled={data.enabled} onSettle={setSettling} onFinished={() => void load()} />
              )}
            </TabsContent>

            <TabsContent value="overdue" className="flex flex-col gap-3">
              {!data.overdue.length ? <EmptyState title="Kechikkan to‘lov yo‘q" description="Barcha oylik to‘lovlar o‘z vaqtida qabul qilingan." /> : <OverdueTable items={data.overdue} />}
            </TabsContent>
          </Tabs>
        </div>
      )}

      <ActionDialog open={!!settling} title={settling ? "Investorlarga taqsimlash · " + settling.name : "Investorlarga taqsimlash"} onClose={() => setSettling(null)}>
        {settling && (
          <div className="flex flex-col gap-4">
            {settling.waiting_uzs !== "0" && (
              <Notice>
                Shu paytgacha tushgan <Money value={settling.waiting_uzs} /> investorlarga ulushiga qarab taqsimlanadi.
              </Notice>
            )}
            <OrderFunding
              plain
              reallocate
              endpoint={"/api/admin/orders/" + settling.order_id}
              locked={false}
              onChanged={() => {
                setSettling(null);
                void load();
              }}
            />
          </div>
        )}
      </ActionDialog>
    </>
  );
}

function DebtsTable({ items, enabled, onSettle, onFinished }: { items: OpenDebt[]; enabled: boolean; onSettle: (d: OpenDebt) => void; onFinished: () => void }) {
  const [finishing, setFinishing] = useState("");
  const [error, setError] = useState("");
  async function finish(d: OpenDebt) {
    setFinishing(d.order_id);
    setError("");
    try {
      await staffFetch("/api/admin/orders/" + d.order_id + "/funding", "PATCH", { debt: "finish" });
      toast.success("Taqsimot yakunlandi.");
      onFinished();
    } catch (e) {
      setError(errorText(e, "Taqsimotni yakunlab bo‘lmadi"));
    } finally {
      setFinishing("");
    }
  }
  const action = (d: OpenDebt) =>
    d.unfinished ? (
      <Button type="button" size="sm" variant="outline" disabled={!enabled || finishing === d.order_id} onClick={() => void finish(d)}>
        Taqsimotni yakunlash
      </Button>
    ) : (
      <Button type="button" size="sm" variant="outline" disabled={!enabled} onClick={() => onSettle(d)}>
        Investorlarga taqsimlash
      </Button>
    );
  // Most debts are sold orders; only the exceptions get a badge.
  const status = (d: OpenDebt) =>
    d.unfinished ? <StatusBadge tone="warning">Taqsimot tugallanmagan</StatusBadge> : d.sale_status !== "sold" ? <StatusBadge tone="neutral">{saleLabels[d.sale_status] ?? d.sale_status}</StatusBadge> : null;
  return (
    <>
      <InlineError message={error} />
      <div className="hidden sm:block">
        <TableFrame>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Qarz</TableHead>
                <TableHead>Qarzga olingan</TableHead>
                <TableHead className="text-right">Tan narxi</TableHead>
                <TableHead className="text-right">Kutayotgan</TableHead>
                <TableHead className="w-0">
                  <span className="sr-only">Amallar</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map(d => (
                <TableRow key={d.order_id}>
                  <TableCell>
                    <Link href={orderHref(d.order_id)} className="font-medium underline-offset-4 hover:underline">
                      #{d.number} · {d.product ?? "Mahsulot"}
                    </Link>
                    <span className="block text-xs text-muted-foreground">{d.customer_name ?? "Mijoz biriktirilmagan"}</span>
                    {status(d) && <span className="mt-1 block">{status(d)}</span>}
                  </TableCell>
                  <TableCell className="text-muted-foreground tabular-nums">{formatStamp(d.marked_at)}</TableCell>
                  <TableCell className="text-right font-medium">
                    <Money value={d.cost_uzs} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Money value={d.waiting_uzs} />
                  </TableCell>
                  <TableCell>{action(d)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableFrame>
      </div>
      <CardList label="Qarzlar">
        {items.map(d => (
          <CardListItem
            key={d.order_id}
            title={<Link href={orderHref(d.order_id)}>#{d.number} · {d.product ?? "Mahsulot"}</Link>}
            meta={status(d) ?? <span className="text-muted-foreground">{d.customer_name ?? "Mijoz biriktirilmagan"}</span>}
            value={<Money value={d.cost_uzs} />}
            valueHint={
              <>
                Kutmoqda <Money value={d.waiting_uzs} />
              </>
            }
          >
            {action(d)}
          </CardListItem>
        ))}
      </CardList>
    </>
  );
}

function OverdueTable({ items }: { items: OverduePayment[] }) {
  const which = (p: OverduePayment) => `${p.sequence_no}-to‘lov${p.term_months ? " / " + p.term_months : ""}`;
  return (
    <>
      <div className="hidden sm:block">
        <TableFrame>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Buyurtma</TableHead>
                <TableHead>Mijoz</TableHead>
                <TableHead>To‘lov</TableHead>
                <TableHead>Muddati</TableHead>
                <TableHead>Kechikish</TableHead>
                <TableHead className="text-right">Oylik summa</TableHead>
                <TableHead className="text-right">To‘langan</TableHead>
                <TableHead className="text-right">Qarzdorlik</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map(p => (
                <TableRow key={p.order_id + ":" + p.sequence_no}>
                  <TableCell>
                    <Link href={orderHref(p.order_id)} className="font-medium underline-offset-4 hover:underline">
                      #{p.number}
                    </Link>
                    <span className="block text-xs text-muted-foreground">{p.product ?? "Mahsulot"}</span>
                  </TableCell>
                  <TableCell>
                    {p.customer_name ?? "—"}
                    {p.customer_phone && <span className="block text-xs text-muted-foreground tabular-nums">{p.customer_phone}</span>}
                  </TableCell>
                  <TableCell className="tabular-nums">{which(p)}</TableCell>
                  <TableCell className="tabular-nums">{formatDay(p.due_date)}</TableCell>
                  <TableCell>
                    <StatusBadge tone={lateTone(p.days_late)}>{p.days_late} kun</StatusBadge>
                  </TableCell>
                  <TableCell className="text-right">
                    <Money value={p.amount_uzs} />
                  </TableCell>
                  <TableCell className="text-right text-muted-foreground">
                    <Money value={p.paid_uzs} />
                  </TableCell>
                  <TableCell className="text-right font-medium">
                    <Money value={p.remaining_uzs} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableFrame>
      </div>
      <CardList label="Muddati o‘tgan to‘lovlar">
        {items.map(p => (
          <CardListItem
            key={p.order_id + ":" + p.sequence_no}
            title={<Link href={orderHref(p.order_id)}>#{p.number} · {p.customer_name ?? "Mijoz"}</Link>}
            meta={
              <StatusBadge tone={lateTone(p.days_late)}>
                {which(p)} · {p.days_late} kun
              </StatusBadge>
            }
            value={<Money value={p.remaining_uzs} />}
            valueHint={<>Muddati {formatDay(p.due_date)}</>}
          />
        ))}
      </CardList>
    </>
  );
}
