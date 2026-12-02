"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, ImagePlusIcon, PlusIcon, Trash2Icon, XIcon } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog, InlineError, Money, MoneyInput, Notice, TextField, errorText } from "./kit";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { planOptionChange, planProblemText, selectionKey, type OptionPlan } from "@/lib/catalog-option-plan";
import type { OptionGroup, OptionSelection } from "@/lib/catalog-options";
import { staffFetch } from "@/lib/staff-client";
import { modelFamily } from "@/lib/storefront";
import { cn } from "@/lib/utils";

export type CatalogProduct = { id: string; name: string; category: string; model: string | null; description: string; image_url: string | null; media?: string[]; published: boolean; revision: number; option_groups: OptionGroup[] };
export type CatalogVariant = { id: string; product_id: string; sku: string; color: string; storage_label: string | null; price_uzs: string; quantity: number; active: boolean; revision: number; option_values: OptionSelection; image_url: string | null };
export const combination = (v: { option_values: OptionSelection; color: string; storage_label: string | null }) => (Object.keys(v.option_values).length ? Object.values(v.option_values).join(" · ") : [v.storage_label, v.color].filter(Boolean).join(" · "));

// The editor keeps where each attribute and value came from, so a rename is a rename and not a removal plus an addition.
type DraftValue = { key: string; origin: string | null; label: string; imageUrl: string | null };
type DraftGroup = { key: string; origin: string | null; name: string; affectsPrice: boolean; values: DraftValue[] };
/** What can be edited on one variant row. Existing variants are keyed by id, new ones by their combination. */
type RowDraft = { sku: string; price: string; quantity: string; active: boolean; imageUrl: string | null };
type Draft = { name: string; description: string; category: string; model: string; published: boolean; media: string[]; groups: DraftGroup[]; rows: Record<string, RowDraft>; assign: Record<string, Record<string, string>>; basePrice: string };
const uid = () => crypto.randomUUID();
const priceOk = (v: string) => /^[1-9][0-9]{0,8}$/.test(v);
const quantityOk = (v: string) => /^(0|[1-9][0-9]{0,4}|100000)$/.test(v);
const digits = (v: string) => v.replace(/[^0-9]/g, "").replace(/^0+(?=\d)/, "").slice(0, 6);
const MAX_ROWS = 400;

async function uploadImage(file: File): Promise<string> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("JPG, PNG yoki WebP formatini tanlang.");
  if (!file.size || file.size > 3 * 1024 * 1024) throw new Error("Fayl hajmi 3 MB dan oshmasligi kerak.");
  const r = await fetch("/api/admin/catalog/media", { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": file.type }, body: file });
  const d = await r.json();
  if (!r.ok || typeof d.url !== "string" || !d.url.startsWith("/api/catalog/media/")) throw new Error(d.error || "Rasm yuklanmadi");
  return d.url;
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-3 rounded-lg border p-3 sm:p-4">
      <h2 className="text-sm font-medium">{title}</h2>
      {children}
    </section>
  );
}

function initialDraft(product: CatalogProduct | null, variants: CatalogVariant[]): Draft {
  const rows: Record<string, RowDraft> = {};
  for (const v of variants) rows[v.id] = { sku: v.sku, price: v.price_uzs, quantity: String(v.quantity), active: v.active, imageUrl: v.image_url };
  // A new product starts with one default variant; options and more variants appear when the first option is added.
  if (!product) rows.default = { sku: "", price: "", quantity: "0", active: true, imageUrl: null };
  return {
    name: product?.name ?? "",
    description: product?.description ?? "",
    category: product?.category ?? "",
    model: product?.model ?? "",
    published: product?.published ?? false,
    media: product?.media?.length ? product.media : product?.image_url ? [product.image_url] : [],
    groups: (product?.option_groups ?? []).map(g => ({ key: uid(), origin: g.name, name: g.name, affectsPrice: g.affectsPrice, values: g.values.map(v => ({ key: uid(), origin: v.label, label: v.label, imageUrl: v.imageUrl })) })),
    rows,
    assign: {},
    basePrice: variants.map(v => v.price_uzs).sort((a, b) => Number(a) - Number(b))[0] ?? "",
  };
}

type Line = { key: string; variant: CatalogVariant | null; selection: OptionSelection; head: string; rest: string };

export function ProductEditor({ product, variants, categories, modelsByCategory, onBack, onSaved, onDiscard }: { product: CatalogProduct | null; variants: CatalogVariant[]; categories: string[]; modelsByCategory: (category: string) => string[]; onBack: () => void; onSaved: (id: string) => Promise<void>; onDiscard: () => void }) {
  const [first] = useState(() => initialDraft(product, variants));
  const [draft, setDraft] = useState(first);
  const [newCategory, setNewCategory] = useState("");
  const [valueText, setValueText] = useState<Record<string, string>>({});
  const [openValue, setOpenValue] = useState("");
  const [closed, setClosed] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkPrice, setBulkPrice] = useState("");
  const [bulkQuantity, setBulkQuantity] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState("");
  const [leaving, setLeaving] = useState(false);
  const pending = useRef(false);
  const requestKey = useRef(uid());
  const freshKeys = useRef(new Map<string, string>());
  const dragged = useRef<number | null>(null);
  const locked = busy || uploading > 0;
  const set = (patch: Partial<Draft>) => setDraft(d => ({ ...d, ...patch }));
  const dirty = JSON.stringify(draft) !== JSON.stringify(first);

  // Leaving with unsaved changes asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const groups = draft.groups;
  const next: OptionGroup[] = useMemo(() => groups.map(g => ({ name: g.name.trim(), affectsPrice: g.affectsPrice, values: g.values.map(v => ({ label: v.label.trim(), imageUrl: v.imageUrl })) })), [groups]);
  const names = next.map(g => g.name.toLowerCase());
  const groupsValid = next.every((g, i) => g.name && names.indexOf(g.name.toLowerCase()) === i && g.values.length > 0 && g.values.every((v, j) => v.label && g.values.findIndex(x => x.label.toLowerCase() === v.label.toLowerCase()) === j));
  const plan: OptionPlan = useMemo(() => {
    const renames = groups
      .filter(g => g.origin !== null)
      .map(g => ({ group: g.origin!, ...(g.name.trim() !== g.origin ? { to: g.name.trim() } : {}), values: g.values.filter(v => v.origin !== null && v.label.trim() !== v.origin).map(v => ({ from: v.origin!, to: v.label.trim() })) }))
      .filter(r => r.to !== undefined || r.values.length);
    const named: Record<string, Record<string, string>> = {};
    for (const [variantId, byGroup] of Object.entries(draft.assign))
      for (const [groupKey, valueKey] of Object.entries(byGroup)) {
        const g = groups.find(x => x.key === groupKey);
        const v = g?.values.find(x => x.key === valueKey);
        if (g && v) (named[variantId] ??= {})[g.name.trim()] = v.label.trim();
      }
    return { renames, assign: named };
  }, [groups, draft.assign]);
  // The same rule the server applies, computed here so the table below always shows what will be saved.
  const planned = useMemo(() => (groupsValid ? planOptionChange(next, variants.map(v => ({ id: v.id, sku: v.sku, active: draft.rows[v.id]?.active ?? v.active, option_values: v.option_values })), plan) : null), [groupsValid, next, variants, plan, draft.rows]);
  const added = groups.filter(g => g.origin === null);

  // Every combination of the option values is a row: an existing variant, or a new one that is created when switched on.
  const table = useMemo(() => {
    if (!planned || !next.length) return { lines: [] as Line[], orphans: [] as CatalogVariant[], tooMany: false };
    let combos: OptionSelection[] = [{}];
    for (const g of next) {
      combos = combos.flatMap(s => g.values.map(v => ({ ...s, [g.name]: v.label })));
      if (combos.length > MAX_ROWS) return { lines: [], orphans: [], tooMany: true };
    }
    const holders = new Map<string, CatalogVariant>();
    const orphans: CatalogVariant[] = [];
    for (const p of planned.variants) {
      const v = variants.find(x => x.id === p.id)!;
      const k = p.valid ? selectionKey(next, p.selection) : null;
      // The first variant of a combination holds the row; another one with the same combination is listed apart.
      if (k && !holders.has(k)) holders.set(k, v);
      else orphans.push(v);
    }
    const lines = combos.map(selection => {
      const k = selectionKey(next, selection);
      const values = next.map(g => selection[g.name]);
      return { key: holders.get(k)?.id ?? "new:" + k, variant: holders.get(k) ?? null, selection, head: values[0], rest: values.slice(1).join(" · ") };
    });
    return { lines, orphans, tooMany: false };
  }, [planned, next, variants]);
  const plainLines: Line[] = !next.length ? (product ? variants.map(v => ({ key: v.id, variant: v, selection: {}, head: "", rest: combination(v) || v.sku })) : [{ key: "default", variant: null, selection: {}, head: "", rest: "Standart" }]) : [];
  const lines = next.length ? table.lines : plainLines;
  const single = !groups.length && lines.length === 1 ? lines[0] : null;
  // New combinations are created only when switched on. On a product without real variants yet, they start switched on.
  const freshDefaultOn = variants.length <= 1;
  const blank = (basePrice: string): RowDraft => ({ sku: "", price: basePrice, quantity: "0", active: freshDefaultOn, imageUrl: null });
  const rowOf = (line: Line): RowDraft => draft.rows[line.key] ?? blank(draft.basePrice);
  const setRow = (keys: string[], patch: Partial<RowDraft>) =>
    setDraft(d => {
      const rows = { ...d.rows };
      for (const key of keys) rows[key] = { ...(rows[key] ?? blank(d.basePrice)), ...patch };
      return { ...d, rows };
    });

  const sending = lines.filter(l => l.variant || rowOf(l).active);
  const rowsValid = sending.every(l => {
    const r = rowOf(l);
    return (priceOk(r.price) || (!!l.variant && !r.active)) && quantityOk(r.quantity);
  });
  const problems = planned?.problems ?? [];
  const valid = !!draft.name.trim() && !!draft.category.trim() && groupsValid && !problems.length && !table.tooMany && rowsValid && lines.length > 0;
  const invalidReason = !draft.name.trim() ? "Mahsulot nomini kiriting." : !draft.category.trim() ? "Turkumni tanlang." : !groupsValid ? "Xususiyat nomi va qiymatlarini to‘ldiring, takror bo‘lmasin." : table.tooMany ? `Kombinatsiyalar ${MAX_ROWS} tadan oshdi. Qiymatlarni kamaytiring.` : !rowsValid ? "Har bir yoqilgan variantga narx va qoldiqni kiriting." : problems.length ? "Variantlardagi muammoni hal qiling." : "";

  async function save() {
    if (!valid || locked || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const body = {
        action: "saveProduct",
        ...(product ? { id: product.id, revision: product.revision } : { key: requestKey.current }),
        name: draft.name.trim(),
        category: draft.category.trim(),
        model: draft.model.trim() || null,
        description: draft.description.trim(),
        media: draft.media,
        published: draft.published,
        optionGroups: next,
        optionPlan: plan,
        variants: [
          ...variants.map(v => {
            const r = draft.rows[v.id] ?? { sku: v.sku, price: v.price_uzs, quantity: String(v.quantity), active: v.active, imageUrl: v.image_url };
            return { id: v.id, revision: v.revision, sku: r.sku.trim() || v.sku, price: priceOk(r.price) ? r.price : v.price_uzs, active: r.active, imageUrl: r.imageUrl, quantity: quantityOk(r.quantity) ? Number(r.quantity) : v.quantity, expectedQuantity: v.quantity };
          }),
          ...lines
            .filter(l => !l.variant && rowOf(l).active)
            .map(l => {
              const r = rowOf(l);
              if (!freshKeys.current.has(l.key)) freshKeys.current.set(l.key, uid());
              return { key: freshKeys.current.get(l.key)!, ...(r.sku.trim() ? { sku: r.sku.trim() } : {}), price: r.price, active: true, imageUrl: r.imageUrl, quantity: Number(r.quantity), ...(next.length ? { optionValues: l.selection } : { color: "Standart" }) };
            }),
        ],
      };
      const r = await staffFetch<{ id: string }>("/api/admin/catalog", "POST", body);
      toast.success(product ? "Saqlandi." : "Mahsulot yaratildi.");
      await onSaved(r.id);
    } catch (e) {
      setError(errorText(e, "Saqlanmadi"));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function addImages(files: FileList | File[], done: (url: string) => void) {
    for (const file of Array.from(files)) {
      setUploading(n => n + 1);
      try {
        done(await uploadImage(file));
      } catch (e) {
        setError(errorText(e, "Rasm yuklanmadi"));
      } finally {
        setUploading(n => n - 1);
      }
    }
  }
  const addMedia = (url: string) => setDraft(d => (d.media.includes(url) || d.media.length >= 12 ? d : { ...d, media: [...d.media, url] }));
  const moveMedia = (from: number, to: number) => {
    if (to < 0 || to >= draft.media.length || from === to) return;
    const media = [...draft.media];
    media.splice(to, 0, media.splice(from, 1)[0]);
    set({ media });
  };
  const patchGroup = (key: string, patch: Partial<DraftGroup>) => set({ groups: groups.map(g => (g.key === key ? { ...g, ...patch } : g)) });
  const patchValue = (g: DraftGroup, key: string, patch: Partial<DraftValue>) => patchGroup(g.key, { values: g.values.map(x => (x.key === key ? { ...x, ...patch } : x)) });
  const addValues = (g: DraftGroup) => {
    const labels = (valueText[g.key] ?? "").split(",").map(s => s.trim()).filter(Boolean);
    const fresh = labels.filter((l, i) => labels.findIndex(x => x.toLowerCase() === l.toLowerCase()) === i && !g.values.some(v => v.label.trim().toLowerCase() === l.toLowerCase())).slice(0, 30 - g.values.length);
    if (fresh.length) patchGroup(g.key, { values: [...g.values, ...fresh.map(label => ({ key: uid(), origin: null, label: label.slice(0, 80), imageUrl: null }))] });
    setValueText(t => ({ ...t, [g.key]: "" }));
  };
  const pickCategory = () => {
    const c = newCategory.trim();
    if (!c) return;
    set({ category: categories.find(x => x.toLowerCase() === c.toLowerCase()) ?? c });
    setNewCategory("");
  };
  const allCategories = [...new Set([...categories, draft.category].filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const heads = next.length ? next[0].values.map(v => v.label) : [];
  const chosen = lines.filter(l => selected.includes(l.key));
  const totalStock = sending.reduce((n, l) => n + (Number(rowOf(l).quantity) || 0), 0);

  const row = (line: Line, label: string) => {
    const r = rowOf(line);
    const v = line.variant;
    const off = !r.active;
    return (
      <li key={line.key} className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2", off && "bg-muted/30")}>
        <Checkbox aria-label={`${label}: tanlash`} checked={selected.includes(line.key)} disabled={locked} onCheckedChange={checked => setSelected(list => (checked ? [...list, line.key] : list.filter(x => x !== line.key)))} />
        <label className={cn("flex size-9 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-md border bg-muted text-muted-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring/30", locked && "pointer-events-none opacity-50")} title="Variant rasmi">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {r.imageUrl ? <img src={r.imageUrl} alt="" className="size-full object-cover" /> : <ImagePlusIcon aria-hidden="true" className="size-4" />}
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label={`${label}: rasm`} disabled={locked} onChange={e => e.target.files && void addImages(e.target.files, url => setRow([line.key], { imageUrl: url }))} />
        </label>
        <div className="min-w-32 flex-1">
          <span className={cn("block text-sm font-medium", off && "text-muted-foreground")}>{label}</span>
          <span className="block text-sm text-muted-foreground">{v ? v.sku : off ? "Yaratilmaydi" : "Yangi variant"}</span>
          {v &&
            added
              .filter(g => g.values.length > 0)
              .map(g => (
                <NativeSelect key={g.key} aria-label={`${v.sku}: ${g.name.trim() || "yangi xususiyat"}`} className="mt-1 w-full max-w-48" disabled={locked} value={draft.assign[v.id]?.[g.key] ?? g.values[0].key} onChange={e => set({ assign: { ...draft.assign, [v.id]: { ...draft.assign[v.id], [g.key]: e.target.value } } })}>
                  {g.values.map(val => (
                    <NativeSelectOption key={val.key} value={val.key}>
                      {(g.name.trim() || "Yangi xususiyat") + ": " + (val.label.trim() || "nomsiz")}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              ))}
        </div>
        <div className="w-28">
          <MoneyInput aria-label={`${label}: narx`} aria-invalid={r.active && !priceOk(r.price) ? true : undefined} value={r.price} disabled={locked} onChange={price => setRow([line.key], { price })} />
        </div>
        <Input aria-label={`${label}: qoldiq`} inputMode="numeric" className="w-20 text-right tabular-nums" value={r.quantity} disabled={locked} aria-invalid={!quantityOk(r.quantity) || undefined} onChange={e => setRow([line.key], { quantity: digits(e.target.value) })} />
        <Switch aria-label={`${label}: ${v ? "faol" : "yaratish"}`} checked={r.active} disabled={locked} onCheckedChange={checked => setRow([line.key], { active: !!checked })} />
      </li>
    );
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={e => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="flex flex-col items-start gap-2">
        <Button type="button" variant="ghost" onClick={() => (dirty ? setLeaving(true) : onBack())}>
          <ArrowLeftIcon data-icon="inline-start" />
          Mahsulotlar
        </Button>
        <h1 className="text-xl font-semibold">{product ? product.name : "Yangi mahsulot"}</h1>
      </div>

      {/* Appears as soon as something changes, so unsaved work is obvious. */}
      {dirty && (
        <div role="region" aria-label="Saqlanmagan o‘zgarishlar" className="sticky top-2 z-20 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background p-2 pl-3 shadow-md">
          <span className="text-sm font-medium">{invalidReason || "Saqlanmagan o‘zgarishlar"}</span>
          <span className="flex gap-2">
            <Button type="button" variant="outline" disabled={locked} onClick={onDiscard}>
              Bekor qilish
            </Button>
            <Button type="submit" disabled={!valid || locked}>
              {busy && <Spinner data-icon="inline-start" />}
              {product ? "Saqlash" : "Mahsulotni yaratish"}
            </Button>
          </span>
        </div>
      )}
      <InlineError message={error} />
      {problems.map(p => (
        <InlineError key={p.kind + p.ids.join()} message={planProblemText(p)} />
      ))}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card title="Nom va tavsif">
            <TextField label="Nomi">{id => <Input id={id} name="name" required maxLength={120} value={draft.name} disabled={locked} onChange={e => set({ name: e.target.value })} />}</TextField>
            <TextField label="Tavsif">{id => <Textarea id={id} name="description" rows={4} maxLength={3000} value={draft.description} disabled={locked} onChange={e => set({ description: e.target.value })} />}</TextField>
          </Card>

          <Card title="Media">
            <ul
              className="grid grid-cols-3 gap-2 sm:grid-cols-5"
              onDragOver={e => e.preventDefault()}
              onDrop={e => {
                e.preventDefault();
                if (dragged.current === null && e.dataTransfer.files.length) void addImages(e.dataTransfer.files, addMedia);
              }}
            >
              {draft.media.map((src, i) => (
                <li
                  key={src}
                  draggable={!locked}
                  onDragStart={() => (dragged.current = i)}
                  onDragEnd={() => (dragged.current = null)}
                  onDragOver={e => e.preventDefault()}
                  onDrop={e => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (dragged.current !== null) moveMedia(dragged.current, i);
                    dragged.current = null;
                  }}
                  className="relative aspect-square overflow-hidden rounded-lg border bg-muted"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src} alt="" className="size-full object-cover" />
                  {i === 0 && <span className="absolute top-1 left-1 rounded-md bg-background/90 px-1.5 py-0.5 text-xs font-medium">Muqova</span>}
                  <span className="absolute inset-x-1 bottom-1 flex justify-between gap-1">
                    <span className="flex gap-1">
                      <Button type="button" variant="secondary" size="icon-xs" aria-label={`${i + 1}-rasmni oldinga surish`} disabled={locked || i === 0} onClick={() => moveMedia(i, i - 1)}>
                        <ChevronLeftIcon />
                      </Button>
                      <Button type="button" variant="secondary" size="icon-xs" aria-label={`${i + 1}-rasmni orqaga surish`} disabled={locked || i === draft.media.length - 1} onClick={() => moveMedia(i, i + 1)}>
                        <ChevronRightIcon />
                      </Button>
                    </span>
                    <Button type="button" variant="secondary" size="icon-xs" aria-label={`${i + 1}-rasmni olib tashlash`} disabled={locked} onClick={() => set({ media: draft.media.filter(x => x !== src) })}>
                      <XIcon />
                    </Button>
                  </span>
                </li>
              ))}
              {draft.media.length < 12 && (
                <li className={cn(!draft.media.length && "col-span-3 sm:col-span-5")}>
                  <label className={cn("flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed p-3 text-center text-sm text-muted-foreground hover:bg-muted/50 has-focus-visible:ring-2 has-focus-visible:ring-ring/30", draft.media.length ? "aspect-square" : "min-h-24", locked && "pointer-events-none opacity-50")}>
                    {uploading > 0 ? <Spinner /> : <ImagePlusIcon aria-hidden="true" className="size-5" />}
                    {draft.media.length ? "Rasm qo‘shish" : "Rasmlarni shu yerga tashlang yoki tanlang"}
                    <input
                      type="file"
                      multiple
                      accept="image/jpeg,image/png,image/webp"
                      className="sr-only"
                      aria-label="Rasm qo‘shish"
                      disabled={locked}
                      onChange={e => {
                        if (e.target.files) void addImages(e.target.files, addMedia);
                        e.target.value = "";
                      }}
                    />
                  </label>
                </li>
              )}
            </ul>
          </Card>

          {single ? (
            <>
              <Card title="Narx">
                <div className="max-w-48">
                  <MoneyInput aria-label="Narx" value={rowOf(single).price} disabled={locked} onChange={price => setRow([single.key], { price })} />
                </div>
              </Card>
              <Card title="Ombor">
                <div className="grid max-w-md grid-cols-2 gap-4">
                  <TextField label="SKU" description={single.variant ? undefined : "Bo‘sh qolsa, o‘zi yaratiladi."}>{id => <Input id={id} name="sku" maxLength={80} value={rowOf(single).sku} disabled={locked} onChange={e => setRow([single.key], { sku: e.target.value })} />}</TextField>
                  <TextField label="Qoldiq, dona">{id => <Input id={id} name="quantity" inputMode="numeric" className="tabular-nums" value={rowOf(single).quantity} disabled={locked} onChange={e => setRow([single.key], { quantity: digits(e.target.value) })} />}</TextField>
                </div>
              </Card>
            </>
          ) : (
            <>
              <Card title="Narx">
                <TextField label="Yangi variantlar narxi" className="max-w-48">{id => <MoneyInput id={id} value={draft.basePrice} disabled={locked} onChange={basePrice => set({ basePrice })} />}</TextField>
              </Card>
              <Card title="Ombor">
                <p className="text-sm">
                  Jami: <span className="font-medium tabular-nums">{totalStock} dona</span>
                </p>
              </Card>
            </>
          )}

          <Card title="Variantlar">
            {groups.map((g, gi) => (
              <fieldset key={g.key} className="flex flex-col gap-2 rounded-lg border p-3">
                <legend className="sr-only">{g.name || `${gi + 1}-xususiyat`}</legend>
                <div className="flex flex-wrap items-center gap-3">
                  <Input aria-label="Xususiyat nomi" maxLength={60} placeholder="Rang" className="min-w-32 flex-1" value={g.name} disabled={locked} onChange={e => patchGroup(g.key, { name: e.target.value })} />
                  <label className="flex items-center gap-2 text-sm">
                    <Switch checked={g.affectsPrice} disabled={locked} onCheckedChange={checked => patchGroup(g.key, { affectsPrice: !!checked })} />
                    Narxga ta’sir qiladi
                  </label>
                  <Button type="button" variant="ghost" size="icon" aria-label={`${g.name || "Xususiyat"}ni olib tashlash`} disabled={locked} onClick={() => set({ groups: groups.filter(x => x.key !== g.key) })}>
                    <Trash2Icon />
                  </Button>
                </div>
                <ul className="flex flex-wrap items-center gap-1.5" aria-label={`${g.name || "Xususiyat"} qiymatlari`}>
                  {g.values.map(v => (
                    <li key={v.key} className={cn("flex h-8 items-center rounded-lg border bg-muted/50 pl-2.5 text-sm", openValue === v.key && "border-primary")}>
                      <button type="button" disabled={locked} aria-pressed={openValue === v.key} title="Nomini yoki rasmini o‘zgartirish" onClick={() => setOpenValue(openValue === v.key ? "" : v.key)}>
                        {v.label.trim() || "nomsiz"}
                      </button>
                      <button type="button" className="flex size-8 items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-40" aria-label={`${v.label || "Qiymat"}ni olib tashlash`} disabled={locked || g.values.length <= 1} onClick={() => patchGroup(g.key, { values: g.values.filter(x => x.key !== v.key) })}>
                        <XIcon className="size-3.5" />
                      </button>
                    </li>
                  ))}
                  <li className="min-w-40 flex-1">
                    <Input
                      aria-label={`${g.name || "Xususiyat"}: yangi qiymat`}
                      placeholder="Qiymat yozing va Enter bosing"
                      maxLength={200}
                      value={valueText[g.key] ?? ""}
                      disabled={locked || g.values.length >= 30}
                      onChange={e => setValueText(t => ({ ...t, [g.key]: e.target.value }))}
                      onBlur={() => addValues(g)}
                      onKeyDown={e => {
                        if (e.key === "Enter" || e.key === ",") {
                          e.preventDefault();
                          addValues(g);
                        }
                      }}
                    />
                  </li>
                </ul>
                {g.values
                  .filter(v => v.key === openValue)
                  .map(v => (
                    <div key={v.key} className="flex flex-wrap items-end gap-3 rounded-lg bg-muted/50 p-3">
                      <TextField label="Qiymat nomi" className="min-w-40 flex-1">{id => <Input id={id} maxLength={80} value={v.label} disabled={locked} onChange={e => patchValue(g, v.key, { label: e.target.value })} />}</TextField>
                      <label className={cn("flex h-8 cursor-pointer items-center gap-2 rounded-lg border bg-background px-2.5 text-sm has-focus-visible:ring-2 has-focus-visible:ring-ring/30", locked && "pointer-events-none opacity-50")}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {v.imageUrl ? <img src={v.imageUrl} alt="" className="size-5 rounded object-cover" /> : <ImagePlusIcon aria-hidden="true" className="size-4" />}
                        {v.imageUrl ? "Rasmni almashtirish" : "Rasm"}
                        <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={locked} onChange={e => e.target.files && void addImages(e.target.files, url => patchValue(g, v.key, { imageUrl: url }))} />
                      </label>
                      {v.imageUrl && (
                        <Button type="button" variant="ghost" disabled={locked} onClick={() => patchValue(g, v.key, { imageUrl: null })}>
                          Rasmni olib tashlash
                        </Button>
                      )}
                    </div>
                  ))}
              </fieldset>
            ))}
            <Button type="button" variant="outline" className="self-start" disabled={locked || groups.length >= 8} onClick={() => set({ groups: [...groups, { key: uid(), origin: null, name: "", affectsPrice: false, values: [] }], ...(single && !draft.basePrice ? { basePrice: rowOf(single).price } : {}) })}>
              <PlusIcon data-icon="inline-start" />
              {groups.length ? "Yana xususiyat qo‘shish" : "Rang yoki xotira kabi xususiyat qo‘shish"}
            </Button>
            {added.length > 0 && variants.length > 0 && groupsValid && <Notice>Mavjud variantlar yangi xususiyatning birinchi qiymatini oladi. Boshqasi kerak bo‘lsa, variant qatorida tanlang.</Notice>}
            {table.tooMany && <Notice>Kombinatsiyalar {MAX_ROWS} tadan oshdi. Qiymatlarni kamaytiring.</Notice>}

            {lines.length > 0 && !single && (
              <>
                {chosen.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border p-2 pl-3">
                    <span className="text-sm font-medium">{chosen.length} ta tanlandi</span>
                    <div className="w-28">
                      <MoneyInput aria-label="Tanlanganlar uchun narx" value={bulkPrice} disabled={locked} onChange={setBulkPrice} />
                    </div>
                    <Button type="button" variant="outline" disabled={locked || !priceOk(bulkPrice)} onClick={() => { setRow(selected, { price: bulkPrice }); setBulkPrice(""); }}>
                      Narxni qo‘yish
                    </Button>
                    <Input aria-label="Tanlanganlar uchun qoldiq" inputMode="numeric" placeholder="0" className="w-20 text-right tabular-nums" value={bulkQuantity} disabled={locked} onChange={e => setBulkQuantity(digits(e.target.value))} />
                    <Button type="button" variant="outline" disabled={locked || !quantityOk(bulkQuantity)} onClick={() => { setRow(selected, { quantity: bulkQuantity }); setBulkQuantity(""); }}>
                      Qoldiqni qo‘yish
                    </Button>
                    <Button type="button" variant="outline" disabled={locked} onClick={() => setRow(selected, { active: true })}>
                      Yoqish
                    </Button>
                    <Button type="button" variant="outline" disabled={locked} onClick={() => setRow(selected, { active: false })}>
                      O‘chirish
                    </Button>
                    <Button type="button" variant="ghost" disabled={locked} onClick={() => setSelected([])}>
                      Tanlovni olib tashlash
                    </Button>
                  </div>
                )}
                {next.length > 1 ? (
                  <div className="flex flex-col gap-2">
                    {heads.map(head => {
                      const own = lines.filter(l => l.head === head);
                      const live = own.filter(l => rowOf(l).active);
                      const prices = live.map(l => Number(rowOf(l).price)).filter(Boolean).sort((a, b) => a - b);
                      const isOpen = !closed.includes(head);
                      return (
                        <div key={head} className="overflow-hidden rounded-lg border">
                          <div className="flex items-center gap-3 bg-muted/50 px-3 py-2">
                            <Checkbox aria-label={`${head}: hammasini tanlash`} checked={own.every(l => selected.includes(l.key))} disabled={locked} onCheckedChange={checked => setSelected(list => (checked ? [...new Set([...list, ...own.map(l => l.key)])] : list.filter(x => !own.some(l => l.key === x))))} />
                            <button type="button" aria-expanded={isOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left text-sm" onClick={() => setClosed(list => (isOpen ? [...list, head] : list.filter(x => x !== head)))}>
                              <span className="flex-1 font-medium">{head}</span>
                              <span className="text-muted-foreground tabular-nums">
                                {live.length}/{own.length} ta
                                {prices.length ? " · " : ""}
                                {prices.length > 0 && <Money value={String(prices[0])} />}
                                {prices.length > 1 && prices[0] !== prices[prices.length - 1] && (
                                  <>
                                    {" – "}
                                    <Money value={String(prices[prices.length - 1])} />
                                  </>
                                )}
                              </span>
                              <ChevronDownIcon aria-hidden="true" className={cn("size-4 shrink-0 text-muted-foreground transition-transform", isOpen && "rotate-180")} />
                            </button>
                          </div>
                          {isOpen && <ul className="divide-y border-t">{own.map(l => row(l, l.rest))}</ul>}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <ul className="divide-y overflow-hidden rounded-lg border">{lines.map(l => row(l, l.head || l.rest))}</ul>
                )}
              </>
            )}
            {table.orphans.length > 0 && (
              <div className="flex flex-col gap-2">
                <h3 className="text-sm font-medium">Xususiyatlarga mos kelmaydigan variantlar: {table.orphans.length} ta</h3>
                <ul className="divide-y overflow-hidden rounded-lg border">
                  {table.orphans.map(v => {
                    const p = planned?.variants.find(x => x.id === v.id);
                    return (
                      <li key={v.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
                        <div className="min-w-32 flex-1">
                          <span className="block text-sm font-medium">{combination(v) || v.sku}</span>
                          <span className="block text-sm text-muted-foreground">{v.sku}</span>
                        </div>
                        {groups
                          .filter(g => !g.values.some(val => val.label.trim() === p?.selection[g.name.trim()]))
                          .map(g => (
                            <NativeSelect key={g.key} aria-label={`${v.sku}: ${g.name.trim()}`} className="w-40" disabled={locked} value={draft.assign[v.id]?.[g.key] ?? ""} onChange={e => set({ assign: { ...draft.assign, [v.id]: { ...draft.assign[v.id], [g.key]: e.target.value } } })}>
                              <NativeSelectOption value="">{g.name.trim()}: tanlang</NativeSelectOption>
                              {g.values.map(val => (
                                <NativeSelectOption key={val.key} value={val.key}>
                                  {val.label.trim()}
                                </NativeSelectOption>
                              ))}
                            </NativeSelect>
                          ))}
                        <Switch aria-label={`${v.sku}: faol`} checked={draft.rows[v.id]?.active ?? v.active} disabled={locked} onCheckedChange={checked => setRow([v.id], { active: !!checked })} />
                      </li>
                    );
                  })}
                </ul>
                <p className="text-sm text-muted-foreground">Qiymat tanlang yoki variantni o‘chirib qo‘ying. O‘chirilgan variant o‘chib ketmaydi.</p>
              </div>
            )}
          </Card>
        </div>

        <aside className="flex flex-col gap-4 lg:sticky lg:top-16">
          <Card title="Holat">
            <NativeSelect aria-label="Holat" className="w-full" value={draft.published ? "published" : "draft"} disabled={locked} onChange={e => set({ published: e.target.value === "published" })}>
              <NativeSelectOption value="draft">Qoralama</NativeSelectOption>
              <NativeSelectOption value="published">E’lon qilingan</NativeSelectOption>
            </NativeSelect>
          </Card>
          <Card title="Turkum">
            <NativeSelect aria-label="Turkum" className="w-full" value={draft.category} disabled={locked} onChange={e => set({ category: e.target.value })}>
              <NativeSelectOption value="">Tanlang</NativeSelectOption>
              {allCategories.map(c => (
                <NativeSelectOption key={c} value={c}>
                  {c}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <div className="flex gap-2">
              <Input
                aria-label="Yangi turkum"
                placeholder="Yangi turkum"
                maxLength={80}
                value={newCategory}
                disabled={locked}
                onChange={e => setNewCategory(e.target.value)}
                onKeyDown={e => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    pickCategory();
                  }
                }}
              />
              <Button type="button" variant="outline" disabled={locked || !newCategory.trim()} onClick={pickCategory}>
                Qo‘shish
              </Button>
            </div>
          </Card>
          <Card title="Model">
            <Input aria-label="Model" name="model" maxLength={80} list="product-models" placeholder={draft.name.trim() ? modelFamily(draft.name) : ""} value={draft.model} disabled={locked} onChange={e => set({ model: e.target.value })} />
            <datalist id="product-models">
              {modelsByCategory(draft.category).map(m => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </Card>
        </aside>
      </div>

      <ConfirmDialog open={leaving} onOpenChange={setLeaving} title="O‘zgarishlar saqlanmagan" description="Chiqsangiz, kiritilgan o‘zgarishlar yo‘qoladi." confirmLabel="Saqlamasdan chiqish" destructive onConfirm={onBack} />
    </form>
  );
}
