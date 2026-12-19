"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { EmptyState, ErrorState, InlineError, LoadingBlock, Section, StatusBadge, errorText } from "./kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { staffFetch } from "@/lib/staff-client";

type Row = { account_id: string; name: string; founder: boolean; investor_bps: number | null };
type Data = { funds: { ehson: number; buxgalteriya: number; seller: number }; investors: Row[] };
const percent = (bps: number) => String(bps / 100).replace(".", ",");

/** Each investor's tariff (their own share of their part of the profit) and who the founders are. */
export function ProfitSettings() {
  const [data, setData] = useState<Data | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoadError("");
    try {
      const d = await staffFetch<Data>("/api/admin/settings/profit");
      setData(d);
      setDraft({});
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

  async function save(row: Row, body: Record<string, unknown>, done: string) {
    if (busy) return;
    setBusy(row.account_id);
    setError("");
    try {
      await staffFetch("/api/admin/settings/profit", "PUT", { accountId: row.account_id, ...body });
      toast.success(done);
      await load();
    } catch (e) {
      setError(errorText(e, "Saqlanmadi"));
    } finally {
      setBusy("");
    }
  }
  const parsed = (text: string) => (/^(100|[0-9]{1,2})$/.test(text.trim()) ? Number(text.trim()) * 100 : null);
  const founders = data?.investors.filter(r => r.founder).length ?? 0;

  const tariffInput = (r: Row, text: string, value: number | null) => <Input aria-label={`${r.name}: investor ulushi, foiz`} inputMode="numeric" placeholder="—" className="w-20 text-right tabular-nums" value={text} disabled={!!busy} aria-invalid={text !== "" && value === null ? true : undefined} onChange={e => setDraft(d => ({ ...d, [r.account_id]: e.target.value.replace(/[^0-9]/g, "").slice(0, 3) }))} />;

  return (
    <Section title="Foyda taqsimoti" description="Har bir investorning tarifi va ta’sischilar. Tarif o‘zgarishi keyingi sotuvlarga ta’sir qiladi; taqsimlangan sotuvlar o‘z tarifida qoladi.">
      {data && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>Sof foydadan avval:</span>
          <Badge variant="neutral">Ehson {percent(data.funds.ehson)}%</Badge>
          <Badge variant="neutral">Buxgalteriya {percent(data.funds.buxgalteriya)}%</Badge>
          <Badge variant="neutral">Sotuvchi (Izzat) {percent(data.funds.seller)}%</Badge>
          <span>Qolgani investor va kompaniya o‘rtasida tarif bo‘yicha; kompaniya ulushi ta’sischilarga teng.</span>
        </div>
      )}
      {loading ? (
        <LoadingBlock rows={4} label="Tariflar yuklanmoqda" />
      ) : loadError ? (
        <ErrorState message={loadError} onRetry={() => void load()} />
      ) : data?.investors.length ? (
        <>
          <InlineError message={error} />
          <ul className="flex flex-col divide-y rounded-xl border">
            {data.investors.map(r => {
              const text = draft[r.account_id] ?? (r.investor_bps === null ? "" : percent(r.investor_bps));
              const value = parsed(text);
              const changed = value !== null && value !== r.investor_bps;
              return (
                <li key={r.account_id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5">
                  <div className="flex min-w-0 flex-1 basis-40 flex-col">
                    <span className="truncate text-sm font-medium">{r.name}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {r.founder ? "Ta’sischi: o‘z qismini to‘liq oladi" : value === null ? (r.investor_bps === null ? "Tarif belgilanmagan" : "0–100 oralig‘ida butun son") : `Investor ${value / 100}% · kompaniya ${100 - value / 100}%`}
                    </span>
                  </div>
                  {r.investor_bps === null && !r.founder && <StatusBadge tone="warning">Tarif kerak</StatusBadge>}
                  {!r.founder && (
                    <form
                      className="flex items-center gap-2"
                      onSubmit={e => {
                        e.preventDefault();
                        if (changed && value !== null) void save(r, { investorBps: value }, "Tarif saqlandi.");
                      }}
                    >
                      <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
                        {tariffInput(r, text, value)}
                        <span aria-hidden="true">%</span>
                      </div>
                      <Button type="submit" size="sm" variant={changed ? "default" : "ghost"} disabled={!changed || !!busy}>
                        Saqlash
                      </Button>
                    </form>
                  )}
                  <div className="flex items-center gap-2 text-sm">
                    <Switch aria-label={`${r.name}: ta’sischi`} checked={r.founder} disabled={!!busy} onCheckedChange={checked => void save(r, { founder: !!checked }, checked ? "Ta’sischi qilib belgilandi." : "Ta’sischilardan olib tashlandi.")} />
                    <span aria-hidden="true">Ta’sischi</span>
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-muted-foreground">Ta’sischilar: {founders} ta.</p>
        </>
      ) : (
        <EmptyState title="Investor yo‘q" description="Investorlar sahifasida investor qo‘shilgach, tarifi shu yerda belgilanadi." />
      )}
    </Section>
  );
}
