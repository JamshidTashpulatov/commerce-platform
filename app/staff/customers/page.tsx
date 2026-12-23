"use client";

import { useCallback, useEffect, useState } from "react";
import { SearchIcon } from "lucide-react";
import { EmptyState, ErrorState, LoadingBlock, Money, Notice, PageHeader, RefreshButton, TableFrame, errorText } from "@/components/admin/kit";
import { RatingBadge, RatingDetails, RecentMarks, type RatedCustomer } from "@/components/admin/customer-rating";
import { AddCustomerPhone, phoneLabel } from "@/components/admin/customer-phone";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { RATING } from "@/lib/customer-rating";
import { staffFetch } from "@/lib/staff-client";
import { Choice } from "@/components/admin/choice";

type Data = { customers: RatedCustomer[]; truncated: boolean };
const sorts = { overdue: "Avval kechikkanlar", score: "Avval past ball", debt: "Avval katta qarz" } as const;

export default function Customers() {
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [level, setLevel] = useState("all");
  const [sort, setSort] = useState<keyof typeof sorts>("overdue");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<RatedCustomer | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    try {
      const d = await staffFetch<Data>("/api/admin/customers/ratings", "GET", undefined, signal);
      if (!signal?.aborted) setData(d);
    } catch (e) {
      if (signal?.aborted) return;
      setData(null);
      setError(errorText(e, "Mijozlar yuklanmadi"));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const big = (v: string) => BigInt(v);
  const rows = (data?.customers ?? [])
    .filter(c => (level === "all" ? true : level === "new" ? !c.rating.level : c.rating.level?.key === level))
    .filter(c => (c.name + " " + (c.phone_masked ?? "")).toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => {
      if (sort === "score") return (a.rating.score ?? 101) - (b.rating.score ?? 101);
      const [x, y] = sort === "debt" ? [big(a.rating.remainingDebt), big(b.rating.remainingDebt)] : [big(a.rating.overdueAmount), big(b.rating.overdueAmount)];
      return x === y ? (a.rating.score ?? 101) - (b.rating.score ?? 101) : x > y ? -1 : 1;
    });
  // What needs a call today, in one line above the list.
  const overdue = (data?.customers ?? []).filter(c => c.rating.overdueAmount !== "0");
  const overdueSum = overdue.reduce((n, c) => n + big(c.rating.overdueAmount), BigInt(0));

  return (
    <>
      <PageHeader title="Mijozlar" description="Reyting nasiya to‘lovlari tarixidan avtomatik hisoblanadi.">
        <RefreshButton busy={loading} onClick={() => void load()} />
      </PageHeader>
      {loading && !data ? (
        <LoadingBlock rows={6} label="Mijozlar yuklanmoqda" />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : data ? (
        <>
          {data.truncated && <Notice>Ro‘yxat uzun: oxirgi 1000 ta mijoz ko‘rsatilgan.</Notice>}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative sm:max-w-64 sm:flex-1">
              <SearchIcon aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" name="search" aria-label="Ism yoki telefon bo‘yicha qidirish" placeholder="Ism yoki telefon" autoComplete="off" className="pl-8" value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-2 sm:flex sm:gap-2">
              <Choice aria-label="Reyting" name="level" className="sm:w-48" value={level} onValueChange={setLevel} options={[{ value: "all", label: "Barcha reytinglar" }, ...RATING.levels.map(l => ({ value: l.key, label: `${l.key} · ${l.name}` })), { value: "new", label: "Yangi, tarix yo‘q" }]} />
              <Choice aria-label="Tartib" name="sort" className="sm:w-56" value={sort} onValueChange={v => setSort(v as keyof typeof sorts)} options={Object.entries(sorts).map(([k, v]) => ({ value: k, label: v }))} />
            </div>
          </div>
          {overdue.length > 0 && (
            <p className="text-sm text-muted-foreground">
              <span className="font-medium text-danger-foreground">{overdue.length} ta mijozda</span> muddati o‘tgan qarz bor, jami <Money value={overdueSum} className="font-medium text-foreground" />.
            </p>
          )}
          {rows.length ? (
            <>
            <ul className="flex flex-col divide-y rounded-xl border sm:hidden" aria-label="Mijozlar">
              {rows.map(c => (
                <li key={c.id}>
                  <button type="button" className="flex w-full flex-col gap-1.5 px-4 py-3 text-left outline-none focus-visible:bg-muted active:bg-muted" onClick={() => setOpen(c)}>
                    <span className="flex items-center justify-between gap-3">
                      <span className="truncate font-medium">{c.name}</span>
                      <RatingBadge rating={c.rating} />
                    </span>
                    <span className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="text-muted-foreground tabular-nums">{phoneLabel(c.phone_masked)}</span>
                      {c.rating.overdueAmount !== "0" ? (
                        <span className="text-danger-foreground">
                          kechikkan <Money value={c.rating.overdueAmount} className="font-medium" />
                        </span>
                      ) : c.rating.remainingDebt !== "0" ? (
                        <span className="text-muted-foreground">
                          qarz <Money value={c.rating.remainingDebt} />
                        </span>
                      ) : null}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="max-sm:hidden">
            <TableFrame>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Mijoz</TableHead>
                    <TableHead>Reyting</TableHead>
                    <TableHead className="hidden lg:table-cell">Oxirgi to‘lovlar</TableHead>
                    <TableHead className="text-right">Muddati o‘tgan</TableHead>
                    <TableHead className="text-right">Qolgan qarz</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map(c => (
                    <TableRow key={c.id}>
                      <TableCell className="min-w-36 whitespace-normal">
                        <button type="button" className="text-left font-medium underline-offset-4 hover:underline" onClick={() => setOpen(c)}>
                          {c.name}
                        </button>
                        <span className="block whitespace-nowrap text-muted-foreground tabular-nums">{phoneLabel(c.phone_masked)}</span>
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        <RatingBadge rating={c.rating} />
                        {(c.rating.level || c.rating.contracts > 0) && (
                          <span className="mt-1 block text-sm text-muted-foreground">
                            {c.rating.score !== null ? c.rating.score + " ball · " : ""}
                            {c.rating.level ? c.rating.reason : "Birinchi to‘lov muddati hali kelmagan."}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="hidden lg:table-cell">
                        <RecentMarks rating={c.rating} />
                      </TableCell>
                      <TableCell className="text-right">
                        <Money value={c.rating.overdueAmount} className={c.rating.overdueAmount !== "0" ? "font-medium text-danger-foreground" : "text-muted-foreground"} />
                      </TableCell>
                      <TableCell className="text-right">
                        <Money value={c.rating.remainingDebt} className={c.rating.remainingDebt === "0" ? "text-muted-foreground" : undefined} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableFrame>
            </div>
            </>
          ) : (
            <EmptyState title={data.customers.length ? "Bu tanlov bo‘yicha mijoz yo‘q" : "Hozircha mijoz yo‘q"} />
          )}
          <Dialog open={!!open} onOpenChange={next => !next && setOpen(null)}>
            <DialogContent className="sm:max-w-xl">
              <DialogHeader>
                <DialogTitle>{open?.name}</DialogTitle>
                <DialogDescription>
                  {phoneLabel(open?.phone_masked ?? null)} · pasport {open?.has_passport ? "kiritilgan" : "kiritilmagan"}
                </DialogDescription>
              </DialogHeader>
              {open && !open.phone_masked && (
                <AddCustomerPhone
                  key={open.id}
                  customerId={open.id}
                  onSaved={phone_masked => {
                    setOpen({ ...open, phone_masked });
                    void load();
                  }}
                />
              )}
              {open && <RatingDetails rating={open.rating} />}
            </DialogContent>
          </Dialog>
        </>
      ) : null}
    </>
  );
}
