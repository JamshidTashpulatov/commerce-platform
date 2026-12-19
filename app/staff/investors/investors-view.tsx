"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRightIcon, PlusIcon } from "lucide-react";
import { toast } from "sonner";
import { CardList, CardListItem, EmptyState, ErrorState, Figure, Figures, InlineError, LoadingBlock, Money, Notice, PageHeader, StatusBadge, SubmitButton, TableFrame, TextField, errorText } from "@/components/admin/kit";
import { CapitalCaveat } from "@/components/admin/capital-caveat";
import { CapitalEntryDialog } from "@/components/admin/investor-capital-entry";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { staffFetch } from "@/lib/staff-client";
import { toneFor } from "@/lib/ui/status-tone";
import type { InvestorBalance } from "@/lib/server/finance-reports";

export type InvestorsData = { items: InvestorBalance[]; enabled: boolean };
export const signInLabels = { linked: "Telegram ulangan", pending: "Tasdiq kutilmoqda", none: "Ulanmagan" } as const;
export const principalOf = (i: InvestorBalance) => BigInt(i.contributed) - BigInt(i.withdrawn);
export const formatLocalPhone = (d: string) => [d.slice(0, 2), d.slice(2, 5), d.slice(5, 7), d.slice(7, 9)].filter(Boolean).join(" ");
/** Nine digits after +998; a pasted full number with the country code is accepted too. */
export const localPhoneDigits = (value: string) => value.replace(/[^0-9]/g, "").replace(/^998(?=\d{9})/, "").slice(0, 9);
const total = (items: InvestorBalance[], pick: (i: InvestorBalance) => bigint) => items.reduce((s, i) => s + pick(i), BigInt(0));

export function InvestorsView({ initial }: { initial: InvestorsData | null }) {
  const [data, setData] = useState<InvestorsData | null>(initial);
  const [loading, setLoading] = useState(!initial);
  const [loadError, setLoadError] = useState("");
  const [entryOpen, setEntryOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setLoadError("");
    try {
      setData(await staffFetch<InvestorsData>("/api/admin/investors", "GET", undefined, signal));
    } catch (e) {
      if (signal?.aborted) return;
      setLoadError(errorText(e, "Yuklab bo‘lmadi"));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);
  useEffect(() => {
    if (initial) return;
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [initial, load]);

  const items = data?.items ?? [];
  const canRecord = !!data?.enabled && items.length > 0;
  return (
    <>
      <PageHeader title="Investorlar" description="Kapital qaydlari va kirish holati. Pul tizim orqali o‘tkazilmaydi, faqat qayd etiladi.">
        <Button type="button" variant="outline" onClick={() => setCreateOpen(true)}>
          <PlusIcon data-icon="inline-start" />
          Investor qo‘shish
        </Button>
        {items.length > 0 && (
          <Button type="button" disabled={!canRecord} onClick={() => setEntryOpen(true)}>
            Kapital qaydi
          </Button>
        )}
      </PageHeader>

      {loading && !data ? (
        <LoadingBlock rows={6} label="Investorlar yuklanmoqda" />
      ) : !data ? (
        <ErrorState message={loadError || "Yuklab bo‘lmadi"} onRetry={() => void load()} />
      ) : !items.length ? (
        <EmptyState title="Investor hisoblari hali yo‘q" description="Investor qo‘shing, so‘ng uning kapitalini qayd eting.">
          <Button type="button" onClick={() => setCreateOpen(true)}>
            <PlusIcon data-icon="inline-start" />
            Investor qo‘shish
          </Button>
        </EmptyState>
      ) : (
        <div aria-busy={loading || undefined} className="flex flex-col gap-6 transition-opacity aria-busy:opacity-60">
          {!data.enabled && <Notice tone="warning">Kapital qaydlari server sozlamalarida o‘chirilgan. Hisobotlar faqat ko‘rish uchun.</Notice>}
          <InlineError message={loadError} />
          <div className="flex flex-col gap-3">
            <Figures>
              <Figure label="Asosiy kapital" value={<Money value={total(items, principalOf)} />} hint={`${items.length} ta investor`} />
              <Figure label="Aylanmada" value={<Money value={total(items, i => BigInt(i.outstanding))} />} hint="Buyurtmalarda" />
              <Figure label="Bo‘sh kapital" value={<Money value={total(items, i => BigInt(i.available))} />} tone={total(items, i => BigInt(i.available)) < BigInt(0) ? "danger" : undefined} hint="Ajratish mumkin" />
              <Figure label="Foyda qaydlari" value={<Money value={total(items, i => BigInt(i.distributed))} />} hint="Qo‘lda qayd etilgan" />
            </Figures>
            <CapitalCaveat inline />
          </div>

          <div className="hidden sm:block">
            <TableFrame>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Investor</TableHead>
                    <TableHead>Kirish</TableHead>
                    <TableHead className="text-right">Asosiy kapital</TableHead>
                    <TableHead className="text-right">Aylanmada</TableHead>
                    <TableHead className="text-right">Bo‘sh kapital</TableHead>
                    <TableHead className="w-8">
                      <span className="sr-only">Ochish</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map(i => (
                    <TableRow key={i.account_id} className="relative">
                      <TableCell>
                        <Link href={"/staff/investors/" + i.account_id} className="font-medium after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring/40" aria-label={i.name + " hisoboti"}>
                          {i.name}
                        </Link>
                        <span className="block text-xs text-muted-foreground tabular-nums">{i.phone_masked ?? "Telefon kiritilmagan"}</span>
                      </TableCell>
                      <TableCell>
                        <StatusBadge dot tone={toneFor("signIn", i.sign_in)}>
                          {signInLabels[i.sign_in]}
                        </StatusBadge>
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        <Money value={principalOf(i)} />
                      </TableCell>
                      <TableCell className="text-right">
                        <Money value={i.outstanding} />
                      </TableCell>
                      <TableCell className="text-right">
                        <Money value={i.available} className={i.available.startsWith("-") ? "text-danger-foreground" : undefined} />
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        <ChevronRightIcon aria-hidden="true" className="size-4" />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableFrame>
          </div>
          <CardList label="Investorlar">
            {items.map(i => (
              <CardListItem
                key={i.account_id}
                title={
                  <Link href={"/staff/investors/" + i.account_id} className="after:absolute after:inset-0" aria-label={i.name + " hisoboti"}>
                    {i.name}
                  </Link>
                }
                meta={
                  <StatusBadge dot tone={toneFor("signIn", i.sign_in)}>
                    {signInLabels[i.sign_in]}
                  </StatusBadge>
                }
                value={<Money value={principalOf(i)} />}
                valueHint={
                  <>
                    Bo‘sh <Money value={i.available} />
                  </>
                }
              />
            ))}
          </CardList>
        </div>
      )}

      <CreateInvestorDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={() => load()} />
      {data && <CapitalEntryDialog open={entryOpen} onOpenChange={setEntryOpen} investors={items} onSaved={() => load()} />}
    </>
  );
}

function CreateInvestorDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (open: boolean) => void; onCreated: () => Promise<void> }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const phoneDigits = localPhoneDigits(phone);

  async function create() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await staffFetch("/api/admin/investors/accounts", "POST", { name, phone: "+998" + phoneDigits });
      setName("");
      setPhone("");
      onOpenChange(false);
      toast.success("Investor hisobi yaratildi.");
      await onCreated();
    } catch (e) {
      setError(errorText(e, "Hisob yaratilmadi"));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (busy) return;
        onOpenChange(next);
        if (next) setError("");
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Investor qo‘shish</DialogTitle>
          <DialogDescription>Investor Telegram mini ilovasi orqali kiradi va faqat ko‘radi. Kapitalni keyin «Kapital qaydi» orqali kiritasiz.</DialogDescription>
        </DialogHeader>
        <form
          id="investor-create"
          className="grid gap-4"
          onSubmit={e => {
            e.preventDefault();
            void create();
          }}
        >
          <TextField label="Investor nomi">{fieldId => <Input id={fieldId} name="name" required minLength={2} maxLength={120} autoComplete="off" value={name} disabled={busy} onChange={e => setName(e.target.value)} />}</TextField>
          <TextField label="Telefon raqam" description="Birinchi kirishda investor shu raqamni Telegram orqali tasdiqlaydi." error={phoneDigits.length > 0 && phoneDigits.length < 9 ? "9 ta raqam kiriting: operator kodi va nomer." : undefined}>
            {fieldId => <PhoneInput id={fieldId} digits={phoneDigits} disabled={busy} onChange={setPhone} />}
          </TextField>
          <InlineError message={error} />
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
            Bekor qilish
          </Button>
          <SubmitButton form="investor-create" busy={busy} disabled={name.trim().length < 2 || phoneDigits.length !== 9}>
            Hisob yaratish
          </SubmitButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PhoneInput({ id, digits, disabled, onChange }: { id: string; digits: string; disabled?: boolean; onChange: (value: string) => void }) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-xs text-muted-foreground" aria-hidden="true">
        +998
      </span>
      <Input id={id} name="phone" type="tel" inputMode="numeric" autoComplete="off" required className="pl-12 tabular-nums" placeholder="90 123 45 67" value={formatLocalPhone(digits)} disabled={disabled} onChange={e => onChange(e.target.value)} />
    </div>
  );
}
