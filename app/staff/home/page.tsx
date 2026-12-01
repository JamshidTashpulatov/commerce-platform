"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownIcon, ArrowUpIcon, ExternalLinkIcon } from "lucide-react";
import { toast } from "sonner";
import { ErrorState, InlineError, LoadingBlock, Notice, PageHeader, RefreshButton, Section, StatusBadge, SubmitButton, TextField, errorText, formatStamp } from "@/components/admin/kit";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from "@/components/ui/native-select";
import { formatFrom } from "@/lib/money";
import { staffFetch } from "@/lib/staff-client";

type Item = { id: string; name: string; category: string; image: string | null; fromPrice: string };
type Data = {
  selection: string[]; revision: number | null; updatedAt: string | null; enabled: boolean;
  products: Item[]; missing: { id: string; name: string | null }[]; heroLead: { id: string; name: string } | null; auto: string[];
};
const SLOTS = 4;
const slotsFrom = (ids: string[]) => Array.from({ length: SLOTS }, (_, i) => ids[i] ?? "");

export default function HomeAdmin() {
  const [data, setData] = useState<Data | null>(null);
  const [slots, setSlots] = useState<string[]>(slotsFrom([]));
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const fresh = await staffFetch<Data>("/api/admin/home");
      setData(fresh);
      // A chosen product that is no longer published leaves its slot empty in the editor.
      setSlots(slotsFrom(fresh.selection.map(id => (fresh.products.some(p => p.id === id) ? id : ""))));
    } catch (e) {
      setData(null);
      setLoadError(errorText(e, "Yuklab bo‘lmadi"));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const byId = useMemo(() => new Map((data?.products ?? []).map(p => [p.id, p])), [data]);
  const categories = useMemo(() => {
    const groups = new Map<string, Item[]>();
    for (const p of data?.products ?? []) groups.set(p.category, [...(groups.get(p.category) ?? []), p]);
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [data]);

  // The same fill rule as the home page: chosen products in order, gaps from the automatic order.
  const preview = useMemo(() => {
    const chosen = slots.filter(Boolean);
    const tiles: { item: Item; auto: boolean }[] = chosen.map(id => byId.get(id)).filter((p): p is Item => !!p).map(item => ({ item, auto: false }));
    for (const id of data?.auto ?? []) {
      if (tiles.length >= SLOTS) break;
      const item = byId.get(id);
      if (item && !tiles.some(t => t.item.id === id)) tiles.push({ item, auto: true });
    }
    return tiles;
  }, [slots, data, byId]);

  const chosenCount = slots.filter(Boolean).length;
  const duplicate = new Set(slots.filter(Boolean)).size !== chosenCount;
  const saved = slotsFrom(data?.selection ?? []).join(",") === slots.join(",");
  const set = (i: number, id: string) => setSlots(s => s.map((v, j) => (j === i ? id : v)));
  const swap = (i: number, j: number) => setSlots(s => { const n = [...s]; [n[i], n[j]] = [n[j], n[i]]; return n; });

  async function save() {
    if (!data?.enabled || pending.current || duplicate) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await staffFetch("/api/admin/home", "POST", { productIds: slots.filter(Boolean), revision: data.revision });
      toast.success("Bosh sahifa yangilandi.");
      await load();
    } catch (e) {
      setError(errorText(e, "Saqlanmadi"));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const header = (
    <PageHeader title="Bosh sahifa mahsulotlari" description="Banner ostidagi to‘rtta katta plitka. Mahsulot va tartibni tanlang; bo‘sh joyni sayt o‘zi to‘ldiradi.">
      <RefreshButton busy={loading} onClick={() => void load()} />
      <Button variant="outline" nativeButton={false} render={<a href="/" target="_blank" rel="noopener noreferrer" />}>
        <ExternalLinkIcon data-icon="inline-start" />
        Saytda ko‘rish
      </Button>
    </PageHeader>
  );
  if (loading && !data) return <>{header}<LoadingBlock rows={5} label="Yuklanmoqda" /></>;
  if (!data) return <>{header}<ErrorState message={loadError || "Yuklab bo‘lmadi"} onRetry={() => void load()} /></>;

  return (
    <>
      {header}
      {!data.enabled && <Notice>Katalog tahriri server sozlamalarida o‘chirilgan. Tanlovni faqat ko‘rish mumkin.</Notice>}
      {data.missing.length > 0 && (
        <Notice>
          {data.missing.map(m => m.name ?? "Mahsulot").join(", ")} endi saytda e’lon qilinmagan. Uning o‘rnida avtomatik tanlangan mahsulot ko‘rsatilmoqda. Boshqa mahsulot tanlab saqlang.
        </Notice>
      )}
      {chosenCount < SLOTS && <Notice>{chosenCount === 0 ? "Hech narsa tanlanmagan: to‘rttala plitkani sayt o‘zi tanlaydi (har turkumning eng qimmat modeli)." : `${SLOTS - chosenCount} ta joy bo‘sh. Uni sayt o‘zi to‘ldiradi (har turkumning eng qimmat modeli).`}</Notice>}
      {data.heroLead && <Notice>Bosh sahifa banneri e’lon qilinmagan, shuning uchun tepada {data.heroLead.name} turadi va u avtomatik plitkalarga qo‘shilmaydi.</Notice>}

      <form className="flex flex-col gap-6" onSubmit={e => { e.preventDefault(); void save(); }}>
        <Section title="Tanlov" description={data.updatedAt ? "Oxirgi o‘zgarish: " + formatStamp(data.updatedAt) : "Hali saqlanmagan."}>
          <ol className="flex flex-col gap-4">
            {slots.map((id, i) => (
              <li key={i} className="flex flex-wrap items-end gap-2">
                <TextField label={`${i + 1}-plitka`} className="min-w-0 flex-1 basis-64">
                  {fieldId => (
                    <NativeSelect id={fieldId} name={`slot-${i + 1}`} className="w-full" disabled={busy} value={id} onChange={e => set(i, e.target.value)}>
                      <NativeSelectOption value="">Avtomatik</NativeSelectOption>
                      {categories.map(([category, items]) => (
                        <NativeSelectOptGroup key={category} label={category}>
                          {items.map(p => <NativeSelectOption key={p.id} value={p.id}>{p.name}</NativeSelectOption>)}
                        </NativeSelectOptGroup>
                      ))}
                    </NativeSelect>
                  )}
                </TextField>
                <Button type="button" variant="outline" size="icon" aria-label={`${i + 1}-plitkani yuqoriga`} disabled={busy || i === 0} onClick={() => swap(i, i - 1)}><ArrowUpIcon /></Button>
                <Button type="button" variant="outline" size="icon" aria-label={`${i + 1}-plitkani pastga`} disabled={busy || i === SLOTS - 1} onClick={() => swap(i, i + 1)}><ArrowDownIcon /></Button>
              </li>
            ))}
          </ol>
          {duplicate && <InlineError message="Bitta mahsulot ikki joyda tanlangan." />}
        </Section>

        <Section title="Ko‘rinishi" description="Kompyuterda 2×2, telefonda ketma-ket. Saqlanmagan o‘zgarishlar ham shu yerda ko‘rinadi.">
          <div className="grid gap-3 sm:grid-cols-2">
            {preview.map(({ item, auto }, i) => (
              <div key={item.id} className="flex flex-col items-center gap-1 overflow-hidden rounded-lg bg-muted/60 px-4 pt-5 text-center">
                <div className="flex w-full items-center justify-between text-xs text-muted-foreground">
                  <span>{i + 1}</span>
                  {auto ? <StatusBadge tone="info">Avtomatik</StatusBadge> : <StatusBadge tone="success">Tanlangan</StatusBadge>}
                </div>
                <p className="text-xs text-muted-foreground">{item.category}</p>
                <p className="text-base font-semibold">{item.name}</p>
                <p className="text-sm">{formatFrom(item.fromPrice)}</p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {item.image ? <img src={item.image} alt="" className="mt-2 h-28 w-full object-contain" referrerPolicy="no-referrer" /> : <div className="mt-2 h-28" />}
              </div>
            ))}
          </div>
        </Section>

        <InlineError message={error} />
        <SubmitButton busy={busy} disabled={!data.enabled || busy || duplicate || saved} className="self-start">
          Saqlash
        </SubmitButton>
      </form>
    </>
  );
}
