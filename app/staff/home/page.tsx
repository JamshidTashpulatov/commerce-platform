"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownIcon, ArrowUpIcon, ExternalLinkIcon } from "lucide-react";
import { toast } from "sonner";
import { FormActions } from "@/components/admin/form-layout";
import { ErrorState, InlineError, LoadingBlock, Notice, PageHeader, RefreshButton, StatusBadge, SubmitButton, errorText, formatStamp } from "@/components/admin/kit";
import { Button } from "@/components/ui/button";
import { formatFrom } from "@/lib/money";
import { staffFetch } from "@/lib/staff-client";
import { toneFor } from "@/lib/ui/status-tone";
import { Choice } from "@/components/admin/choice";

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

  const inflight = useRef<AbortController | null>(null);
  // A newer read (or leaving the page) aborts the older one, so a stale answer never lands.
  const load = useCallback(async () => {
    inflight.current?.abort();
    const controller = new AbortController();
    inflight.current = controller;
    setLoading(true);
    setLoadError("");
    try {
      const fresh = await staffFetch<Data>("/api/admin/home", "GET", undefined, controller.signal);
      if (!controller.signal.aborted) {
        setData(fresh);
        // A chosen product that is no longer published leaves its slot empty in the editor.
        setSlots(slotsFrom(fresh.selection.map(id => (fresh.products.some(p => p.id === id) ? id : ""))));
      }
    } catch (e) {
      if (!controller.signal.aborted) setLoadError(errorText(e, "Yuklab bo‘lmadi"));
    } finally {
      if (inflight.current === controller) {
        inflight.current = null;
        setLoading(false);
      }
    }
  }, []);
  useEffect(() => {
    void load();
    return () => inflight.current?.abort();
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
  if (!data && !loadError) return <>{header}<LoadingBlock rows={5} label="Yuklanmoqda" /></>;
  if (!data) return <>{header}<ErrorState message={loadError || "Yuklab bo‘lmadi"} onRetry={() => void load()} /></>;

  const options = [{ value: "", label: "Avtomatik" }, ...categories.flatMap(([category, items]) => items.map(p => ({ value: p.id, label: p.name, group: category })))];
  // One calm line about how the gaps are filled, instead of a stack of notices.
  const autoNote = [chosenCount < SLOTS ? (chosenCount === 0 ? "Hech narsa tanlanmagan: to‘rttala plitkani sayt o‘zi tanlaydi (har turkumning eng qimmat modeli)." : `${SLOTS - chosenCount} ta bo‘sh joyni sayt o‘zi to‘ldiradi (har turkumning eng qimmat modeli).`) : "", data.heroLead ? `Banner e’lon qilinmagan, shuning uchun tepada ${data.heroLead.name} turadi va u plitkalarga qo‘shilmaydi.` : ""].filter(Boolean).join(" ");

  return (
    <>
      {header}
      {!data.enabled && <Notice tone="warning">Katalog tahriri server sozlamalarida o‘chirilgan. Tanlovni faqat ko‘rish mumkin.</Notice>}
      <InlineError message={loadError} />
      {data.missing.length > 0 && (
        <Notice tone="warning">
          {data.missing.map(m => m.name ?? "Mahsulot").join(", ")} endi saytda e’lon qilinmagan, uning o‘rnida avtomatik mahsulot turibdi. Boshqasini tanlab saqlang.
        </Notice>
      )}

      <form className="flex flex-col gap-6" onSubmit={e => { e.preventDefault(); void save(); }}>
        <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <section aria-labelledby="home-slots" className="flex flex-col gap-3">
            <div>
              <h2 id="home-slots" className="text-sm font-semibold">Tanlov</h2>
              <p className="mt-1 text-xs text-muted-foreground">{data.updatedAt ? "Oxirgi o‘zgarish: " + formatStamp(data.updatedAt) : "Hali saqlanmagan."}</p>
            </div>
            <ol className="flex flex-col divide-y rounded-xl border">
              {slots.map((id, i) => (
                <li key={i} className="flex items-center gap-2 py-2 pr-2 pl-3">
                  <span className="w-4 shrink-0 text-sm font-medium text-muted-foreground tabular-nums" aria-hidden="true">{i + 1}</span>
                  <Choice name={`slot-${i + 1}`} aria-label={`${i + 1}-plitka`} className="min-w-0 flex-1" disabled={busy || !data.enabled} value={id} onValueChange={v => set(i, v)} options={options} />
                  <Button type="button" variant="ghost" size="icon" aria-label={`${i + 1}-plitkani yuqoriga`} disabled={busy || i === 0} onClick={() => swap(i, i - 1)}><ArrowUpIcon /></Button>
                  <Button type="button" variant="ghost" size="icon" aria-label={`${i + 1}-plitkani pastga`} disabled={busy || i === SLOTS - 1} onClick={() => swap(i, i + 1)}><ArrowDownIcon /></Button>
                </li>
              ))}
            </ol>
            {duplicate && <InlineError message="Bitta mahsulot ikki joyda tanlangan." />}
            {autoNote && <p className="text-xs text-pretty text-muted-foreground">{autoNote}</p>}
          </section>

          <section aria-labelledby="home-preview" className="flex flex-col gap-3">
            <div>
              <h2 id="home-preview" className="text-sm font-semibold">Ko‘rinishi</h2>
              <p className="mt-1 text-xs text-muted-foreground">Kompyuterda 2×2, telefonda ketma-ket. Saqlanmagan o‘zgarishlar ham ko‘rinadi.</p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {preview.map(({ item, auto }, i) => (
                <div key={item.id} className="relative flex flex-col items-center gap-0.5 overflow-hidden rounded-xl bg-fill-1 px-3 pt-4 text-center">
                  <span className="absolute top-2 left-2.5 text-2xs text-muted-foreground tabular-nums">{i + 1}</span>
                  {auto && <span className="absolute top-2 right-2"><StatusBadge tone={toneFor("homeSlot", "auto")}>Avtomatik</StatusBadge></span>}
                  <p className="mt-3 text-2xs text-muted-foreground">{item.category}</p>
                  <p className="line-clamp-1 text-sm font-semibold">{item.name}</p>
                  <p className="text-xs">{formatFrom(item.fromPrice)}</p>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {item.image ? <img src={item.image} alt="" loading="lazy" className="mt-2 h-20 w-full object-contain" referrerPolicy="no-referrer" /> : <div className="mt-2 h-20" />}
                </div>
              ))}
            </div>
          </section>
        </div>

        <InlineError message={error} />
        <FormActions sticky>
          <span className="mr-auto text-sm text-muted-foreground" role="status">{saved ? "" : "Saqlanmagan o‘zgarishlar"}</span>
          {!saved && (
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setSlots(slotsFrom(data.selection.map(id => (data.products.some(p => p.id === id) ? id : ""))))}>
              Bekor qilish
            </Button>
          )}
          <SubmitButton busy={busy} disabled={!data.enabled || busy || duplicate || saved}>
            Saqlash
          </SubmitButton>
        </FormActions>
      </form>
    </>
  );
}
