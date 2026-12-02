"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { EmptyState, ErrorState, InlineError, LoadingBlock, Section, TableFrame, errorText } from "./kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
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

  return (
    <Section title="Foyda taqsimoti" description={data ? `Sof foydadan Ehson ${percent(data.funds.ehson)}%, Buxgalteriya ${percent(data.funds.buxgalteriya)}%, Sotuvchi (Izzat) ${percent(data.funds.seller)}%. Qolgani investor va kompaniya o‘rtasida tarif bo‘yicha bo‘linadi; kompaniya ulushi ta’sischilarga teng taqsimlanadi.` : undefined}>
      {loading ? (
        <LoadingBlock rows={4} label="Tariflar yuklanmoqda" />
      ) : loadError ? (
        <ErrorState message={loadError} onRetry={() => void load()} />
      ) : data?.investors.length ? (
        <>
          <InlineError message={error} />
          <TableFrame>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Investor</TableHead>
                  <TableHead>Ta’sischi</TableHead>
                  <TableHead className="text-right">Investor ulushi, %</TableHead>
                  <TableHead className="text-right">Kompaniya, %</TableHead>
                  <TableHead className="text-right">
                    <span className="sr-only">Amal</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.investors.map(r => {
                  const text = draft[r.account_id] ?? (r.investor_bps === null ? "" : percent(r.investor_bps));
                  const value = parsed(text);
                  const changed = value !== null && value !== r.investor_bps;
                  return (
                    <TableRow key={r.account_id}>
                      <TableCell className="font-medium whitespace-normal">{r.name}</TableCell>
                      <TableCell>
                        <Switch aria-label={`${r.name}: ta’sischi`} checked={r.founder} disabled={!!busy} onCheckedChange={checked => void save(r, { founder: !!checked }, checked ? "Ta’sischi qilib belgilandi." : "Ta’sischilardan olib tashlandi.")} />
                      </TableCell>
                      <TableCell className="text-right">
                        {r.founder ? (
                          <span className="tabular-nums">100</span>
                        ) : (
                          <Input aria-label={`${r.name}: investor ulushi, foiz`} inputMode="numeric" placeholder="belgilanmagan" className="ml-auto w-28 text-right tabular-nums" value={text} disabled={!!busy} aria-invalid={text !== "" && value === null ? true : undefined} onChange={e => setDraft(d => ({ ...d, [r.account_id]: e.target.value.replace(/[^0-9]/g, "").slice(0, 3) }))} />
                        )}
                      </TableCell>
                      <TableCell className="text-right text-muted-foreground tabular-nums">{r.founder ? 0 : value === null ? "—" : 100 - value / 100}</TableCell>
                      <TableCell className="text-right">
                        {!r.founder && (
                          <Button type="button" variant="secondary" disabled={!changed || !!busy} onClick={() => value !== null && void save(r, { investorBps: value }, "Tarif saqlandi.")}>
                            Saqlash
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableFrame>
          <p className="text-sm text-muted-foreground">
            Ta’sischilar: {founders} ta. Ta’sischi o‘z qismini to‘liq oladi. Tarif o‘zgarishi keyingi sotuvlarga ta’sir qiladi; taqsimlangan sotuvlar o‘z tarifida qoladi.
          </p>
        </>
      ) : (
        <EmptyState title="Investor yo‘q" />
      )}
    </Section>
  );
}
