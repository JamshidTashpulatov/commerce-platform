"use client";

import { useMemo, useRef, useState } from "react";
import { ArrowLeftIcon, ChevronDownIcon, ImageIcon, PlusIcon, Trash2Icon, XIcon } from "lucide-react";
import { toast } from "sonner";
import { CatalogImageUpload } from "./catalog-image-upload";
import { EmptyState, InlineError, Money, MoneyInput, Notice, TableFrame, TextField, errorText } from "./kit";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { missingCombinations, planOptionChange, planProblemText, type OptionPlan } from "@/lib/catalog-option-plan";
import { canonicalGroups, validSelection, type OptionGroup, type OptionSelection } from "@/lib/catalog-options";
import { staffFetch } from "@/lib/staff-client";
import { modelFamily, productModel } from "@/lib/storefront";
import { cn } from "@/lib/utils";

export type CatalogProduct = { id: string; name: string; category: string; model: string | null; description: string; image_url: string | null; published: boolean; revision: number; option_groups: OptionGroup[] };
export type CatalogVariant = { id: string; product_id: string; sku: string; color: string; storage_label: string | null; price_uzs: string; quantity: number; active: boolean; revision: number; option_values: OptionSelection; image_url: string | null };

// The editor keeps where each attribute and value came from, so a rename is a rename and not a removal plus an addition.
type DraftValue = { key: string; origin: string | null; label: string; imageUrl: string | null };
type DraftGroup = { key: string; origin: string | null; name: string; affectsPrice: boolean; values: DraftValue[] };
const uid = () => crypto.randomUUID();
// Saving remounts the editor with the stored product; the open tab should survive that.
const tabMemory = new Map<string, string>();
const toDraft = (groups: OptionGroup[]): DraftGroup[] => groups.map(g => ({ key: uid(), origin: g.name, name: g.name, affectsPrice: g.affectsPrice, values: g.values.map(v => ({ key: uid(), origin: v.label, label: v.label, imageUrl: v.imageUrl })) }));
const toGroups = (draft: DraftGroup[]): OptionGroup[] => draft.map(g => ({ name: g.name.trim(), affectsPrice: g.affectsPrice, values: g.values.map(v => ({ label: v.label.trim(), imageUrl: v.imageUrl })) }));
const priceOk = (v: string) => /^[1-9][0-9]{0,8}$/.test(v);
export const combination = (v: { option_values: OptionSelection; color: string; storage_label: string | null }) => (Object.keys(v.option_values).length ? Object.values(v.option_values).join(" · ") : [v.storage_label, v.color].filter(Boolean).join(" · "));

function Panel({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={cn("flex flex-col gap-3 rounded-lg border p-3", className)}>
      <h2 className="text-sm font-medium">{title}</h2>
      {children}
    </section>
  );
}

export function ProductEditor({ product, variants, categories, modelsByCategory, onBack, onSaved, onReload }: { product: CatalogProduct | null; variants: CatalogVariant[]; categories: string[]; modelsByCategory: (category: string) => string[]; onBack: () => void; onSaved: (id: string) => Promise<void>; onReload: () => Promise<void> }) {
  const [name, setName] = useState(product?.name ?? "");
  const [description, setDescription] = useState(product?.description ?? "");
  const [category, setCategory] = useState(product?.category ?? "");
  const [newCategory, setNewCategory] = useState("");
  const [model, setModel] = useState(product?.model ?? "");
  const [imageUrl, setImageUrl] = useState(product?.image_url ?? "");
  const [published, setPublished] = useState(product?.published ?? false);
  const [groups, setGroups] = useState<DraftGroup[]>(() => toDraft(product?.option_groups ?? []));
  const [openValue, setOpenValue] = useState("");
  const [assign, setAssign] = useState<Record<string, Record<string, string>>>({});
  const [off, setOff] = useState<string[]>([]);
  const [basePrice, setBasePrice] = useState(() => variants.map(v => v.price_uzs).sort((a, b) => Number(a) - Number(b))[0] ?? "");
  const [tab, setTabState] = useState(() => tabMemory.get(product?.id ?? "new") ?? "basic");
  const setTab = (value: string) => {
    tabMemory.set(product?.id ?? "new", value);
    setTabState(value);
  };
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const pending = useRef(false);
  const createKey = useRef(uid());
  const locked = busy || uploading;
  const touch = () => setDirty(true);

  const next = useMemo(() => toGroups(groups), [groups]);
  const names = next.map(g => g.name.toLowerCase());
  const groupsValid = next.every((g, i) => g.name && names.indexOf(g.name.toLowerCase()) === i && g.values.length > 0 && g.values.every((v, j) => v.label && g.values.findIndex(x => x.label.toLowerCase() === v.label.toLowerCase()) === j));
  // The same plan the server will apply, computed here to show what happens to existing variants before saving.
  const plan: OptionPlan = useMemo(() => {
    const renames = groups
      .filter(g => g.origin !== null)
      .map(g => ({ group: g.origin!, ...(g.name.trim() !== g.origin ? { to: g.name.trim() } : {}), values: g.values.filter(v => v.origin !== null && v.label.trim() !== v.origin).map(v => ({ from: v.origin!, to: v.label.trim() })) }))
      .filter(r => r.to !== undefined || r.values.length);
    const named: Record<string, Record<string, string>> = {};
    for (const [variantId, byGroup] of Object.entries(assign)) {
      for (const [groupKey, valueKey] of Object.entries(byGroup)) {
        const g = groups.find(x => x.key === groupKey);
        const v = g?.values.find(x => x.key === valueKey);
        if (g && v) (named[variantId] ??= {})[g.name.trim()] = v.label.trim();
      }
    }
    return { renames, assign: named, deactivate: off };
  }, [groups, assign, off]);
  const preview = useMemo(() => (groupsValid ? planOptionChange(next, variants, plan) : null), [groupsValid, next, variants, plan]);
  const stored = product?.option_groups ?? [];
  // Compared in one canonical key order: the database returns the stored attributes with their keys reordered.
  const attributesChanged = canonicalGroups(stored) !== canonicalGroups(next);
  // Variants the administrator has to look at: a new attribute to fill in, a removed value, a clash, or switched off here.
  const added = groups.filter(g => g.origin === null);
  const problemIds = new Set(preview?.problems.flatMap(p => p.ids) ?? []);
  const affected = attributesChanged && preview ? preview.variants.filter(p => variants.find(v => v.id === p.id)?.active && (added.length > 0 || problemIds.has(p.id) || p.deactivated)) : [];
  let missing = 0;
  if (preview && !preview.problems.length)
    try {
      missing = missingCombinations(next, preview.variants.filter(v => v.valid).map(v => v.selection)).length;
    } catch {
      missing = -1;
    }

  const valid = !!name.trim() && !!category.trim() && groupsValid && !preview?.problems.length;

  async function save(extra: Record<string, unknown> = {}) {
    if (!valid || locked || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const body = { name: name.trim(), category: category.trim(), model: model.trim() || null, description: description.trim(), imageUrl: imageUrl.trim() || null, published: product ? published : false, optionGroups: next };
      const r = product
        ? await staffFetch<{ id: string }>("/api/admin/catalog", "POST", { ...body, action: "updateProduct", id: product.id, revision: product.revision, optionPlan: plan, ...extra })
        : await staffFetch<{ id: string }>("/api/admin/catalog", "POST", { ...body, action: "createProduct", key: createKey.current });
      toast.success(product ? "Saqlandi." : "Mahsulot yaratildi. Endi variant qo‘shing.");
      await onSaved(r.id);
    } catch (e) {
      setError(errorText(e, "Saqlanmadi"));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const patchGroup = (key: string, patch: Partial<DraftGroup>) => {
    touch();
    setGroups(list => list.map(g => (g.key === key ? { ...g, ...patch } : g)));
  };
  const patchValue = (groupKey: string, valueKey: string, patch: Partial<DraftValue>) => patchGroup(groupKey, { values: groups.find(g => g.key === groupKey)!.values.map(v => (v.key === valueKey ? { ...v, ...patch } : v)) });
  const pickCategory = () => {
    const c = newCategory.trim();
    if (!c) return;
    setCategory(categories.find(x => x.toLowerCase() === c.toLowerCase()) ?? c);
    setNewCategory("");
    touch();
  };
  const allCategories = [...new Set([...categories, category].filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const gallery = [...new Set([...groups.flatMap(g => g.values.map(v => v.imageUrl)), ...variants.map(v => v.image_url)].filter((v): v is string => !!v))];
  const usedBy = (g: DraftGroup, v: DraftValue) => (g.origin && v.origin ? variants.filter(x => x.active && x.option_values[g.origin!] === v.origin).length : 0);

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={e => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="flex flex-col items-start gap-2">
        <Button type="button" variant="ghost" onClick={onBack}>
          <ArrowLeftIcon data-icon="inline-start" />
          Mahsulotlar
        </Button>
        <h1 className="text-xl font-semibold">{product ? "Mahsulotni tahrirlash" : "Yangi mahsulot"}</h1>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <TextField label="Mahsulot nomi">{id => <Input id={id} name="name" required maxLength={120} className="h-10 text-base" value={name} disabled={locked} onChange={e => { setName(e.target.value); touch(); }} />}</TextField>
          <TextField label="Tavsif">{id => <Textarea id={id} name="description" rows={5} maxLength={3000} value={description} disabled={locked} onChange={e => { setDescription(e.target.value); touch(); }} />}</TextField>

          <section aria-label="Mahsulot ma’lumotlari" className="rounded-lg border">
            <h2 className="border-b px-3 py-2.5 text-sm font-medium">Mahsulot ma’lumotlari</h2>
            <Tabs value={tab} onValueChange={v => setTab(String(v))} className="p-3">
              <TabsList className="max-w-full overflow-x-auto">
                <TabsTrigger value="basic">Asosiy</TabsTrigger>
                <TabsTrigger value="stock">Ombor</TabsTrigger>
                <TabsTrigger value="attributes">Xususiyatlar{groups.length ? ` (${groups.length})` : ""}</TabsTrigger>
                <TabsTrigger value="variants">Variantlar{variants.length ? ` (${variants.length})` : ""}</TabsTrigger>
              </TabsList>

              <TabsContent value="basic" className="flex flex-col gap-4 pt-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField label="Asosiy narx" description="Yangi variantlar shu narx bilan yaratiladi.">{id => <MoneyInput id={id} name="basePrice" value={basePrice} disabled={locked} onChange={setBasePrice} />}</TextField>
                  <TextField label="Model" description={name.trim() && !model.trim() ? `Bo‘sh qolsa: ${modelFamily(name)}` : undefined}>
                    {id => (
                      <>
                        <Input id={id} name="model" maxLength={80} list={id + "-models"} value={model} disabled={locked} onChange={e => { setModel(e.target.value); touch(); }} />
                        <datalist id={id + "-models"}>
                          {modelsByCategory(category).map(m => (
                            <option key={m} value={m} />
                          ))}
                        </datalist>
                      </>
                    )}
                  </TextField>
                </div>
              </TabsContent>

              <TabsContent value="stock" className="pt-4">
                {product && variants.length ? <StockTable variants={variants} onChanged={onReload} /> : <EmptyState title={product ? "Variant yo‘q" : "Avval mahsulotni saqlang"} />}
              </TabsContent>

              <TabsContent value="attributes" className="flex flex-col gap-4 pt-4">
                {groups.map((g, gi) => (
                  <fieldset key={g.key} className="flex flex-col gap-3 rounded-lg border p-3">
                    <legend className="sr-only">{g.name || `${gi + 1}-xususiyat`}</legend>
                    <div className="flex flex-wrap items-end gap-3">
                      <TextField label="Nomi" className="min-w-40 flex-1">{id => <Input id={id} name={`attribute-${gi}`} maxLength={60} placeholder="Rang" value={g.name} disabled={locked} onChange={e => patchGroup(g.key, { name: e.target.value })} />}</TextField>
                      <label className="flex h-8 items-center gap-2 text-sm">
                        <Switch checked={g.affectsPrice} disabled={locked} onCheckedChange={checked => patchGroup(g.key, { affectsPrice: !!checked })} />
                        Narxga ta’sir qiladi
                      </label>
                      <Button type="button" variant="ghost" size="icon" aria-label={`${g.name || "Xususiyat"}ni olib tashlash`} disabled={locked} onClick={() => { touch(); setGroups(list => list.filter(x => x.key !== g.key)); }}>
                        <Trash2Icon />
                      </Button>
                    </div>
                    <ul className="flex flex-wrap gap-1.5" aria-label="Qiymatlar">
                      {g.values.map(v => (
                        <li key={v.key}>
                          <button type="button" aria-pressed={openValue === v.key} disabled={locked} onClick={() => setOpenValue(openValue === v.key ? "" : v.key)} className={cn("flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-sm", openValue === v.key ? "border-primary bg-primary/5" : "bg-muted/50", !v.label.trim() && "border-destructive")}>
                            {v.imageUrl && <ImageIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />}
                            {v.label.trim() || "nomsiz"}
                          </button>
                        </li>
                      ))}
                      <li>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={locked || g.values.length >= 30}
                          onClick={() => {
                            const key = uid();
                            patchGroup(g.key, { values: [...g.values, { key, origin: null, label: "", imageUrl: null }] });
                            setOpenValue(key);
                          }}
                        >
                          <PlusIcon data-icon="inline-start" />
                          Qiymat
                        </Button>
                      </li>
                    </ul>
                    {g.values
                      .filter(v => v.key === openValue)
                      .map(v => (
                        <div key={v.key} className="grid gap-3 rounded-lg bg-muted/50 p-3 sm:grid-cols-[1fr_auto] sm:items-start">
                          <TextField label="Qiymat" description={usedBy(g, v) ? `${usedBy(g, v)} ta faol variantda ishlatiladi.` : undefined}>{id => <Input id={id} autoFocus maxLength={80} placeholder="Qora" value={v.label} disabled={locked} onChange={e => patchValue(g.key, v.key, { label: e.target.value })} />}</TextField>
                          <Button type="button" variant="ghost" className="sm:mt-6" disabled={locked || g.values.length <= 1} onClick={() => { patchGroup(g.key, { values: g.values.filter(x => x.key !== v.key) }); setOpenValue(""); }}>
                            <XIcon data-icon="inline-start" />
                            Olib tashlash
                          </Button>
                          <div className="sm:col-span-2">
                            <CatalogImageUpload label="Qiymat rasmi" value={v.imageUrl ?? ""} disabled={locked} onBusy={setUploading} onChange={url => patchValue(g.key, v.key, { imageUrl: url || null })} />
                          </div>
                        </div>
                      ))}
                  </fieldset>
                ))}
                <Button
                  type="button"
                  variant="outline"
                  className="self-start"
                  disabled={locked || groups.length >= 8}
                  onClick={() => {
                    const value = uid();
                    touch();
                    setGroups(list => [...list, { key: uid(), origin: null, name: "", affectsPrice: false, values: [{ key: value, origin: null, label: "", imageUrl: null }] }]);
                    setOpenValue(value);
                  }}
                >
                  <PlusIcon data-icon="inline-start" />
                  Xususiyat qo‘shish
                </Button>

                {affected.length > 0 && preview && (
                  <div className="flex flex-col gap-3 rounded-lg border p-3">
                    <h3 className="text-sm font-medium">Mavjud variantlar: {affected.length} ta</h3>
                    {preview.problems.map(p => (
                      <InlineError key={p.kind + p.ids.join()} message={planProblemText(p)} />
                    ))}
                    <TableFrame>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Variant</TableHead>
                            {groups.map(g => (added.includes(g) || affected.some(a => g.name.trim() in a.selection && !g.values.some(v => v.label.trim() === a.selection[g.name.trim()])) ? <TableHead key={g.key}>{g.name.trim() || "Yangi xususiyat"}</TableHead> : null))}
                            <TableHead className="text-right">Faol</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {affected.map(a => {
                            const v = variants.find(x => x.id === a.id)!;
                            return (
                              <TableRow key={a.id}>
                                <TableCell className="whitespace-normal">
                                  <span className="font-medium">{combination(v) || v.sku}</span>
                                  <span className="block text-muted-foreground">{v.sku}</span>
                                </TableCell>
                                {groups.map(g => {
                                  const column = added.includes(g) || affected.some(x => g.name.trim() in x.selection && !g.values.some(val => val.label.trim() === x.selection[g.name.trim()]));
                                  if (!column) return null;
                                  const current = g.values.find(val => val.label.trim() === a.selection[g.name.trim()]);
                                  const needs = added.includes(g) || !current;
                                  return (
                                    <TableCell key={g.key}>
                                      {needs ? (
                                        <NativeSelect aria-label={`${v.sku}: ${g.name.trim()}`} className="w-full min-w-28" disabled={locked || off.includes(a.id)} value={assign[a.id]?.[g.key] ?? current?.key ?? ""} onChange={e => { touch(); setAssign(m => ({ ...m, [a.id]: { ...m[a.id], [g.key]: e.target.value } })); }}>
                                          {!current && <NativeSelectOption value="">Tanlang</NativeSelectOption>}
                                          {g.values.map(val => (
                                            <NativeSelectOption key={val.key} value={val.key}>
                                              {val.label.trim() || "nomsiz"}
                                            </NativeSelectOption>
                                          ))}
                                        </NativeSelect>
                                      ) : (
                                        current.label
                                      )}
                                    </TableCell>
                                  );
                                })}
                                <TableCell className="text-right">
                                  <Switch aria-label={`${v.sku}: faol`} checked={!off.includes(a.id)} disabled={locked} onCheckedChange={checked => { touch(); setOff(list => (checked ? list.filter(x => x !== a.id) : [...list, a.id])); }} />
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </TableFrame>
                    <p className="text-sm text-muted-foreground">O‘chirilgan variant o‘chib ketmaydi, faqat sotuvdan olinadi.</p>
                  </div>
                )}
              </TabsContent>

              <TabsContent value="variants" className="pt-4">
                {!product ? (
                  <EmptyState title="Avval mahsulotni saqlang" />
                ) : attributesChanged ? (
                  <Notice>Xususiyatlar o‘zgargan. Variantlar bilan ishlashdan oldin mahsulotni saqlang.</Notice>
                ) : (
                  <VariantList product={product} variants={variants} basePrice={basePrice} missing={missing} locked={locked} onReload={onReload} onGenerate={() => void save({ generate: { price: basePrice } })} />
                )}
              </TabsContent>
            </Tabs>
          </section>
          <InlineError message={error} />
        </div>

        <aside className="flex flex-col gap-4 lg:sticky lg:top-4">
          <Panel title="Holat">
            <NativeSelect aria-label="Holat" className="w-full" value={published ? "published" : "draft"} disabled={locked || !product} onChange={e => { setPublished(e.target.value === "published"); touch(); }}>
              <NativeSelectOption value="draft">Qoralama</NativeSelectOption>
              <NativeSelectOption value="published">E’lon qilingan</NativeSelectOption>
            </NativeSelect>
            <p className="text-sm text-muted-foreground">{!product ? "Yangi mahsulot qoralama bo‘lib saqlanadi." : dirty ? "Saqlanmagan o‘zgarishlar bor." : "Hammasi saqlangan."}</p>
            <Button type="submit" className="max-lg:hidden" disabled={!valid || locked}>
              {busy && <Spinner data-icon="inline-start" />}
              {product ? "Saqlash" : "Mahsulotni yaratish"}
            </Button>
          </Panel>
          <Panel title="Turkum">
            <NativeSelect aria-label="Turkum" className="w-full" value={category} disabled={locked} onChange={e => { setCategory(e.target.value); touch(); }}>
              <NativeSelectOption value="">Tanlang</NativeSelectOption>
              {allCategories.map(c => (
                <NativeSelectOption key={c} value={c}>
                  {c}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <div className="flex gap-2">
              <Input aria-label="Yangi turkum" placeholder="Yangi turkum" maxLength={80} value={newCategory} disabled={locked} onChange={e => setNewCategory(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); pickCategory(); } }} />
              <Button type="button" variant="outline" disabled={locked || !newCategory.trim()} onClick={pickCategory}>
                Qo‘shish
              </Button>
            </div>
          </Panel>
          <Panel title="Mahsulot rasmi">
            <CatalogImageUpload label="Asosiy rasm" value={imageUrl} disabled={locked} onBusy={setUploading} onChange={url => { setImageUrl(url); touch(); }} />
          </Panel>
          <Panel title="Galereya">
            {gallery.length ? (
              <ul className="grid grid-cols-4 gap-1.5">
                {gallery.map(src => (
                  <li key={src} className="aspect-square overflow-hidden rounded-md border bg-muted">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={src} alt="" className="size-full object-cover" />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Qiymat va variant rasmlari shu yerda ko‘rinadi.</p>
            )}
          </Panel>
        </aside>
      </div>

      {/* Phone: the save button stays on screen. */}
      <div className="sticky bottom-0 z-10 -mx-4 border-t bg-background p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden">
        <Button type="submit" className="w-full" disabled={!valid || locked}>
          {busy && <Spinner data-icon="inline-start" />}
          {product ? "Saqlash" : "Mahsulotni yaratish"}
        </Button>
      </div>
    </form>
  );
}

/** Stock per variant. A change is a stock adjustment with its reason, as on the inventory page. */
function StockTable({ variants, onChanged }: { variants: CatalogVariant[]; onChanged: () => Promise<void> }) {
  const [editing, setEditing] = useState<CatalogVariant | null>(null);
  const [quantity, setQuantity] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const key = useRef("");
  const q = /^(0|[1-9][0-9]{0,5})$/.test(quantity) ? Number(quantity) : null;
  const ok = !!editing && q !== null && q <= 100000 && q !== editing.quantity && note.trim().length >= 3 && !busy;
  async function save() {
    if (!ok || !editing || q === null) return;
    setBusy(true);
    setError("");
    try {
      key.current ||= uid();
      await staffFetch("/api/admin/inventory", "POST", { variantId: editing.id, quantity: q, expected: editing.quantity, note: note.trim(), key: key.current });
      toast.success("Qoldiq saqlandi.");
      setEditing(null);
      await onChanged();
    } catch (e) {
      setError(errorText(e, "Saqlanmadi"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <TableFrame>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Variant</TableHead>
              <TableHead className="text-right">Qoldiq</TableHead>
              <TableHead className="text-right">
                <span className="sr-only">Amal</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {variants.map(v => (
              <TableRow key={v.id}>
                <TableCell className="whitespace-normal">
                  <span className="font-medium">{combination(v) || v.sku}</span>
                  <span className="block text-muted-foreground">{v.sku}</span>
                </TableCell>
                <TableCell className="text-right font-medium tabular-nums">{v.quantity}</TableCell>
                <TableCell className="text-right">
                  <Button type="button" variant="secondary" aria-label={`${v.sku}: qoldiqni o‘zgartirish`} onClick={() => { setEditing(v); setQuantity(String(v.quantity)); setNote(""); setError(""); key.current = ""; }}>
                    O‘zgartirish
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell>Jami</TableCell>
              <TableCell className="text-right tabular-nums">{variants.reduce((n, v) => n + v.quantity, 0)}</TableCell>
              <TableCell />
            </TableRow>
          </TableFooter>
        </Table>
      </TableFrame>
      <Dialog open={!!editing} onOpenChange={open => !open && !busy && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Qoldiqni o‘zgartirish</DialogTitle>
            <DialogDescription>{editing ? combination(editing) || editing.sku : ""}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <TextField label="Yangi miqdor, dona">{id => <Input id={id} inputMode="numeric" className="tabular-nums" value={quantity} disabled={busy} onChange={e => { setQuantity(e.target.value.replace(/[^0-9]/g, "").replace(/^0+(?=\d)/, "").slice(0, 6)); key.current = ""; }} />}</TextField>
            <TextField label="Sabab">{id => <Input id={id} maxLength={240} placeholder="Yangi tovar keldi" value={note} disabled={busy} onChange={e => { setNote(e.target.value); key.current = ""; }} />}</TextField>
            <InlineError message={error} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setEditing(null)}>
              Ortga
            </Button>
            <Button type="button" disabled={!ok} onClick={() => void save()}>
              {busy && <Spinner data-icon="inline-start" />}
              Saqlash
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

type VariantDraft = { sku: string; price: string; active: boolean; imageUrl: string; color: string; storage: string; optionValues: OptionSelection };
const draftOf = (v: CatalogVariant): VariantDraft => ({ sku: v.sku, price: v.price_uzs, active: v.active, imageUrl: v.image_url ?? "", color: v.color, storage: v.storage_label ?? "", optionValues: v.option_values });

/** Variants as collapsed rows: combination, price, stock, on/off. Expand a row to edit it. */
function VariantList({ product, variants, basePrice, missing, locked, onReload, onGenerate }: { product: CatalogProduct; variants: CatalogVariant[]; basePrice: string; missing: number; locked: boolean; onReload: () => Promise<void>; onGenerate: () => void }) {
  const groups = product.option_groups;
  const [open, setOpen] = useState("");
  const [draft, setDraft] = useState<VariantDraft | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkPrice, setBulkPrice] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const createKey = useRef("");
  const disabled = locked || busy || uploading;

  const body = (d: VariantDraft) => ({ sku: d.sku.trim(), price: d.price, active: d.active, imageUrl: d.imageUrl.trim() || null, optionValues: d.optionValues, color: groups.length ? (d.optionValues["Rang"] ?? Object.values(d.optionValues)[0] ?? "—") : d.color.trim(), storage: groups.length ? (d.optionValues["Xotira"] ?? "") : d.storage.trim() });
  async function run(work: () => Promise<void>, done: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await work();
      toast.success(done);
      await onReload();
    } catch (e) {
      setError(errorText(e, "Saqlanmadi"));
      await onReload();
    } finally {
      setBusy(false);
    }
  }
  const update = (v: CatalogVariant, patch: Partial<VariantDraft>) => staffFetch("/api/admin/catalog", "POST", { action: "updateVariant", id: v.id, revision: v.revision, ...body({ ...draftOf(v), ...patch }) });
  const fits = (d: VariantDraft) => !!d.sku.trim() && priceOk(d.price) && (groups.length ? validSelection(groups, d.optionValues) : !!d.color.trim());
  const chosen = variants.filter(v => selected.includes(v.id));

  function expand(id: string, d: VariantDraft) {
    setOpen(id);
    setDraft(d);
    setError("");
    createKey.current = "";
  }
  const form = (v: CatalogVariant | null) =>
    draft && (
      <div className="grid gap-4 border-t bg-muted/30 p-3 sm:grid-cols-2">
        {groups.length ? (
          groups.map(g => {
            // A variant that fits the attributes keeps its combination; only a new or an outdated one can choose.
            const fixed = !!v && validSelection(groups, v.option_values);
            return (
              <TextField key={g.name} label={g.name}>
                {id => (
                  <NativeSelect id={id} className="w-full" disabled={disabled || fixed} value={draft.optionValues[g.name] ?? ""} onChange={e => setDraft({ ...draft, optionValues: { ...Object.fromEntries(groups.map(x => [x.name, draft.optionValues[x.name]]).filter(([, val]) => val !== undefined)), [g.name]: e.target.value } })}>
                    <NativeSelectOption value="">Tanlang</NativeSelectOption>
                    {g.values.map(val => (
                      <NativeSelectOption key={val.label} value={val.label}>
                        {val.label}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                )}
              </TextField>
            );
          })
        ) : (
          <>
            <TextField label="Rang">{id => <Input id={id} maxLength={80} value={draft.color} disabled={disabled} onChange={e => setDraft({ ...draft, color: e.target.value })} />}</TextField>
            <TextField label="Xotira">{id => <Input id={id} maxLength={80} value={draft.storage} disabled={disabled} onChange={e => setDraft({ ...draft, storage: e.target.value })} />}</TextField>
          </>
        )}
        <TextField label="SKU">{id => <Input id={id} maxLength={80} value={draft.sku} disabled={disabled} onChange={e => setDraft({ ...draft, sku: e.target.value })} />}</TextField>
        <TextField label="Narx">{id => <MoneyInput id={id} value={draft.price} disabled={disabled} onChange={price => setDraft({ ...draft, price })} />}</TextField>
        <div className="sm:col-span-2">
          <CatalogImageUpload label="Variant rasmi" value={draft.imageUrl} disabled={disabled} onBusy={setUploading} onChange={imageUrl => setDraft({ ...draft, imageUrl })} />
        </div>
        <div className="flex gap-2 sm:col-span-2">
          <Button
            type="button"
            disabled={disabled || !fits(draft)}
            onClick={() =>
              void run(async () => {
                if (v) await update(v, draft);
                else {
                  createKey.current ||= uid();
                  await staffFetch("/api/admin/catalog", "POST", { action: "createVariant", productId: product.id, key: createKey.current, ...body(draft) });
                }
                setOpen("");
              }, v ? "Variant saqlandi." : "Variant qo‘shildi.")
            }
          >
            {busy && <Spinner data-icon="inline-start" />}
            {v ? "Variantni saqlash" : "Variantni qo‘shish"}
          </Button>
          <Button type="button" variant="outline" disabled={disabled} onClick={() => setOpen("")}>
            Yopish
          </Button>
        </div>
      </div>
    );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" disabled={disabled} onClick={() => expand("new", { sku: "", price: basePrice, active: true, imageUrl: "", color: "", storage: "", optionValues: {} })}>
          <PlusIcon data-icon="inline-start" />
          Variant qo‘shish
        </Button>
        {groups.length > 0 && missing > 0 && (
          <Button type="button" variant="outline" disabled={disabled || !priceOk(basePrice)} onClick={onGenerate}>
            Variantlarni yaratish ({missing})
          </Button>
        )}
        {groups.length > 0 && missing > 0 && !priceOk(basePrice) && <span className="text-sm text-muted-foreground">Avval «Asosiy» tabida narxni kiriting.</span>}
        {missing === -1 && <span className="text-sm text-muted-foreground">Kombinatsiyalar juda ko‘p, variantlarni qo‘lda qo‘shing.</span>}
      </div>
      {chosen.length > 0 && (
        <div className="flex flex-wrap items-end gap-2 rounded-lg border p-3">
          <span className="text-sm font-medium">{chosen.length} ta tanlandi</span>
          <div className="w-32">
            <MoneyInput aria-label="Tanlanganlar uchun narx" value={bulkPrice} disabled={disabled} onChange={setBulkPrice} />
          </div>
          <Button type="button" variant="outline" disabled={disabled || !priceOk(bulkPrice)} onClick={() => void run(async () => { for (const v of chosen) await update(v, { price: bulkPrice }); setSelected([]); setBulkPrice(""); }, "Narx belgilandi.")}>
            Narx belgilash
          </Button>
          <Button type="button" variant="outline" disabled={disabled} onClick={() => void run(async () => { for (const v of chosen.filter(v => !v.active)) await update(v, { active: true }); setSelected([]); }, "Variantlar yoqildi.")}>
            Yoqish
          </Button>
          <Button type="button" variant="outline" disabled={disabled} onClick={() => void run(async () => { for (const v of chosen.filter(v => v.active)) await update(v, { active: false }); setSelected([]); }, "Variantlar o‘chirildi.")}>
            O‘chirish
          </Button>
        </div>
      )}
      <InlineError message={error} />
      {open === "new" && <div className="overflow-hidden rounded-lg border">{form(null)}</div>}
      {variants.length ? (
        <ul className="flex flex-col divide-y overflow-hidden rounded-lg border">
          {variants.map(v => {
            const stale = groups.length > 0 && !validSelection(groups, v.option_values);
            return (
              <li key={v.id}>
                <div className="flex items-center gap-2 p-2 pl-3">
                  <Checkbox aria-label={`${v.sku}: tanlash`} checked={selected.includes(v.id)} disabled={disabled} onCheckedChange={checked => setSelected(list => (checked ? [...list, v.id] : list.filter(x => x !== v.id)))} />
                  <button type="button" aria-expanded={open === v.id} className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => (open === v.id ? setOpen("") : expand(v.id, draftOf(v)))}>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{combination(v) || v.sku}</span>
                      <span className="block truncate text-sm text-muted-foreground">
                        {v.sku}
                        {stale ? " · xususiyatlarga mos emas" : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-right text-sm">
                      <Money value={v.price_uzs} className="font-medium" />
                      <span className="block text-muted-foreground tabular-nums">{v.quantity} dona</span>
                    </span>
                    <ChevronDownIcon aria-hidden="true" className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open === v.id && "rotate-180")} />
                  </button>
                  <Switch aria-label={`${v.sku}: faol`} checked={v.active} disabled={disabled || (stale && !v.active)} onCheckedChange={checked => void run(() => update(v, { active: !!checked }).then(() => undefined), checked ? "Variant yoqildi." : "Variant o‘chirildi.")} />
                </div>
                {open === v.id && form(v)}
              </li>
            );
          })}
        </ul>
      ) : (
        open !== "new" && <EmptyState title="Variant yo‘q" />
      )}
      {variants.some(v => !v.active) && (
        <p className="text-sm text-muted-foreground">O‘chirilgan variantlar saytda ko‘rinmaydi.</p>
      )}
    </div>
  );
}
