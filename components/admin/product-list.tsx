"use client";

import { useMemo, useState } from "react";
import { EllipsisIcon, ImageIcon, PlusIcon } from "lucide-react";
import { EmptyState, Money, Notice, PageHeader, RefreshButton, SearchInput, StatusBadge, TableFrame } from "./kit";
import type { CatalogProduct, CatalogVariant } from "./product-editor";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toneFor } from "@/lib/ui/status-tone";
import { cn } from "@/lib/utils";
import { Choice, Segmented } from "./choice";

type Row = { p: CatalogProduct; own: CatalogVariant[]; active: CatalogVariant[]; low?: number; high?: number; stock: number };

function Thumb({ src, className }: { src: string | null; className?: string }) {
  return (
    <span className={cn("flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-fill-2 text-muted-foreground", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src ? <img src={src} alt="" loading="lazy" decoding="async" className="size-full object-cover" /> : <ImageIcon aria-hidden="true" className="size-4" />}
    </span>
  );
}

function PriceRange({ low, high }: { low?: number; high?: number }) {
  if (low === undefined) return <span className="text-muted-foreground">—</span>;
  return (
    <>
      <Money value={String(low)} />
      {high !== undefined && high !== low && (
        <span className="text-muted-foreground">
          {" – "}
          <Money value={String(high)} />
        </span>
      )}
    </>
  );
}

/** Stock is quiet unless it needs someone: zero reads as a warning, everything else plain. */
function Stock({ value }: { value: number }) {
  return value > 0 ? <span className="tabular-nums">{value}</span> : <span className="text-warning-foreground">Tugagan</span>;
}

const variantCount = (r: Row) => (r.own.length > 1 ? `${r.own.length} variant${r.active.length !== r.own.length ? `, ${r.active.length} faol` : ""}` : "");

export function ProductList({ products, variants, truncated, enabled, busy, loading, onRefresh, onOpen, onCreate, onPublish, views, viewWindowDays }: { views?: Record<string, number>; viewWindowDays?: number; products: CatalogProduct[]; variants: CatalogVariant[]; truncated: boolean; enabled: boolean; busy: boolean; loading?: boolean; onRefresh: () => void; onOpen: (id: string) => void; onCreate: () => void; onPublish: (product: CatalogProduct, published: boolean) => void }) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [category, setCategory] = useState("all");
  const categories = useMemo(() => [...new Set(products.map(p => p.category))].sort((a, b) => a.localeCompare(b)), [products]);
  const all: Row[] = useMemo(() => {
    const byProduct = new Map<string, CatalogVariant[]>();
    for (const v of variants) byProduct.set(v.product_id, [...(byProduct.get(v.product_id) ?? []), v]);
    return products.map(p => {
      const own = byProduct.get(p.id) ?? [];
      const active = own.filter(v => v.active);
      const prices = (active.length ? active : own).map(v => Number(v.price_uzs)).sort((a, b) => a - b);
      return { p, own, active, low: prices[0], high: prices[prices.length - 1], stock: own.reduce((n, v) => n + v.quantity, 0) };
    });
  }, [products, variants]);
  const needle = search.toLowerCase().trim();
  const rows = all
    .filter(r => (status === "all" ? true : status === "published" ? r.p.published : !r.p.published))
    .filter(r => category === "all" || r.p.category === category)
    .filter(r => !needle || (r.p.name + " " + r.p.category + " " + r.own.map(v => v.sku).join(" ")).toLowerCase().includes(needle));
  const published = products.filter(p => p.published).length;
  const filtered = !!needle || status !== "all" || category !== "all";

  const actions = (r: Row) => (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="icon" aria-label={`${r.p.name}: amallar`} />}>
        <EllipsisIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={() => onOpen(r.p.id)}>Tahrirlash</DropdownMenuItem>
          <DropdownMenuItem disabled={!enabled || busy} onClick={() => onPublish(r.p, !r.p.published)}>
            {r.p.published ? "Qoralamaga o‘tkazish" : "E’lon qilish"}
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const badge = (p: CatalogProduct) => <StatusBadge tone={toneFor("publish", p.published ? "published" : "draft")}>{p.published ? "E’lon qilingan" : "Qoralama"}</StatusBadge>;

  return (
    <>
      <PageHeader title="Mahsulotlar" description={products.length ? `${products.length} ta mahsulot, ${published} tasi saytda.` : undefined}>
        <RefreshButton busy={busy || loading} onClick={onRefresh} />
        <Button type="button" disabled={!enabled} onClick={onCreate}>
          <PlusIcon data-icon="inline-start" />
          Mahsulot qo‘shish
        </Button>
      </PageHeader>
      {!enabled && <Notice tone="warning">Katalog tahriri server sozlamalarida o‘chirilgan. Mahsulotlarni faqat ko‘rish mumkin.</Notice>}
      {truncated && <Notice>Ro‘yxat uzun: birinchi 200 ta mahsulot ko‘rsatilgan. Qidiruvdan foydalaning.</Notice>}

      {products.length > 0 && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <SearchInput aria-label="Mahsulot qidirish" placeholder="Nomi, turkum yoki SKU" className="sm:flex-1" value={search} onChange={setSearch} />
          <div className="flex flex-col gap-2 sm:flex-row">
            <Segmented
              name="catalog-status"
              aria-label="Holat bo‘yicha"
              className="shrink-0 sm:w-auto sm:*:flex-none"
              value={status}
              onValueChange={setStatus}
              options={[
                { value: "all", label: "Hammasi" },
                { value: "published", label: "Saytda" },
                { value: "draft", label: "Qoralama" },
              ]}
            />
            {categories.length > 1 && <Choice aria-label="Turkum bo‘yicha" className="w-full shrink-0 sm:w-40" value={category} onValueChange={setCategory} options={[{ value: "all", label: "Barcha turkumlar" }, ...categories.map(c => ({ value: c, label: c }))]} />}
          </div>
        </div>
      )}

      {rows.length ? (
        // Later reloads keep the list on screen, dimmed, so nothing jumps.
        <div aria-busy={loading || undefined} className={cn("flex flex-col gap-3 transition-opacity duration-200", loading && "opacity-60")}>
          <ul className="flex flex-col divide-y rounded-xl border sm:hidden" aria-label="Mahsulotlar">
            {rows.map(r => (
              <li key={r.p.id} className="flex items-center gap-1 pr-1">
                <button type="button" className="flex min-w-0 flex-1 items-center gap-3 px-3 py-3 text-left outline-none focus-visible:bg-fill-1 active:bg-fill-1" onClick={() => onOpen(r.p.id)}>
                  <Thumb src={r.p.image_url} className="size-12" />
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="truncate font-medium">{r.p.name}</span>
                    <span className="flex items-center gap-2 text-sm">
                      <PriceRange low={r.low} high={r.high} />
                      <span className="text-muted-foreground">·</span>
                      {r.stock > 0 ? <span className="text-muted-foreground tabular-nums">{r.stock} dona</span> : <Stock value={0} />}
                    </span>
                    {!r.p.published && <span>{badge(r.p)}</span>}
                  </span>
                </button>
                {actions(r)}
              </li>
            ))}
          </ul>
          <div className="max-sm:hidden">
            <TableFrame>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Mahsulot</TableHead>
                    <TableHead className="text-right">Narx</TableHead>
                    <TableHead className="text-right">Qoldiq</TableHead>
                    <TableHead>Holat</TableHead>
                    <TableHead className="hidden text-right lg:table-cell" title={`Mahsulot sahifasi ochilgan, oxirgi ${viewWindowDays ?? 30} kunda. Bitta tashrifchi kuniga bir marta sanaladi.`}>
                      Ko‘rishlar
                    </TableHead>
                    <TableHead className="w-12 text-right">
                      <span className="sr-only">Amal</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map(r => (
                    <TableRow key={r.p.id} className="cursor-pointer" onClick={e => !(e.target as HTMLElement).closest("button,a,[role=menu]") && onOpen(r.p.id)}>
                      <TableCell className="whitespace-normal">
                        <div className="flex items-center gap-3">
                          <Thumb src={r.p.image_url} />
                          <span className="min-w-0">
                            <button type="button" className="block text-left font-medium underline-offset-4 outline-none hover:underline focus-visible:underline" onClick={() => onOpen(r.p.id)}>
                              {r.p.name}
                            </button>
                            <span className="block text-sm text-muted-foreground">
                              {r.p.category}
                              {variantCount(r) && " · " + variantCount(r)}
                            </span>
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <PriceRange low={r.low} high={r.high} />
                      </TableCell>
                      <TableCell className="text-right">
                        <Stock value={r.stock} />
                      </TableCell>
                      <TableCell>{r.p.published ? <span className="text-sm text-muted-foreground">Saytda</span> : badge(r.p)}</TableCell>
                      <TableCell className="hidden text-right text-muted-foreground tabular-nums lg:table-cell">{views?.[r.p.id] ?? 0}</TableCell>
                      <TableCell className="text-right">{actions(r)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableFrame>
          </div>
        </div>
      ) : filtered ? (
        <EmptyState title="Hech narsa topilmadi" description="Qidiruv yoki filtrni o‘zgartirib ko‘ring.">
          <Button type="button" variant="outline" onClick={() => { setSearch(""); setStatus("all"); setCategory("all"); }}>
            Filtrni tozalash
          </Button>
        </EmptyState>
      ) : (
        <EmptyState title="Hali mahsulot yo‘q" description="Birinchi mahsulotni qo‘shing: nom, rasm va narx yetarli.">
          {enabled && (
            <Button type="button" onClick={onCreate}>
              <PlusIcon data-icon="inline-start" />
              Mahsulot qo‘shish
            </Button>
          )}
        </EmptyState>
      )}
    </>
  );
}
