"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog, ErrorState, InlineError, LoadingBlock, Money, Notice, RefreshButton, Section, SummaryList, errorText } from "./kit";
import { InvestorAllocator } from "./investor-allocator";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { staffFetch } from "@/lib/staff-client";

type Data = { debt?: { value: boolean; settled: boolean; available: boolean }; principal: string | null; allocations: { account_id: string; amount_uzs: string }[]; investors: { account_id: string; name: string; available_for_order_uzs: string }[]; enabled: boolean; can_assign?: boolean };

/**
 * `reallocate`: the Qarzlar page's "Investorlarga taqsimlash", which assigns investors to a debt
 * order after its sale. Elsewhere an instalment order may be marked "Qarzga" instead.
 */
export function OrderFunding({ endpoint, locked, version = 0, plain, onChanged, cash, reallocate }: { cash?: boolean; onChanged?: () => void; plain?: boolean; version?: number; endpoint: string; locked: boolean; reallocate?: boolean }) {
  const url = endpoint + "/funding";
  const [data, setData] = useState<Data | null>(null);
  const [entries, setEntries] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [confirm, setConfirm] = useState(false);
  const pending = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const d = await staffFetch<Data>(url);
      setData(d);
      setEntries(Object.fromEntries(d.allocations.map(a => [a.account_id, a.amount_uzs])));
    } catch (e) {
      setData(null);
      setLoadError(errorText(e, "Yuklab bo‘lmadi"));
    } finally {
      setLoading(false);
    }
  }, [url]);
  useEffect(() => {
    void load();
  }, [load, version]);

  const sum = Object.values(entries).reduce((s, v) => s + BigInt(v || "0"), BigInt(0));
  const principal = BigInt(data?.principal ?? "0");
  const canAssign = data?.can_assign !== false;
  const onDebt = !reallocate && !!data?.debt?.value;
  const editable = !!data?.enabled && !!data.principal && !locked && !busy && !loading && canAssign && !onDebt;
  const [debtBusy, setDebtBusy] = useState(false);
  async function setDebt(debt: boolean) {
    if (debtBusy) return;
    setDebtBusy(true);
    setError("");
    try {
      await staffFetch(url, "PATCH", { debt });
      if (debt) setEntries({});
      await load();
      toast.success(debt ? "Buyurtma qarzga belgilandi. U «Qarzlar» sahifasida turadi." : "«Qarzga» belgisi olib tashlandi.");
      onChanged?.();
    } catch (e) {
      setError(errorText(e, "Saqlash imkoni bo‘lmadi"));
    } finally {
      setDebtBusy(false);
    }
  }
  const overInvestor = (id: string) => {
    const n = BigInt(entries[id] || "0");
    return n > BigInt(0) && !data?.investors.some(i => i.account_id === id && n <= BigInt(i.available_for_order_uzs));
  };
  const chosen = Object.values(entries).filter(v => BigInt(v || "0") > BigInt(0)).length;
  // Funding covers the full cost exactly; saving an empty selection clears it.
  const exact = sum === principal || chosen === 0;
  // Settling a debt needs investors; elsewhere an empty selection clears the funding.
  const valid = exact && Object.keys(entries).every(id => !overInvestor(id)) && chosen <= 20 && (!reallocate || chosen > 0);
  const allocations = () =>
    Object.entries(entries)
      .filter(([, v]) => BigInt(v || "0") > BigInt(0))
      .map(([accountId, v]) => ({ accountId, amount: BigInt(v).toString() }));

  async function save() {
    if (!editable || !valid || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const r = await staffFetch<{ warning?: string | null }>(url, "PUT", { allocations: allocations() });
      setConfirm(false);
      await load();
      toast.success(reallocate ? "Qarz investorlarga taqsimlandi." : "Moliyalashtirish saqlandi.");
      if (r.warning) toast.warning(r.warning);
      onChanged?.();
    } catch (e) {
      setConfirm(false);
      setError(errorText(e, "Saqlash imkoni bo‘lmadi"));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <Section plain={plain} title="Investor moliyalashtirishi" description="Mahsulot tan narxi qaysi investor kapitalidan qoplanishini belgilang. Bu hisobga olish, pul o‘tkazilmaydi." action={<RefreshButton busy={loading || busy} onClick={() => void load()} />}>
      {loading && !data ? (
        <LoadingBlock label="Moliyalashtirish yuklanmoqda" />
      ) : loadError ? (
        <ErrorState message={loadError} onRetry={() => void load()} />
      ) : data ? (
        !data.principal ? (
          <Notice>Avval to‘lov shartlarida tan narxini saqlang. Investorlar shu tan narxiga biriktiriladi.</Notice>
        ) : (
          <>
            {!data.enabled && <Notice>Moliyalashtirish moduli server sozlamalarida o‘chirilgan.</Notice>}
            {locked && <Notice>Sotilgan yoki bekor qilingan buyurtmada taqsimot tahrirlanmaydi.</Notice>}
            {canAssign && !reallocate && (data.debt?.available || data.debt?.value) && (
              <Field orientation="horizontal">
                <Checkbox id="funding-debt" checked={!!data.debt?.value} disabled={debtBusy || !data.enabled} onCheckedChange={v => void setDebt(v === true)} />
                <FieldContent>
                  <FieldLabel htmlFor="funding-debt">Qarzga</FieldLabel>
                  <FieldDescription>Investorlar hozir belgilanmaydi. Boshlang‘ich va oylik to‘lovlar kutib turadi; investorlarda pul paydo bo‘lgach, «Qarzlar» sahifasida ularga taqsimlanadi.</FieldDescription>
                </FieldContent>
              </Field>
            )}
            {canAssign ? (
              <InvestorAllocator investors={data.investors} principal={principal} entries={entries} onChange={setEntries} disabled={!editable} />
            ) : (
              <>
                <Notice>Investorlarni faqat administrator biriktiradi. Siz buyurtmani davom ettiravering, taqsimotni administrator kiritadi.</Notice>
                {data.allocations.length > 0 && <SummaryList rows={[...data.allocations.map(a => [data.investors.find(i => i.account_id === a.account_id)?.name ?? "Investor", <Money key={a.account_id} value={a.amount_uzs} />] as [string, React.ReactNode]), ["Tan narxi", <Money key="p" value={principal} />]]} />}
              </>
            )}
            {canAssign && chosen > 0 && sum !== principal && <InlineError message={sum > principal ? "Ajratilgan summa tan narxidan oshib ketdi." : "Tan narxi to‘liq taqsimlanishi kerak. Qoldiq nol bo‘lguncha saqlab bo‘lmaydi."} />}
            <InlineError message={error} />
            {data.investors.length > 0 && !locked && canAssign && (
              <Button type="button" className="self-start" disabled={!editable || !valid} onClick={() => setConfirm(true)}>
                {reallocate ? "Investorlarga taqsimlash" : "Taqsimotni saqlash"}
              </Button>
            )}
            {!reallocate && <p className="max-w-prose text-xs text-pretty text-muted-foreground">
              {cash
                ? "Naqd sotuvda investorga kapital va foyda qanday qaytarilishi hali tasdiqlanmagan. Biriktirilgan kapital sotuvdan keyin aylanmada qoladi."
                : "Oylik tushumda kapital va foyda investorlarning shu buyurtmadagi ulushi bo‘yicha avtomatik hisoblanadi. Boshlang‘ich to‘lov qaytimini administrator tasdiqlaydi."}
            </p>}
            <ConfirmDialog open={confirm} onOpenChange={setConfirm} title={reallocate ? "Qarzni investorlarga taqsimlaysizmi?" : "Taqsimotni saqlaysizmi?"} description={reallocate ? "Ajratilgan summa investorlarning bo‘sh kapitalidan band qilinadi. Shu paytgacha tushgan boshlang‘ich va oylik to‘lovlar ularning ulushiga qarab taqsimlanadi. Bu amalni qaytarib bo‘lmaydi." : "Ajratilgan summa investorlarning bo‘sh kapitalidan band qilinadi."} confirmLabel={reallocate ? "Taqsimlash" : "Saqlash"} busy={busy} disabled={!valid} onConfirm={() => void save()}>
              <SummaryList rows={[...data.investors.filter(i => BigInt(entries[i.account_id] || "0") > BigInt(0)).map(i => [i.name, <Money key={i.account_id} value={entries[i.account_id]} />] as [string, React.ReactNode]), ["Jami", <Money key="sum" value={sum} />]]} />
            </ConfirmDialog>
          </>
        )
      ) : null}
    </Section>
  );
}
