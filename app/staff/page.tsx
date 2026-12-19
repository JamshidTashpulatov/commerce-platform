"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon, PlusIcon, SearchIcon } from "lucide-react";
import { EmptyState, ErrorState, LoadingBlock, Money, PageHeader, RefreshButton, StatusBadge, TableFrame, formatStamp } from "@/components/admin/kit";
import { orderState } from "@/components/admin/order-status";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { requestLabels, sourceLabels, staffFetch, type StaffOrder } from "@/lib/staff-client";
import { cn } from "@/lib/utils";

type Page = { items: StaffOrder[]; next: string | null };
const shortId = (id: string) => id.slice(0, 8);
const href = (id: string) => "/staff/orders/" + id;

export default function StaffInbox() {
  const router = useRouter();
  const [data, setData] = useState<Page | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [pages, setPages] = useState<string[]>([]);
  const [revision, setRevision] = useState(0);
  const cursor = pages[pages.length - 1];

  useEffect(() => {
    // A newer filter aborts the older request, so a slow answer never overwrites a fresh one.
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const params = new URLSearchParams({ q: query.trim(), status });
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
  }, [query, status, cursor, revision]);

  const orders = data?.items ?? [];
  const filtered = !!query.trim() || !!status;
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

      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <Tabs
          value={status || "all"}
          onValueChange={value => {
            setPages([]);
            setStatus(value === "all" ? "" : String(value));
          }}
          className="max-w-full overflow-x-auto"
        >
          <TabsList aria-label="Holat bo‘yicha">
            <TabsTrigger value="all">Barchasi</TabsTrigger>
            {Object.entries(requestLabels).map(([key, label]) => (
              <TabsTrigger key={key} value={key}>
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div className="relative w-full md:max-w-64">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            name="q"
            aria-label="Buyurtma raqami bo‘yicha qidirish"
            placeholder="Buyurtma raqami"
            autoComplete="off"
            spellCheck={false}
            className="pl-8 font-mono placeholder:font-sans"
            value={query}
            maxLength={36}
            onChange={e => {
              setPages([]);
              setQuery(e.target.value.toLowerCase().replace(/[^0-9a-f-]/g, ""));
            }}
          />
        </div>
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
                  <Link href={href(o.id)} className="flex flex-col gap-1.5 px-4 py-3 outline-none focus-visible:bg-muted active:bg-muted" aria-label={`Buyurtma ${shortId(o.id)}, ${state.label}`}>
                    <span className="flex items-center justify-between gap-3">
                      <span className="font-mono text-sm font-medium">{shortId(o.id)}</span>
                      <StatusBadge tone={state.tone}>{state.label}</StatusBadge>
                    </span>
                    <span className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="truncate text-muted-foreground">
                        {formatStamp(o.created_at)} · {sourceLabels[o.source]}
                        {o.website_reference ? " · " + o.website_reference : ""}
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
                    <TableHead>Buyurtma</TableHead>
                    <TableHead>Sana</TableHead>
                    <TableHead>Manba</TableHead>
                    <TableHead>Holat</TableHead>
                    <TableHead className="text-right">Summa</TableHead>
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
                          <Link href={href(o.id)} onClick={e => e.stopPropagation()} className="font-mono font-medium underline-offset-4 hover:underline focus-visible:underline" aria-label={"Buyurtma " + o.id}>
                            {shortId(o.id)}
                          </Link>
                        </TableCell>
                        <TableCell className="text-muted-foreground tabular-nums">{formatStamp(o.created_at)}</TableCell>
                        <TableCell>
                          {sourceLabels[o.source]}
                          {o.website_reference && <span className="ml-1.5 font-mono text-muted-foreground">{o.website_reference}</span>}
                        </TableCell>
                        <TableCell>
                          <StatusBadge tone={state.tone}>{state.label}</StatusBadge>
                        </TableCell>
                        <TableCell className="text-right font-medium">
                          <Money value={o.total_uzs ?? "0"} />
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
