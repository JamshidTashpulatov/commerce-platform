"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { BrandMark } from "@/components/brand-mark";
import { LogoutButton } from "@/components/logout-button";
import { InvestorLogin } from "@/components/investor-login";
import { PeerPortfolios } from "@/components/peer-portfolios";
import { InvestorReport } from "@/components/admin/investor-report";
import { CardList, CardListItem, DetailList, ErrorState, Figure, Figures, LoadingBlock, Money, MoneyCents, RefreshButton, Section, StatusBadge, TableFrame, errorText, formatStamp } from "@/components/admin/kit";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { brandName } from "@/lib/brand";
import { orderState } from "@/components/admin/order-status";
import type { StaffOrder } from "@/lib/staff-client";
import { ContractView } from "@/components/investor-contract";

const formatPhone = (p: string) => (/^\+998\d{9}$/.test(p) ? `${p.slice(0, 4)} ${p.slice(4, 6)} ${p.slice(6, 9)} ${p.slice(9, 11)} ${p.slice(11)}` : p);

type Summary = { profile?: { name: string | null; phone: string | null }; received_profit_cents: string; company_share_cents: string; contributions_uzs: string; withdrawals_uzs: string; recorded_distributions_uzs: string; allocated_uzs: string; returned_uzs: string; outstanding_uzs: string; available_uzs: string; allocations: Allocation[] };
type Allocation = Pick<StaffOrder, "source" | "request_status" | "sale_status"> & { order_id: string; number: number; amount_uzs: string; returned_uzs: string; outstanding_uzs: string; payment_type: string | null; contract_status: string | null; has_contract: boolean; profit_cents: string; created_at: string };
const stateBadge = (a: Allocation) => {
  const s = orderState(a);
  return (
    <StatusBadge dot tone={s.tone}>
      {s.label}
    </StatusBadge>
  );
};

/** Investor portal (Telegram mini app): read-only view of the signed-in investor's own capital. */
export default function InvestorPage() {
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  // Outside the Telegram mini app the investor signs in here with phone and password.
  const [signedOut, setSignedOut] = useState(false);
  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/investor/summary", { credentials: "same-origin", cache: "no-store", signal });
      if (res.status === 401 || res.status === 403) {
        setSignedOut(true);
        setData(null);
        return;
      }
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(typeof body?.error === "string" ? body.error : "Yuklab bo‘lmadi");
      setSignedOut(false);
      setData(body as Summary);
    } catch (e) {
      if (signal?.aborted) return;
      setError(errorText(e, "Yuklab bo‘lmadi"));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const principal = data ? BigInt(data.contributions_uzs) - BigInt(data.withdrawals_uzs) : BigInt(0);
  const profit = data ? BigInt(data.received_profit_cents) : BigInt(0);
  return (
    <div data-ui="shadcn" data-ui-size="m" className="min-h-svh bg-card">
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:p-6">
        <header className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <BrandMark className="size-7 shrink-0" />
            <div className="min-w-0">
              <h1 className="truncate text-base font-semibold">{data?.profile?.name ?? "Mening kapitalim"}</h1>
              <p className="truncate text-xs text-muted-foreground">{data?.profile?.phone ? `${formatPhone(data.profile.phone)} · ${brandName}` : `${brandName} · faqat ko‘rish uchun`}</p>
            </div>
          </div>
          {!signedOut && <RefreshButton busy={loading} onClick={() => void load()} />}
        </header>

        {signedOut ? (
          <InvestorLogin onSignedIn={() => void load()} />
        ) : loading && !data ? (
          <LoadingBlock rows={5} label="Kapital yuklanmoqda" />
        ) : !data ? (
          <>
            <ErrorState message={error || "Yuklab bo‘lmadi"} onRetry={() => void load()} />
            <Link href="/login" className={buttonVariants({ variant: "outline", className: "self-start" })}>
              Hisobga kirish
            </Link>
          </>
        ) : (
          <div aria-busy={loading || undefined} className="flex flex-col gap-6 transition-opacity aria-busy:opacity-60">
            {error && <ErrorState message={error} onRetry={() => void load()} />}
            <Figures>
              <Figure label="Joriy asosiy kapital" value={<Money value={principal} />} />
              <Figure label="Foyda" value={<MoneyCents value={profit} />} tone={profit > BigInt(0) ? "success" : undefined} hint={data.company_share_cents !== "0" ? <>Bundan tashqari kompaniya ulushidan <MoneyCents value={data.company_share_cents} /></> : undefined} />
              <Figure label="Aylanmada" value={<Money value={data.outstanding_uzs} />} />
              <Figure label="Bo‘sh kapital" value={<Money value={data.available_uzs} />} />
            </Figures>
            <DetailList
              rows={[
                ["Kiritilgan kapital", <Money key="c" value={data.contributions_uzs} />],
                ["Kapitaldan yechilgan", <Money key="w" value={data.withdrawals_uzs} />],
                ["Ajratilgan (yalpi)", <Money key="a" value={data.allocated_uzs} />],
                ["Qaytgan asosiy kapital", <Money key="r" value={data.returned_uzs} />],
                ["Foyda taqsimoti qaydlari", <Money key="d" value={data.recorded_distributions_uzs} />],
              ]}
            />

            {data.profile && (
              <Section title="Mening ma’lumotlarim">
                <DetailList
                  rows={[
                    ["Ism", data.profile.name ?? "—"],
                    ["Telefon", <span key="p" className="tabular-nums">{data.profile.phone ? formatPhone(data.profile.phone) : "—"}</span>],
                  ]}
                />
              </Section>
            )}

            <Section title="Moliyalashtirilgan buyurtmalar" description="Faqat sizning hisobingizga tegishli qaydlar.">
              {data.allocations.length ? (
                <>
                  <div className="hidden sm:block">
                    <TableFrame>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Buyurtma</TableHead>
                            <TableHead>Holat</TableHead>
                            <TableHead className="text-right">Ajratilgan</TableHead>
                            <TableHead className="text-right">Qaytgan</TableHead>
                            <TableHead className="text-right">Aylanmada</TableHead>
                            <TableHead className="text-right">Foyda</TableHead>
                            <TableHead className="w-0"><span className="sr-only">To‘lov jadvali</span></TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {data.allocations.map(a => (
                            <TableRow key={a.order_id}>
                              <TableCell>
                                <span className="font-medium tabular-nums">№ {a.number}</span>
                                <span className="block text-xs text-muted-foreground tabular-nums">{formatStamp(a.created_at)}</span>
                              </TableCell>
                              <TableCell>
                                {stateBadge(a)}
                              </TableCell>
                              <TableCell className="text-right">
                                <Money value={a.amount_uzs} />
                              </TableCell>
                              <TableCell className="text-right">
                                <Money value={a.returned_uzs} />
                              </TableCell>
                              <TableCell className="text-right font-medium">
                                <Money value={a.outstanding_uzs} />
                              </TableCell>
                              <TableCell className={a.profit_cents !== "0" ? "text-right font-medium text-success-foreground" : "text-right text-muted-foreground"}>
                                <MoneyCents value={a.profit_cents} />
                              </TableCell>
                              <TableCell className="text-right">{a.has_contract && <ContractView orderId={a.order_id} number={a.number} />}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </TableFrame>
                  </div>
                  <CardList label="Moliyalashtirilgan buyurtmalar">
                    {data.allocations.map(a => (
                      <CardListItem
                        key={a.order_id}
                        title={<span className="tabular-nums">№ {a.number}</span>}
                        meta={
                          <>
                            <span className="tabular-nums">{formatStamp(a.created_at)}</span>
                            {stateBadge(a)}
                            {a.has_contract && <ContractView orderId={a.order_id} number={a.number} compact />}
                          </>
                        }
                        value={<Money value={a.outstanding_uzs} />}
                        valueHint={
                          <>
                            <Money value={a.amount_uzs} /> dan · foyda <MoneyCents value={a.profit_cents} />
                          </>
                        }
                      />
                    ))}
                  </CardList>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">Ajratilgan kapital mavjud emas.</p>
              )}
            </Section>

            <Section title="Davriy hisobot" description="Davr operatsiya qayd etilgan sana bo‘yicha, Toshkent vaqtida. Joriy balansdan mustaqil.">
              <InvestorReport />
            </Section>
            <PeerPortfolios />
          </div>
        )}
        {!signedOut && <LogoutButton to="/investor" />}
      </main>
    </div>
  );
}
