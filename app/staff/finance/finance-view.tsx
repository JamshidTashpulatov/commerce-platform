"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowRightIcon } from "lucide-react";
import { ProfitDistribution } from "@/components/admin/profit-distribution";
import { CapitalCaveat } from "@/components/admin/capital-caveat";
import { DetailList, ErrorState, Figure, Figures, LoadingBlock, Money, PageHeader, RefreshButton, Section, errorText } from "@/components/admin/kit";
import { buttonVariants } from "@/components/ui/button";
import { staffFetch } from "@/lib/staff-client";
import type { FundSummary, ProfitDistributionData } from "@/lib/server/finance-reports";

export function FinanceView({ initialSummary, initialDistribution }: { initialSummary: FundSummary | null; initialDistribution: ProfitDistributionData | null }) {
  const [summary, setSummary] = useState<FundSummary | null>(initialSummary);
  const [distribution, setDistribution] = useState<ProfitDistributionData | null>(initialDistribution);
  const [loading, setLoading] = useState(!initialSummary || !initialDistribution);
  const [error, setError] = useState("");
  const [distributionError, setDistributionError] = useState("");

  // Both reports are independent: one request each, in parallel; a failure of one keeps the other.
  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    setDistributionError("");
    const [s, d] = await Promise.allSettled([staffFetch<FundSummary>("/api/admin/finance", "GET", undefined, signal), staffFetch<ProfitDistributionData>("/api/admin/finance/distribution", "GET", undefined, signal)]);
    if (signal?.aborted) return;
    if (s.status === "fulfilled") setSummary(s.value);
    else setError(errorText(s.reason, "Yuklanmadi"));
    if (d.status === "fulfilled") setDistribution(d.value);
    else setDistributionError(errorText(d.reason, "Yuklanmadi"));
    setLoading(false);
  }, []);
  useEffect(() => {
    if (initialSummary && initialDistribution) return;
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [initialSummary, initialDistribution, load]);

  const overdue = summary ? BigInt(summary.overdue_schedule_balance_uzs) : BigInt(0);
  const available = summary ? BigInt(summary.available_principal_uzs) : BigInt(0);
  const net = summary ? BigInt(summary.recorded_fund_net_uzs) : BigInt(0);
  const link = buttonVariants({ variant: "link", className: "h-auto self-start px-0" });
  return (
    <>
      <PageHeader title="Fond hisoboti" description="Qayd etilgan pul harakati, investorlar kapitali, qarzdorlik va foyda taqsimoti.">
        <RefreshButton busy={loading} onClick={() => void load()} />
      </PageHeader>
      {loading && !summary ? (
        <LoadingBlock rows={6} label="Hisobot yuklanmoqda" />
      ) : !summary ? (
        <ErrorState message={error || "Yuklanmadi"} onRetry={() => void load()} />
      ) : (
        <>
          <div aria-busy={loading || undefined} className="flex flex-col gap-3 transition-opacity aria-busy:opacity-60">
            {error && <ErrorState message={error} onRetry={() => void load()} />}
            <Figures>
              <Figure label="Sof qayd etilgan harakat" value={<Money value={net} />} tone={net < BigInt(0) ? "danger" : undefined} hint="Kassa qoldig‘i emas" />
              <Figure label="Investorlar kapitali" value={<Money value={summary.net_contributed_capital_uzs} />} hint={<>Aylanmada <Money value={summary.outstanding_principal_uzs} /></>} />
              <Figure label="Bo‘sh kapital" value={<Money value={available} />} tone={available < BigInt(0) ? "danger" : undefined} hint="Tizimdagi qaydlar bo‘yicha" />
              <Figure label="Nasiya qoldig‘i" value={<Money value={summary.installment_schedule_balance_uzs} />} hint="Faol jadvallar" />
              <Figure label="Muddati o‘tgan" value={<Money value={overdue} />} tone={overdue > BigInt(0) ? "danger" : "muted"} hint={overdue > BigInt(0) ? "To‘lanmagan oylar" : "Kechikish yo‘q"} />
            </Figures>
          </div>

          {distribution ? (
            <ProfitDistribution data={distribution} onChanged={() => load()} />
          ) : (
            <Section title="Foyda taqsimoti">
              <ErrorState message={distributionError || "Yuklanmadi"} onRetry={() => void load()} />
            </Section>
          )}

          <div className="grid gap-x-10 gap-y-6 lg:grid-cols-2">
            <Section title="Qayd etilgan pul harakati" description="Faqat mavjud qaydlar asosida. Bank yoki naqd qoldig‘i emas.">
              <DetailList
                className="sm:grid-cols-1"
                rows={[
                  ["Boshlang‘ich va to‘liq to‘lovlar", <Money key="m" value={summary.manual_receipts_uzs} />],
                  ["Oylik tushum", <Money key="s" value={summary.scheduled_receipts_uzs} />],
                  ["Foyda taqsimoti qaydlari", <Money key="d" value={summary.recorded_distributions_uzs} />],
                ]}
              />
              <Link className={link} href="/staff/cashbook">
                Kassa hisoboti
                <ArrowRightIcon data-icon="inline-end" />
              </Link>
            </Section>
            <Section title="Investorlar kapitali">
              <DetailList
                className="sm:grid-cols-1"
                rows={[
                  ["Ajratilgan (yalpi)", <Money key="a" value={summary.allocated_principal_uzs} />],
                  ["Qaytgan asosiy kapital", <Money key="r" value={summary.returned_principal_uzs} />],
                  ["Aylanmadagi kapital", <Money key="o" value={summary.outstanding_principal_uzs} />],
                ]}
              />
              <CapitalCaveat inline />
              <Link className={link} href="/staff/investors">
                Investorlar
                <ArrowRightIcon data-icon="inline-end" />
              </Link>
            </Section>
          </div>
          <p className="text-xs text-muted-foreground">Qarzdorlikka faollashtirilmagan shartnomalar va tarixiy Excel ma’lumotlari kiritilmagan.</p>
        </>
      )}
    </>
  );
}
