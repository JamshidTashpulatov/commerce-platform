"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftIcon, ArrowRightIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, ImagePlusIcon, PlusIcon, Trash2Icon, XIcon } from "lucide-react";
import { toast } from "sonner";
import { FormRow, FormSection, FormSections } from "./form-layout";
import { ConfirmDialog, Disclosure, InlineError, Money, MoneyInput, Notice, TextField, errorText } from "./kit";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger, TabsTriggerCount } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { planOptionChange, planProblemText, selectionKey, type OptionPlan } from "@/lib/catalog-option-plan";
import type { OptionGroup, OptionSelection } from "@/lib/catalog-options";
import { staffFetch } from "@/lib/staff-client";
import { modelFamily } from "@/lib/storefront";
import { cn } from "@/lib/utils";
import { Choice, Segmented } from "./choice";
import { RichText } from "./rich-text";
import { SpecsEditor, specsIn, specsOut, specsProblem, type SpecSectionDraft } from "./specs-editor";
import type { Block, SpecSection } from "@/lib/product-content";

export type CatalogProduct = { id: string; name: string; category: string; model: string | null; description: string; position?: number | null; body?: Block[]; specs?: SpecSection[]; image_url: string | null; media?: string[]; published: boolean; revision: number; option_groups: OptionGroup[] };
export type CatalogVariant = { id: string; product_id: string; sku: string; color: string; storage_label: string | null; price_uzs: string; quantity: number; active: boolean; revision: number; option_values: OptionSelection; image_url: string | null };
export const combination = (v: { option_values: OptionSelection; color: string; storage_label: string | null }) => (Object.keys(v.option_values).length ? Object.values(v.option_values).join(" · ") : [v.storage_label, v.color].filter(Boolean).join(" · "));

// The editor keeps where each attribute and value came from, so a rename is a rename and not a removal plus an addition.
type DraftValue = { key: string; origin: string | null; label: string; imageUrl: string | null };
type DraftGroup = { key: string; origin: string | null; name: string; affectsPrice: boolean; values: DraftValue[] };
/** What can be edited on one variant row. Existing variants are keyed by id, new ones by their combination. */
type RowDraft = { sku: string; price: string; quantity: string; active: boolean; imageUrl: string | null };
const POSITION_ERROR = "O‘rin 1 dan 9999 gacha butun son bo‘lishi kerak.";
const positionOk = (v: string) => !v.trim() || (/^\d{1,4}$/.test(v.trim()) && Number(v) >= 1);

type Draft = { name: string; description: string; position: string; body: Block[]; specs: SpecSectionDraft[]; category: string; model: string; published: boolean; media: string[]; groups: DraftGroup[]; rows: Record<string, RowDraft>; assign: Record<string, Record<string, string>>; basePrice: string };
const uid = () => crypto.randomUUID();
const priceOk = (v: string) => /^[1-9][0-9]{0,8}$/.test(v);
const quantityOk = (v: string) => /^(0|[1-9][0-9]{0,4}|100000)$/.test(v);
const digits = (v: string) => v.replace(/[^0-9]/g, "").replace(/^0+(?=\d)/, "").slice(0, 6);
const MAX_ROWS = 400;
const MAX_MEDIA = 12;
const NEW_CATEGORY = "__new_category__";
type Tab = "basics" | "details" | "media" | "options" | "prices";
// The editor in four short tabs instead of one long page. A new product walks through them in order.
const TABS: { value: Tab; label: string }[] = [
  { value: "basics", label: "Asosiy" },
  { value: "details", label: "Tavsif" },
  { value: "media", label: "Rasmlar" },
  { value: "options", label: "Variantlar" },
  { value: "prices", label: "Narx va qoldiq" },
];

async function uploadImage(file: File): Promise<string> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("JPG, PNG yoki WebP formatini tanlang.");
  if (!file.size || file.size > 3 * 1024 * 1024) throw new Error("Fayl hajmi 3 MB dan oshmasligi kerak.");
  const r = await fetch("/api/admin/catalog/media", { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": file.type }, body: file });
  const d = await r.json();
  if (!r.ok || typeof d.url !== "string" || !d.url.startsWith("/api/catalog/media/")) throw new Error(d.error || "Rasm yuklanmadi");
  return d.url;
}


function initialDraft(product: CatalogProduct | null, variants: CatalogVariant[]): Draft {
  const rows: Record<string, RowDraft> = {};
  for (const v of variants) rows[v.id] = { sku: v.sku, price: v.price_uzs, quantity: String(v.quantity), active: v.active, imageUrl: v.image_url };
  // A new product starts with one default variant; options and more variants appear when the first option is added.
  if (!product) rows.default = { sku: "", price: "", quantity: "0", active: true, imageUrl: null };
  return {
    name: product?.name ?? "",
    description: product?.description ?? "",
    position: product?.position ? String(product.position) : "",
    body: product?.body ?? [],
    specs: specsIn(product?.specs ?? []),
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

export function ProductEditor({ product, variants, categories, modelsByCategory, enabled = true, initialTab, onTabChange, onBack, onSaved, onDiscard }: { initialTab?: string; onTabChange?: (tab: string) => void; product: CatalogProduct | null; variants: CatalogVariant[]; categories: string[]; modelsByCategory: (category: string) => string[]; enabled?: boolean; onBack: () => void; onSaved: (id: string) => Promise<void>; onDiscard: () => void }) {
  const [first] = useState(() => initialDraft(product, variants));
  const [draft, setDraft] = useState(first);
  const [newCategory, setNewCategory] = useState("");
  const [addingCategory, setAddingCategory] = useState(false);
  const [tab, setTabState] = useState<Tab>(() => (product && TABS.some(t => t.value === initialTab) ? (initialTab as Tab) : "basics"));
  // The parent remembers the tab, so saving (which remounts the editor) keeps you where you were.
  const setTab = (t: Tab) => {
    setTabState(t);
    onTabChange?.(t);
  };
  const [attempted, setAttempted] = useState(false);
  const [dropping, setDropping] = useState(false);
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
      // A switched-off variant with no attribute values at all is the old "Standart" left from before
      // the attributes: it is kept, but there is nothing to fix on it, so it is not listed.
      else if (!v.active && !(draft.rows[v.id]?.active ?? false) && Object.keys(v.option_values).length === 0) continue;
      else orphans.push(v);
    }
    const lines = combos.map(selection => {
      const k = selectionKey(next, selection);
      const values = next.map(g => selection[g.name]);
      return { key: holders.get(k)?.id ?? "new:" + k, variant: holders.get(k) ?? null, selection, head: values[0], rest: values.slice(1).join(" · ") };
    });
    return { lines, orphans, tooMany: false };
  }, [planned, next, variants, draft.rows]);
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
  const valid = !!draft.name.trim() && !!draft.category.trim() && positionOk(draft.position) && !specsProblem(draft.specs) && groupsValid && !problems.length && !table.tooMany && rowsValid && lines.length > 0;
  const invalidReason = !draft.name.trim() ? "Mahsulot nomini kiriting." : !draft.category.trim() ? "Turkumni tanlang." : !positionOk(draft.position) ? POSITION_ERROR : specsProblem(draft.specs) ? "Xarakteristikada har bir qatorga nom va qiymat kiriting." : !groupsValid ? "Xususiyat nomi va qiymatlarini to‘ldiring, takror bo‘lmasin." : table.tooMany ? `Kombinatsiyalar ${MAX_ROWS} tadan oshdi. Qiymatlarni kamaytiring.` : !rowsValid ? "Har bir yoqilgan variantga narx va qoldiqni kiriting." : problems.length ? "Variantlardagi muammoni hal qiling." : "";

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
        position: draft.position.trim() ? Number(draft.position) : null,
        body: draft.body,
        specs: specsOut(draft.specs),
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
  const addMedia = (url: string) => setDraft(d => (d.media.includes(url) || d.media.length >= MAX_MEDIA ? d : { ...d, media: [...d.media, url] }));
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
    setAddingCategory(false);
  };
  const allCategories = [...new Set([...categories, draft.category].filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const heads = next.length ? next[0].values.map(v => v.label) : [];
  const chosen = lines.filter(l => selected.includes(l.key));
  const totalStock = sending.reduce((n, l) => n + (Number(rowOf(l).quantity) || 0), 0);


  const tabErrors: Record<Tab, boolean> = {
    basics: !draft.name.trim() || !draft.category.trim() || !positionOk(draft.position),
    details: specsProblem(draft.specs),
    media: false,
    options: !groupsValid || table.tooMany || problems.length > 0,
    prices: !rowsValid || lines.length === 0,
  };
  const tabIndex = TABS.findIndex(t => t.value === tab);
  const isNew = !product;
  const lastTab = tabIndex === TABS.length - 1;
  // On a new product the footer walks through the tabs; a tab with a problem says so instead of moving on.
  const goNext = () => {
    if (tabErrors[tab]) {
      setAttempted(true);
      return;
    }
    setAttempted(false);
    setTab(TABS[tabIndex + 1].value);
  };
  const reasonFor = (t: Tab) =>
    t === "basics" ? (!draft.name.trim() ? "Mahsulot nomini kiriting." : !draft.category.trim() ? "Turkumni tanlang." : POSITION_ERROR) : t === "details" ? "Xarakteristikada har bir qatorga nom va qiymat kiriting." : t === "options" ? (table.tooMany ? `Kombinatsiyalar ${MAX_ROWS} tadan oshdi. Qiymatlarni kamaytiring.` : problems.length ? "Variantlardagi muammoni hal qiling." : "Xususiyat nomi va qiymatlarini to‘ldiring, takror bo‘lmasin.") : "Har bir yoqilgan variantga narx va qoldiqni kiriting.";
  // A tab is flagged once it matters: on a new product only tabs already passed (or just tried), on an edit once something changed.
  const flagged = (i: number) => tabErrors[TABS[i].value] && (isNew ? i < tabIndex || attempted : dirty);
  const footerMessage = isNew ? (attempted && tabErrors[tab] ? reasonFor(tab) : "") : dirty ? invalidReason || "Saqlanmagan o‘zgarishlar" : "";

  const row = (line: Line, label: string) => {
    const r = rowOf(line);
    const v = line.variant;
    const off = !r.active;
    return (
      <li key={line.key} className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5", off && "bg-fill-1")}>
        <Checkbox aria-label={`${label}: tanlash`} checked={selected.includes(line.key)} disabled={locked} onCheckedChange={checked => setSelected(list => (checked ? [...list, line.key] : list.filter(x => x !== line.key)))} />
        <label className={cn("flex size-9 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-md bg-fill-2 text-muted-foreground transition-colors hover:bg-fill-3 has-focus-visible:ring-2 has-focus-visible:ring-ring/30", locked && "pointer-events-none opacity-50")} title="Variant rasmi">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {r.imageUrl ? <img src={r.imageUrl} alt="" className="size-full object-cover" /> : <ImagePlusIcon aria-hidden="true" className="size-4" />}
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label={`${label}: rasm`} disabled={locked} onChange={e => e.target.files && void addImages(e.target.files, url => setRow([line.key], { imageUrl: url }))} />
        </label>
        <div className="min-w-28 flex-1">
          <span className={cn("block text-sm font-medium", off && "text-muted-foreground")}>{label}</span>
          <span className="block text-xs text-muted-foreground">{v ? v.sku : off ? "Yaratilmaydi" : "Yangi variant"}</span>
          {v &&
            added
              .filter(g => g.values.length > 0)
              .map(g => (
                <Choice key={g.key} size="sm" aria-label={`${v.sku}: ${g.name.trim() || "yangi xususiyat"}`} className="mt-1 max-w-48" disabled={locked} value={draft.assign[v.id]?.[g.key] ?? g.values[0].key} onValueChange={val => set({ assign: { ...draft.assign, [v.id]: { ...draft.assign[v.id], [g.key]: val } } })} options={g.values.map(val => ({ value: val.key, label: (g.name.trim() || "Yangi xususiyat") + ": " + (val.label.trim() || "nomsiz") }))} />
              ))}
        </div>
        <div className={cn("flex items-center gap-2 transition-opacity", off && !v && "opacity-60 focus-within:opacity-100 hover:opacity-100")}>
          <div className="w-28">
            <MoneyInput aria-label={`${label}: narx`} aria-invalid={r.active && (attempted || r.price !== "") && !priceOk(r.price) ? true : undefined} value={r.price} disabled={locked} onChange={price => setRow([line.key], { price })} />
          </div>
          <Input aria-label={`${label}: qoldiq`} inputMode="numeric" className="w-18 text-right tabular-nums" value={r.quantity} disabled={locked} aria-invalid={!quantityOk(r.quantity) || undefined} onChange={e => setRow([line.key], { quantity: digits(e.target.value) })} />
          <Switch aria-label={`${label}: ${v ? "faol" : "yaratish"}`} checked={r.active} disabled={locked} onCheckedChange={checked => setRow([line.key], { active: !!checked })} />
        </div>
      </li>
    );
  };

  const categoryField = (
    <TextField label="Turkum">
      {id =>
        addingCategory || !allCategories.length ? (
          <div className="flex gap-2">
            <Input
              id={id}
              aria-label="Yangi turkum"
              placeholder="Masalan, iPhone"
              maxLength={80}
              // oxlint-disable-next-line jsx-a11y/no-autofocus -- focus moves here only after the user opens this field on purpose
              autoFocus={addingCategory}
              value={newCategory}
              disabled={locked}
              onChange={e => setNewCategory(e.target.value)}
              onKeyDown={e => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  pickCategory();
                } else if (e.key === "Escape" && allCategories.length) setAddingCategory(false);
              }}
              onBlur={() => newCategory.trim() && pickCategory()}
            />
            {allCategories.length > 0 && (
              <Button type="button" variant="ghost" disabled={locked} onClick={() => { setNewCategory(""); setAddingCategory(false); }}>
                Bekor
              </Button>
            )}
          </div>
        ) : (
          <Choice
            id={id}
            value={draft.category}
            disabled={locked}
            placeholder="Turkumni tanlang"
            aria-invalid={attempted && !draft.category.trim() ? true : undefined}
            onValueChange={v => (v === NEW_CATEGORY ? setAddingCategory(true) : set({ category: v }))}
            options={[...allCategories.map(c => ({ value: c, label: c })), { value: NEW_CATEGORY, label: "+ Yangi turkum" }]}
          />
        )
      }
    </TextField>
  );

  const models = modelsByCategory(draft.category).filter(m => m !== draft.model);

  return (
    <form
      noValidate
      className="flex flex-col gap-5"
      onSubmit={e => {
        e.preventDefault();
        if (isNew && !lastTab) goNext();
        else if (!valid) {
          // Show what is missing and open the first tab that needs it.
          setAttempted(true);
          const first = TABS.find(t => tabErrors[t.value]);
          if (first) setTab(first.value);
        } else void save();
      }}
    >
      <div className="flex flex-col gap-1">
        <Button type="button" variant="ghost" size="sm" className="-ml-2 self-start text-muted-foreground" onClick={() => (dirty ? setLeaving(true) : onBack())}>
          <ArrowLeftIcon data-icon="inline-start" />
          Mahsulotlar
        </Button>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <h1 className="min-w-0 font-heading text-xl font-semibold tracking-tight text-balance">{product ? draft.name.trim() || product.name : "Yangi mahsulot"}</h1>
          <Segmented
            name="published"
            aria-label="Saytdagi holati"
            className="w-auto shrink-0 *:flex-none"
            disabled={locked || !enabled}
            value={draft.published ? "published" : "draft"}
            onValueChange={v => set({ published: v === "published" })}
            options={[
              { value: "draft", label: "Qoralama" },
              { value: "published", label: "Saytda" },
            ]}
          />
        </div>
      </div>

      {!enabled && <Notice tone="warning">Katalog tahriri server sozlamalarida o‘chirilgan. O‘zgarishlarni saqlab bo‘lmaydi.</Notice>}
      <InlineError message={error} />

      <Tabs value={tab} onValueChange={v => { setTab(v as Tab); setAttempted(false); }} className="gap-5">
        <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <TabsList variant="line" className="w-full justify-start border-b">
            {TABS.map((t, i) => (
              <TabsTrigger key={t.value} value={t.value} className="px-3">
                {isNew && <span className="text-muted-foreground tabular-nums">{i + 1}.</span>}
                {t.label}
                {t.value === "media" && draft.media.length > 0 && <TabsTriggerCount>{draft.media.length}</TabsTriggerCount>}
                {t.value === "options" && groups.length > 0 && <TabsTriggerCount>{groups.length}</TabsTriggerCount>}
                {flagged(i) && <span className="size-1.5 rounded-full bg-danger" aria-hidden="true" />}
                {flagged(i) && <span className="sr-only">(to‘ldirilmagan)</span>}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        <TabsContent value="basics">
          <FormSections>
            <FormSection title="Mahsulot" description="Saytda ko‘rinadigan nom, turkum va qisqa tavsif. To‘liq tavsif va xarakteristikalar “Tavsif”da.">
              <TextField label="Nomi" error={attempted && !draft.name.trim() ? "Nomini kiriting." : undefined}>
                {id => <Input id={id} name="name" required maxLength={120} placeholder="Masalan, iPhone 16 Pro" value={draft.name} disabled={locked} aria-invalid={attempted && !draft.name.trim() ? true : undefined} onChange={e => set({ name: e.target.value })} />}
              </TextField>
              <FormRow>{categoryField}</FormRow>
              <TextField label="Turkumdagi o‘rni" description="Ixtiyoriy. 1 — turkum sahifasida eng birinchi. Bo‘sh qolsa, raqamlilardan keyin, yangilari oldinda chiqadi." error={(attempted || dirty) && !positionOk(draft.position) ? POSITION_ERROR : undefined}>
                {id => <Input id={id} name="position" inputMode="numeric" className="max-w-32" placeholder="Avtomatik" value={draft.position} disabled={locked} aria-invalid={!positionOk(draft.position) ? true : undefined} onChange={e => set({ position: e.target.value.replace(/[^0-9]/g, "").slice(0, 4) })} />}
              </TextField>
              <TextField label="Qisqa tavsif" description="Ixtiyoriy. Bir-ikki jumla: qidiruv natijalari va havola oldindan ko‘rinishida chiqadi.">
                {id => <Textarea id={id} name="description" rows={3} maxLength={3000} value={draft.description} disabled={locked} onChange={e => set({ description: e.target.value })} />}
              </TextField>
              <Disclosure title="Qo‘shimcha" summary={draft.model.trim() ? "Model: " + draft.model.trim() : draft.name.trim() ? "Model: " + modelFamily(draft.name) + " (avtomatik)" : undefined}>
                <TextField label="Model" description="Saytda bir modelning mahsulotlari birga ko‘rsatiladi. Bo‘sh qolsa, nomdan olinadi.">
                  {id => <Input id={id} name="model" maxLength={80} placeholder={draft.name.trim() ? modelFamily(draft.name) : ""} value={draft.model} disabled={locked} onChange={e => set({ model: e.target.value })} />}
                </TextField>
                {models.length > 0 && (
                  <div className="flex flex-wrap gap-1.5" aria-label="Mavjud modellar">
                    {models.slice(0, 8).map(m => (
                      <Button key={m} type="button" variant="secondary" size="xs" disabled={locked} onClick={() => set({ model: m })}>
                        {m}
                      </Button>
                    ))}
                  </div>
                )}
              </Disclosure>
            </FormSection>
          </FormSections>
        </TabsContent>

        <TabsContent value="details">
          <FormSections>
            <FormSection title="Mahsulot haqida" description="Mahsulot sahifasidagi to‘liq tavsif. Sarlavha, ro‘yxat, qalin va kursiv matn, havola qo‘shish mumkin.">
              <RichText value={draft.body} disabled={locked} placeholder="Mahsulot haqida yozing…" onChange={body => set({ body })} />
            </FormSection>
            <FormSection title="Xarakteristikalar" description="Bo‘limlarga ajratilgan texnik ma’lumotlar: Ekran, Protsessor, Kamera va hokazo. Saytda jadval ko‘rinishida chiqadi.">
              <SpecsEditor value={draft.specs} disabled={locked} onChange={specs => set({ specs })} />
              {(attempted || dirty) && specsProblem(draft.specs) && <InlineError message="Har bir qatorga nom va qiymat kiriting yoki bo‘sh qatorni o‘chiring." />}
            </FormSection>
          </FormSections>
        </TabsContent>

        <TabsContent value="media">
          <FormSections>
            <FormSection title="Rasmlar" description={`Birinchi rasm muqova bo‘ladi. Tartibni sudrab yoki strelkalar bilan o‘zgartiring. JPG, PNG yoki WebP, 3 MB gacha, ${MAX_MEDIA} tagacha.`}>
              <ul
                aria-label="Mahsulot rasmlari"
                data-dragging={dropping || undefined}
                className="grid grid-cols-3 gap-2 rounded-xl transition-colors sm:grid-cols-4 data-dragging:bg-fill-1"
                onDragOver={e => {
                  e.preventDefault();
                  if (dragged.current === null && !locked) setDropping(true);
                }}
                onDragLeave={e => !e.currentTarget.contains(e.relatedTarget as Node) && setDropping(false)}
                onDrop={e => {
                  e.preventDefault();
                  setDropping(false);
                  if (dragged.current === null && e.dataTransfer.files.length && !locked) void addImages(e.dataTransfer.files, addMedia);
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
                    className="group/media relative aspect-square cursor-grab overflow-hidden rounded-xl bg-fill-2 active:cursor-grabbing"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={src} alt={`${i + 1}-rasm`} className="size-full object-cover" draggable={false} />
                    {i === 0 && <span className="absolute top-1.5 left-1.5 rounded-full bg-background/90 px-2 py-0.5 text-2xs font-medium shadow-xs">Muqova</span>}
                    {/* Controls show on hover and keyboard focus; on touch screens (no hover) they are always there. */}
                    <span className="absolute inset-x-1.5 bottom-1.5 flex justify-between gap-1 transition-opacity duration-150 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-focus-within/media:opacity-100 [@media(hover:hover)]:group-hover/media:opacity-100">
                      <span className="flex gap-1">
                        <Button type="button" variant="secondary" size="icon-xs" className="shadow-xs" aria-label={`${i + 1}-rasmni oldinga surish`} disabled={locked || i === 0} onClick={() => moveMedia(i, i - 1)}>
                          <ChevronLeftIcon />
                        </Button>
                        <Button type="button" variant="secondary" size="icon-xs" className="shadow-xs" aria-label={`${i + 1}-rasmni orqaga surish`} disabled={locked || i === draft.media.length - 1} onClick={() => moveMedia(i, i + 1)}>
                          <ChevronRightIcon />
                        </Button>
                      </span>
                      <Button type="button" variant="secondary" size="icon-xs" className="shadow-xs" aria-label={`${i + 1}-rasmni olib tashlash`} disabled={locked} onClick={() => set({ media: draft.media.filter(x => x !== src) })}>
                        <Trash2Icon />
                      </Button>
                    </span>
                  </li>
                ))}
                {draft.media.length < MAX_MEDIA && (
                  <li className={cn(!draft.media.length && "col-span-3 sm:col-span-4")}>
                    <label className={cn("flex size-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground transition-colors hover:bg-fill-1 hover:text-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring/30", draft.media.length ? "aspect-square" : "min-h-40", locked && "pointer-events-none opacity-50")}>
                      {uploading > 0 ? <Spinner className="size-5" /> : <ImagePlusIcon aria-hidden="true" className="size-6" />}
                      <span className="font-medium text-foreground">{uploading > 0 ? "Yuklanmoqda…" : draft.media.length ? "Qo‘shish" : "Rasmlarni shu yerga tashlang"}</span>
                      {!draft.media.length && uploading === 0 && <span>yoki kompyuterdan tanlang</span>}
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
              <p className="text-xs text-muted-foreground tabular-nums" aria-live="polite">
                {draft.media.length} / {MAX_MEDIA}
              </p>
            </FormSection>
          </FormSections>
        </TabsContent>

        <TabsContent value="options">
          <FormSections>
            <FormSection title="Xususiyatlar" description="Rang, xotira kabi tanlovlar. Har bir qiymat birikmasi alohida variant bo‘ladi. Variantlar kerak bo‘lmasa, bu bo‘limni o‘tkazib yuboring.">
              {groups.map((g, gi) => (
                <fieldset key={g.key} className="flex flex-col gap-3 rounded-xl border p-3">
                  <legend className="sr-only">{g.name || `${gi + 1}-xususiyat`}</legend>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <Input aria-label="Xususiyat nomi" maxLength={60} placeholder="Masalan, Rang" className="min-w-32 flex-1 font-medium" value={g.name} disabled={locked} onChange={e => patchGroup(g.key, { name: e.target.value })} />
                    <label className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Switch checked={g.affectsPrice} disabled={locked} onCheckedChange={checked => patchGroup(g.key, { affectsPrice: !!checked })} />
                      Narxga ta’sir qiladi
                    </label>
                    <Button type="button" variant="ghost" size="icon" aria-label={`${g.name || "Xususiyat"}ni olib tashlash`} disabled={locked} onClick={() => set({ groups: groups.filter(x => x.key !== g.key) })}>
                      <Trash2Icon />
                    </Button>
                  </div>
                  <ul className="flex flex-wrap items-center gap-1.5" aria-label={`${g.name || "Xususiyat"} qiymatlari`}>
                    {g.values.map(v => (
                      <li key={v.key} className={cn("flex h-7 items-center gap-1 rounded-full bg-fill-2 pl-1 text-sm transition-colors", !v.imageUrl && "pl-3", openValue === v.key && "bg-primary/10 text-primary")}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {v.imageUrl && <img src={v.imageUrl} alt="" className="size-5 rounded-full object-cover" />}
                        <button type="button" className="outline-none focus-visible:underline" disabled={locked} aria-pressed={openValue === v.key} title="Nomini yoki rasmini o‘zgartirish" onClick={() => setOpenValue(openValue === v.key ? "" : v.key)}>
                          {v.label.trim() || "nomsiz"}
                        </button>
                        <Button type="button" variant="ghost" size="icon-xs" className="rounded-full text-muted-foreground hover:text-foreground" aria-label={`${v.label || "Qiymat"}ni olib tashlash`} disabled={locked || g.values.length <= 1} onClick={() => patchGroup(g.key, { values: g.values.filter(x => x.key !== v.key) })}>
                          <XIcon />
                        </Button>
                      </li>
                    ))}
                    <li className="min-w-44 flex-1">
                      <Input
                        aria-label={`${g.name || "Xususiyat"}: yangi qiymat`}
                        placeholder={g.values.length ? "Yana qiymat, Enter" : "Qiymatlar: vergul bilan yoki Enter"}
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
                      <div key={v.key} className="flex flex-wrap items-end gap-3 rounded-lg bg-fill-1 p-3">
                        <TextField label="Qiymat nomi" className="min-w-40 flex-1">{id => <Input id={id} maxLength={80} value={v.label} disabled={locked} onChange={e => patchValue(g, v.key, { label: e.target.value })} />}</TextField>
                        <label className={cn("flex h-8 cursor-pointer items-center gap-2 rounded-lg bg-background px-2.5 text-sm outline-1 -outline-offset-1 outline-border outline-solid has-focus-visible:ring-2 has-focus-visible:ring-ring/30", locked && "pointer-events-none opacity-50")}>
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
                {groups.length ? "Yana xususiyat" : "Xususiyat qo‘shish"}
              </Button>
              {added.length > 0 && variants.length > 0 && groupsValid && <Notice>Mavjud variantlar yangi xususiyatning birinchi qiymatini oladi. Boshqasi kerak bo‘lsa, “Narx va qoldiq”da variant qatorida tanlang.</Notice>}
              {table.tooMany && <Notice tone="warning">Kombinatsiyalar {MAX_ROWS} tadan oshdi. Qiymatlarni kamaytiring.</Notice>}
              {problems.map(p => (
                <InlineError key={p.kind + p.ids.join()} message={planProblemText(p)} />
              ))}
              {groupsValid && lines.length > 0 && !single && (
                <p className="text-sm text-muted-foreground">
                  {lines.length} ta birikma, {sending.length} tasi saqlanadi.{" "}
                  <button type="button" className="font-medium text-primary underline-offset-4 hover:underline" onClick={() => setTab("prices")}>
                    Narx va qoldiqni kiritish
                  </button>
                </p>
              )}
            </FormSection>

            {table.orphans.length > 0 && (
              <FormSection title="Mos kelmaydigan variantlar" description="Qiymat tanlang yoki variantni o‘chirib qo‘ying. O‘chirilgan variant o‘chib ketmaydi.">
                <ul className="divide-y overflow-hidden rounded-xl border">
                  {table.orphans.map(v => {
                    const p = planned?.variants.find(x => x.id === v.id);
                    return (
                      <li key={v.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                        <div className="min-w-32 flex-1">
                          <span className="block text-sm font-medium">{combination(v) || v.sku}</span>
                          <span className="block text-xs text-muted-foreground">{v.sku}</span>
                        </div>
                        {groups
                          .filter(g => !g.values.some(val => val.label.trim() === p?.selection[g.name.trim()]))
                          .map(g => (
                            <Choice key={g.key} aria-label={`${v.sku}: ${g.name.trim()}`} className="w-40" disabled={locked} value={draft.assign[v.id]?.[g.key] ?? ""} placeholder={`${g.name.trim()}: tanlang`} onValueChange={val => set({ assign: { ...draft.assign, [v.id]: { ...draft.assign[v.id], [g.key]: val } } })} options={g.values.map(val => ({ value: val.key, label: val.label.trim() }))} />
                          ))}
                        <Switch aria-label={`${v.sku}: faol`} checked={draft.rows[v.id]?.active ?? v.active} disabled={locked} onCheckedChange={checked => setRow([v.id], { active: !!checked })} />
                      </li>
                    );
                  })}
                </ul>
              </FormSection>
            )}
          </FormSections>
        </TabsContent>

        <TabsContent value="prices">
          {single ? (
            <FormSections>
              <FormSection title="Narx va qoldiq" description="Bitta variantli mahsulot. Rang yoki xotira bo‘yicha farq bo‘lsa, “Variantlar”da xususiyat qo‘shing.">
                <FormRow cols={3}>
                  <TextField label="Narx" error={attempted && !priceOk(rowOf(single).price) ? "Narxni kiriting." : undefined}>
                    {id => <MoneyInput id={id} name="price" value={rowOf(single).price} disabled={locked} aria-invalid={attempted && !priceOk(rowOf(single).price) ? true : undefined} onChange={price => setRow([single.key], { price })} />}
                  </TextField>
                  <TextField label="Qoldiq, dona">{id => <Input id={id} name="quantity" inputMode="numeric" className="tabular-nums" value={rowOf(single).quantity} disabled={locked} aria-invalid={!quantityOk(rowOf(single).quantity) || undefined} onChange={e => setRow([single.key], { quantity: digits(e.target.value) })} />}</TextField>
                  <TextField label="SKU" description={single.variant ? undefined : "Bo‘sh qolsa, o‘zi yaratiladi."}>
                    {id => <Input id={id} name="sku" maxLength={80} value={rowOf(single).sku} disabled={locked} onChange={e => setRow([single.key], { sku: e.target.value })} />}
                  </TextField>
                </FormRow>
              </FormSection>
            </FormSections>
          ) : lines.length > 0 ? (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <TextField label="Yangi variantlar narxi" className="w-56">
                  {id => <MoneyInput id={id} value={draft.basePrice} disabled={locked} onChange={basePrice => set({ basePrice })} />}
                </TextField>
                <p className="text-sm text-muted-foreground">
                  {sending.length} variant · jami <span className="font-medium text-foreground tabular-nums">{totalStock} dona</span>
                </p>
              </div>
              {chosen.length > 0 && (
                <div role="region" aria-label="Tanlanganlar" className="flex flex-wrap items-center gap-2 rounded-xl bg-fill-1 p-2 pl-3">
                  <span className="text-sm font-medium tabular-nums">{chosen.length} ta tanlandi</span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-28">
                      <MoneyInput aria-label="Tanlanganlar uchun narx" value={bulkPrice} disabled={locked} onChange={setBulkPrice} />
                    </span>
                    <Button type="button" variant="outline" size="sm" disabled={locked || !priceOk(bulkPrice)} onClick={() => { setRow(selected, { price: bulkPrice }); setBulkPrice(""); }}>
                      Narx
                    </Button>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Input aria-label="Tanlanganlar uchun qoldiq" inputMode="numeric" placeholder="0" className="w-18 text-right tabular-nums" value={bulkQuantity} disabled={locked} onChange={e => setBulkQuantity(digits(e.target.value))} />
                    <Button type="button" variant="outline" size="sm" disabled={locked || !quantityOk(bulkQuantity)} onClick={() => { setRow(selected, { quantity: bulkQuantity }); setBulkQuantity(""); }}>
                      Qoldiq
                    </Button>
                  </span>
                  <Button type="button" variant="outline" size="sm" disabled={locked} onClick={() => setRow(selected, { active: true })}>
                    Yoqish
                  </Button>
                  <Button type="button" variant="outline" size="sm" disabled={locked} onClick={() => setRow(selected, { active: false })}>
                    O‘chirish
                  </Button>
                  <Button type="button" variant="ghost" size="sm" className="ml-auto" disabled={locked} onClick={() => setSelected([])}>
                    Tanlovni bekor qilish
                  </Button>
                </div>
              )}
              <div aria-hidden="true" className="-mb-2 hidden items-center gap-2 px-3 text-xs text-muted-foreground sm:flex">
                <span className="flex-1">Variant</span>
                <span className="w-28 pl-1">Narx</span>
                <span className="w-18 text-right">Qoldiq</span>
                <span className="w-8 text-right">Faol</span>
              </div>
              {next.length > 1 ? (
                <div className="flex flex-col gap-2">
                  {heads.map(head => {
                    const own = lines.filter(l => l.head === head);
                    const live = own.filter(l => rowOf(l).active);
                    const prices = live.map(l => Number(rowOf(l).price)).filter(Boolean).sort((a, b) => a - b);
                    const isOpen = !closed.includes(head);
                    return (
                      <div key={head} className="overflow-hidden rounded-xl border">
                        <div className="flex items-center gap-3 bg-fill-1 px-3 py-2">
                          <Checkbox aria-label={`${head}: hammasini tanlash`} checked={own.every(l => selected.includes(l.key))} disabled={locked} onCheckedChange={checked => setSelected(list => (checked ? [...new Set([...list, ...own.map(l => l.key)])] : list.filter(x => !own.some(l => l.key === x))))} />
                          <button type="button" aria-expanded={isOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left text-sm outline-none focus-visible:underline" onClick={() => setClosed(list => (isOpen ? [...list, head] : list.filter(x => x !== head)))}>
                            <span className="flex-1 font-medium">{head}</span>
                            <span className="text-muted-foreground tabular-nums">
                              {live.length}/{own.length}
                              {prices.length ? " · " : ""}
                              {prices.length > 0 && <Money value={String(prices[0])} />}
                              {prices.length > 1 && prices[0] !== prices[prices.length - 1] && (
                                <>
                                  {" – "}
                                  <Money value={String(prices[prices.length - 1])} />
                                </>
                              )}
                            </span>
                            <ChevronDownIcon aria-hidden="true" className={cn("size-4 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none", isOpen && "rotate-180")} />
                          </button>
                        </div>
                        {isOpen && <ul className="divide-y border-t">{own.map(l => row(l, l.rest))}</ul>}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <ul className="divide-y overflow-hidden rounded-xl border">{lines.map(l => row(l, l.head || l.rest))}</ul>
              )}
              <p className="text-xs text-pretty text-muted-foreground">Narxi o‘zgartirilmagan yangi variantlar “Yangi variantlar narxi”ni oladi. Kalit o‘chiq variant saytda ko‘rinmaydi; yangi birikma faqat yoqilganda yaratiladi.</p>
            </div>
          ) : (
            <Notice tone="warning">Avval “Variantlar”da xususiyat qiymatlarini to‘ldiring.</Notice>
          )}
        </TabsContent>
      </Tabs>

      {/* One footer for the whole editor, always in reach. */}
      <div className="sticky bottom-0 z-10 -mx-4 mt-2 flex flex-wrap items-center justify-end gap-2 border-t bg-background/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm supports-[backdrop-filter]:bg-background/80 sm:-mx-6 sm:px-6">
        <span role="status" className={cn("mr-auto min-w-0 text-sm", (isNew ? attempted && tabErrors[tab] : dirty && invalidReason) ? "text-danger-foreground" : "text-muted-foreground")}>
          {footerMessage}
        </span>
        {isNew ? (
          <>
            {tabIndex > 0 && (
              <Button type="button" variant="outline" disabled={locked} onClick={() => { setAttempted(false); setTab(TABS[tabIndex - 1].value); }}>
                Ortga
              </Button>
            )}
            {lastTab ? (
              <Button type="submit" disabled={locked || !enabled}>
                {busy && <Spinner data-icon="inline-start" />}
                Mahsulotni yaratish
              </Button>
            ) : (
              <Button type="submit" disabled={locked}>
                Keyingi
                <ArrowRightIcon data-icon="inline-end" />
              </Button>
            )}
          </>
        ) : (
          <>
            {dirty && (
              <Button type="button" variant="ghost" disabled={locked} onClick={onDiscard}>
                Bekor qilish
              </Button>
            )}
            <Button type="submit" disabled={!dirty || !valid || locked || !enabled}>
              {busy && <Spinner data-icon="inline-start" />}
              Saqlash
            </Button>
          </>
        )}
      </div>

      <ConfirmDialog open={leaving} onOpenChange={setLeaving} title="O‘zgarishlar saqlanmagan" description="Chiqsangiz, kiritilgan o‘zgarishlar yo‘qoladi." confirmLabel="Saqlamasdan chiqish" destructive onConfirm={onBack} />
    </form>
  );
}
