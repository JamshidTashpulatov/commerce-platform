"use client";

import { useState } from "react";
import { EllipsisIcon, ImageIcon, PlusIcon, SearchIcon } from "lucide-react";
import { EmptyState, Money, Notice, PageHeader, RefreshButton, StatusBadge, TableFrame } from "./kit";
import type { CatalogProduct, CatalogVariant } from "./product-editor";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export function ProductList({ products, variants, truncated, enabled, busy, onRefresh, onOpen, onCreate, onPublish, views, viewWindowDays }: { views?: Record<string, number>; viewWindowDays?: number; products: CatalogProduct[]; variants: CatalogVariant[]; truncated: boolean; enabled: boolean; busy: boolean; onRefresh: () => void; onOpen: (id: string) => void; onCreate: () => void; onPublish: (product: CatalogProduct, published: boolean) => void }) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [category, setCategory] = useState("all");
  const categories = [...new Set(products.map(p => p.category))].sort((a, b) => a.localeCompare(b));
  const rows = products
    .map(p => {
      const own = variants.filter(v => v.product_id === p.id);
      const active = own.filter(v => v.active);
      const prices = (active.length ? active : own).map(v => Number(v.price_uzs)).sort((a, b) => a - b);
      return { p, own, active, low: prices[0], high: prices[prices.length - 1], stock: own.reduce((n, v) => n + v.quantity, 0) };
    })
    .filter(r => (status === "all" ? true : status === "published" ? r.p.published : !r.p.published))
    .filter(r => category === "all" || r.p.category === category)
    .filter(r => (r.p.name + " " + r.p.category + " " + r.own.map(v => v.sku).join(" ")).toLowerCase().includes(search.toLowerCase().trim()));
  return (
    <>
      <PageHeader title="Mahsulotlar">
        <RefreshButton busy={busy} onClick={onRefresh} />
        <Button type="button" disabled={!enabled} onClick={onCreate}>
          <PlusIcon data-icon="inline-start" />
          Mahsulot qo‘shish
        </Button>
      </PageHeader>
      {!enabled && <Notice>Katalog tahriri hali yoqilmagan.</Notice>}
      {truncated && <Notice>Ro‘yxat uzun: birinchi 200 ta mahsulot ko‘rsatilgan.</Notice>}
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem_12rem]">
        <div className="relative">
          <SearchIcon aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" name="search" aria-label="Mahsulot qidirish" placeholder="Nomi, turkum yoki SKU" className="pl-8" value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <NativeSelect aria-label="Holat bo‘yicha" className="w-full" value={status} onChange={e => setStatus(e.target.value)}>
          <NativeSelectOption value="all">Barcha holatlar</NativeSelectOption>
          <NativeSelectOption value="published">E’lon qilingan</NativeSelectOption>
          <NativeSelectOption value="draft">Qoralama</NativeSelectOption>
        </NativeSelect>
        <NativeSelect aria-label="Turkum bo‘yicha" className="w-full" value={category} onChange={e => setCategory(e.target.value)}>
          <NativeSelectOption value="all">Barcha turkumlar</NativeSelectOption>
          {categories.map(c => (
            <NativeSelectOption key={c} value={c}>
              {c}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
      {rows.length ? (
        <TableFrame>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Mahsulot</TableHead>
                <TableHead className="hidden lg:table-cell">Variantlar</TableHead>
                <TableHead className="text-right">Narx</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Qoldiq</TableHead>
                <TableHead className="hidden sm:table-cell">Holat</TableHead>
                <TableHead className="hidden lg:table-cell">Turkum</TableHead>
                <TableHead className="hidden text-right lg:table-cell" title={`Mahsulot sahifasi ochilgan, oxirgi ${viewWindowDays ?? 30} kunda. Bitta tashrifchi kuniga bir marta sanaladi.`}>Ko‘rishlar</TableHead>
                <TableHead className="text-right">
                  <span className="sr-only">Amal</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(({ p, own, active, low, high, stock }) => (
                <TableRow key={p.id}>
                  <TableCell className="whitespace-normal">
                    <button type="button" className="flex items-center gap-3 text-left" onClick={() => onOpen(p.id)}>
                      <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted text-muted-foreground">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {p.image_url ? <img src={p.image_url} alt="" className="size-full object-cover" /> : <ImageIcon aria-hidden="true" className="size-4" />}
                      </span>
                      <span className="min-w-0">
                        <span className="block font-medium underline-offset-4 hover:underline">{p.name}</span>
                        <span className="block text-sm text-muted-foreground sm:hidden">
                          {p.published ? "E’lon qilingan" : "Qoralama"} · {stock} dona
                        </span>
                      </span>
                    </button>
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground tabular-nums lg:table-cell">
                    {own.length} ta{active.length !== own.length ? `, ${active.length} tasi faol` : ""}
                  </TableCell>
                  <TableCell className="text-right">
                    {low === undefined ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      <>
                        <Money value={String(low)} />
                        {high !== low && (
                          <>
                            {" – "}
                            <Money value={String(high)} />
                          </>
                        )}
                      </>
                    )}
                  </TableCell>
                  <TableCell className="hidden text-right tabular-nums sm:table-cell">{stock}</TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <StatusBadge tone={p.published ? "success" : "neutral"}>{p.published ? "E’lon qilingan" : "Qoralama"}</StatusBadge>
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground lg:table-cell">{p.category}</TableCell>
                  <TableCell className="hidden text-right tabular-nums lg:table-cell">{views?.[p.id] ?? 0}</TableCell>
                  <TableCell className="text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="icon" aria-label={`${p.name}: amallar`} />}>
                        <EllipsisIcon />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="min-w-48">
                        <DropdownMenuGroup>
                          <DropdownMenuItem onClick={() => onOpen(p.id)}>Tahrirlash</DropdownMenuItem>
                          <DropdownMenuItem disabled={!enabled || busy} onClick={() => onPublish(p, !p.published)}>
                            {p.published ? "Qoralamaga o‘tkazish" : "E’lon qilish"}
                          </DropdownMenuItem>
                        </DropdownMenuGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableFrame>
      ) : (
        <EmptyState title={products.length ? "Hech narsa topilmadi" : "Mahsulot yo‘q"} />
      )}
    </>
  );
}
