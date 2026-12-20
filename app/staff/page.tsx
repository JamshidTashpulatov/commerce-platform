"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon, EyeIcon, PencilIcon, PlusIcon, SearchIcon } from "lucide-react";
import { EmptyState, ErrorState, LoadingBlock, Money, PageHeader, RefreshButton, StatusBadge, TableFrame, formatStamp } from "@/components/admin/kit";
import { orderState, orderStateLabels } from "@/components/admin/order-status";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Choice } from "@/components/admin/choice";
import { SortHead, useSort } from "@/components/admin/sortable";
import { staffFetch, type StaffOrder } from "@/lib/staff-client";
import { cn } from "@/lib/utils";

type Page = { items: StaffOrder[]; next: string | null };
const href = (id: string) => "/staff/orders/" + id;

export default function StaffInbox() {
  const router = useRouter();
  const [data, setData] = useState<Page | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [period, setPeriod] = useState("");
  const [pages, setPages] = useState<string[]>([]);
  const [revision, setRevision] = useState(0);
  const cursor = pages[pages.length - 1];

  useEffect(() => {
    // A newer filter aborts the older request, so a slow answer never overwrites a fresh one.
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const params = new URLSearchParams({ q: query.trim(), status, period });
    if (cursor) params.set("after", cursor);
    const timer = setTimeout(
      () => {
        staffFetch<Page>("/api/admin/orders?" + params, "GET", undefined, controller.signal)
          .then(setData)
          .catch(e => {
            if (controller.signal.aborted) return;
            setData(null);
            setError(e instanceof Error ? e.message : "Buyurtmalarni yuklab bo‘lmadi");
          })
          .finally(() => !controller.signal.aborted && setLoading(false));
      },
      query ? 250 : 0
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, status, period, cursor, revision]);

  const loaded = data?.items ?? [];
  // Sorting reorders the rows of the open page (up to 100); the server keeps newest first across pages.
  const { rows: orders, sort, toggle } = useSort(loaded, {
    number: o => o.number,
    buyer: o => o.customer_name ?? o.website_reference,
    product: o => o.product,
    total: o => BigInt(o.total_uzs ?? "0"),
    date: o => o.created_at,
    state: o => orderState(o).label,
  });
  const filtered = !!query.trim() || !!status || !!period;
  const reload = () => setRevision(r => r + 1);
  // First load: skeleton. Later loads keep the current rows on screen (dimmed), so nothing jumps.
  const stale = loading && !!data;

  return (
    <>
      <PageHeader title="Buyurtmalar" description="Sayt va sotuvchilardan kelgan buyurtmalar.">
        <RefreshButton busy={loading} onClick={reload} />
        <Link href="/staff/new" className={buttonVariants({})}>
          <PlusIcon data-icon="inline-start" />
          Yangi buyurtma
        </Link>
      </PageHeader>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative min-w-0 sm:max-w-sm sm:flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            name="q"
            aria-label="Buyurtma raqami yoki mijoz ismi bo‘yicha qidirish"
            placeholder="Raqam yoki mijoz ismi"
            autoComplete="off"
            spellCheck={false}
            className="pl-8"
            value={query}
            maxLength={80}
            onChange={e => {
              setPages([]);
              setQuery(e.target.value);
            }}
          />
        </div>
        <Choice
          name="order-status"
          aria-label="Holat"
          className="sm:w-44"
          value={status}
          onValueChange={value => {
            setPages([]);
            setStatus(value);
          }}
          options={[{ value: "", label: "Barcha holatlar" }, ...Object.entries(orderStateLabels).map(([value, label]) => ({ value, label }))]}
        />
        <Choice
          name="order-period"
          aria-label="Sana"
          className="sm:w-44"
          value={period}
          onValueChange={value => {
            setPages([]);
            setPeriod(value);
          }}
          options={[
            { value: "", label: "Barcha sanalar" },
            { value: "today", label: "Bugun" },
            { value: "7d", label: "Oxirgi 7 kun" },
            { value: "30d", label: "Oxirgi 30 kun" },
            { value: "month", label: "Shu oy" },
          ]}
        />
      </div>

      {!data && loading ? (
        <LoadingBlock rows={8} label="Buyurtmalar yuklanmoqda" />
      ) : error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !orders.length ? (
        <EmptyState title={filtered ? "Buyurtma topilmadi" : "Hozircha buyurtma yo‘q"} description={filtered ? "Raqamni tekshiring yoki boshqa holatni tanlang." : "Saytdan so‘rov kelishini kuting yoki buyurtmani o‘zingiz yarating."}>
          {!filtered && (
            <Link href="/staff/new" className={buttonVariants({ variant: "outline" })}>
              <PlusIcon data-icon="inline-start" />
              Yangi buyurtma
            </Link>
          )}
        </EmptyState>
      ) : (
        <div aria-busy={stale || undefined} className={cn("transition-opacity duration-150", stale && "opacity-60")}>
          {/* Phone: one tappable card per order. */}
          <ul className="flex flex-col divide-y rounded-xl border md:hidden">
            {orders.map(o => {
              const state = orderState(o);
              return (
                <li key={o.id}>
                  <Link href={href(o.id)} className="flex flex-col gap-1.5 px-4 py-3 outline-none focus-visible:bg-muted active:bg-muted" aria-label={`Buyurtma №${o.number}, ${state.label}`}>
                    <span className="flex items-center justify-between gap-3">
                      <span className="text-sm font-medium tabular-nums">№{o.number}</span>
                      <StatusBadge tone={state.tone}>{state.label}</StatusBadge>
                    </span>
                    <span className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="truncate text-muted-foreground">
                        {[o.customer_name, o.product, formatStamp(o.created_at)].filter(Boolean).join(" · ")}
                      </span>
                      <Money value={o.total_uzs ?? "0"} className="font-medium" />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          <div className="hidden md:block">
            <TableFrame>
              <Table>
                <TableHeader>
                  <TableRow>
                    <SortHead k="number" sort={sort} onSort={toggle} className="w-16">
                      №
                    </SortHead>
                    <SortHead k="buyer" sort={sort} onSort={toggle}>
                      Mijoz
                    </SortHead>
                    <SortHead k="product" sort={sort} onSort={toggle}>
                      Mahsulot
                    </SortHead>
                    <SortHead k="total" sort={sort} onSort={toggle} align="right" className="text-right">
                      Summa
                    </SortHead>
                    <SortHead k="date" sort={sort} onSort={toggle}>
                      Sana
                    </SortHead>
                    <SortHead k="state" sort={sort} onSort={toggle}>
                      Holat
                    </SortHead>
                    <TableHead className="w-20">
                      <span className="sr-only">Amallar</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {orders.map(o => {
                    const state = orderState(o);
                    return (
                      <TableRow
                        key={o.id}
                        className="cursor-pointer"
                        onClick={e => {
                          // The whole row opens the order. Modified clicks and text selection keep their usual meaning.
                          if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || window.getSelection()?.toString()) return;
                          router.push(href(o.id));
                        }}
                      >
                        <TableCell>
                          <Link href={href(o.id)} onClick={e => e.stopPropagation()} className="font-medium tabular-nums underline-offset-4 hover:underline focus-visible:underline" aria-label={"Buyurtma №" + o.number}>
                            №{o.number}
                          </Link>
                        </TableCell>
                        <TableCell className="max-w-48 truncate">{o.customer_name ?? <span className="text-muted-foreground">{o.website_reference ?? "—"}</span>}</TableCell>
                        <TableCell className="max-w-64 truncate">{o.product ?? "—"}</TableCell>
                        <TableCell className="text-right font-medium">
                          <Money value={o.total_uzs ?? "0"} />
                        </TableCell>
                        <TableCell className="text-muted-foreground tabular-nums">{formatStamp(o.created_at)}</TableCell>
                        <TableCell>
                          <StatusBadge tone={state.tone}>{state.label}</StatusBadge>
                        </TableCell>
                        <TableCell className="py-1 text-right">
                          {/* Both open the order: it is where payments, the buyer and the schedule are changed. */}
                          <span className="inline-flex gap-0.5">
                            <Link href={href(o.id)} onClick={e => e.stopPropagation()} className={buttonVariants({ variant: "ghost", size: "icon-sm" })} aria-label={`№${o.number}: ko‘rish`} title="Ko‘rish">
                              <EyeIcon />
                            </Link>
                            <Link href={href(o.id)} onClick={e => e.stopPropagation()} className={buttonVariants({ variant: "ghost", size: "icon-sm" })} aria-label={`№${o.number}: tahrirlash`} title="Tahrirlash">
                              <PencilIcon />
                            </Link>
                          </span>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableFrame>
          </div>
        </div>
      )}

      {(pages.length > 0 || data?.next) && (
        <nav aria-label="Buyurtma sahifalari" className="flex items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground tabular-nums">{pages.length + 1}-sahifa</p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" disabled={loading || pages.length === 0} onClick={() => setPages(p => p.slice(0, -1))}>
              <ChevronLeftIcon data-icon="inline-start" />
              Oldingi
            </Button>
            <Button type="button" variant="outline" disabled={loading || !data?.next} onClick={() => data?.next && setPages(p => [...p, data.next!])}>
              Keyingi
              <ChevronRightIcon data-icon="inline-end" />
            </Button>
          </div>
        </nav>
      )}
    </>
  );
}
