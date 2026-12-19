"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { EmptyState, ErrorState, InlineError, LoadingBlock, Notice, PageHeader, RefreshButton, SearchInput, StatusBadge, TableFrame, TextField, errorText, formatStamp } from "@/components/admin/kit";
import { Segmented } from "@/components/admin/choice";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger, TabsTriggerCount } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { staffFetch } from "@/lib/staff-client";
import { toneFor } from "@/lib/ui/status-tone";
import { cn } from "@/lib/utils";

type Variant = { id: string; name: string; sku: string; color: string; storage_label: string | null; quantity: number; active: boolean };
type Adjustment = { id: string; name: string; sku: string; color: string; storage_label: string | null; quantity_before: number; quantity_after: number; note: string; created_at: string };
type Data = { variants: Variant[]; adjustments: Adjustment[]; truncated: boolean };
/** Receipt adds, write-off subtracts, count sets the number found on the shelf. The API always gets the resulting quantity. */
type Mode = "receive" | "writeOff" | "count";
const MAX = 100000;
const variantLabel = (v: { color: string; storage_label: string | null }) => [v.storage_label, v.color].filter(Boolean).join(" · ");
const signed = (n: number) => (n > 0 ? "+" + n : "−" + Math.abs(n));
const stockStatus = (v: Variant) => (!v.active ? "inactive" : v.quantity > 0 ? "in_stock" : "out_of_stock");
const stockLabel = { inactive: "Faol emas", in_stock: "Mavjud", out_of_stock: "Tugagan" } as const;
const modes: Record<Mode, { label: string; field: string; reasons: string[] }> = {
  receive: { label: "Kirim", field: "Nechta keldi, dona", reasons: ["Yangi tovar keldi", "Mijoz qaytardi"] },
  writeOff: { label: "Chiqim", field: "Nechta chiqadi, dona", reasons: ["Shikastlangan", "Yetkazuvchiga qaytarildi", "Namunaga berildi"] },
  count: { label: "Sanoq", field: "Javonda nechta bor, dona", reasons: ["Sanoqda farq chiqdi"] },
};

export default function Inventory() {
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [view, setView] = useState("stock");
  const [editing, setEditing] = useState<Variant | null>(null);
  const [mode, setMode] = useState<Mode>("receive");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const pending = useRef(false);
  const key = useRef("");
  const inflight = useRef<AbortController | null>(null);

  // A newer read (or leaving the page) aborts the older one, so a stale answer never lands.
  const load = useCallback(async () => {
    inflight.current?.abort();
    const controller = new AbortController();
    inflight.current = controller;
    setLoading(true);
    setLoadError("");
    try {
      const fresh = await staffFetch<Data>("/api/admin/inventory", "GET", undefined, controller.signal);
      if (!controller.signal.aborted) setData(fresh);
    } catch (e) {
      if (!controller.signal.aborted) setLoadError(errorText(e, "Ombor yuklanmadi"));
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

  const n = /^(0|[1-9][0-9]{0,5})$/.test(amount) ? Number(amount) : null;
  const result = editing && n !== null ? (mode === "receive" ? editing.quantity + n : mode === "writeOff" ? editing.quantity - n : n) : null;
  const outOfRange = result !== null && (result < 0 || result > MAX);
  const changed = result !== null && !!editing && result !== editing.quantity;
  const valid = !!editing && changed && !outOfRange && note.trim().length >= 3 && !busy;
  const rangeError = !outOfRange || result === null ? undefined : result < 0 ? `Omborda ${editing?.quantity ?? 0} dona bor, undan ko‘p chiqarib bo‘lmaydi.` : "Ko‘pi bilan 100 000 dona.";

  function openAdjust(v: Variant) {
    setEditing(v);
    setMode("receive");
    setAmount("");
    setNote("");
    setError("");
    key.current = "";
  }

  async function save() {
    if (!valid || !editing || result === null || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      key.current ||= crypto.randomUUID();
      await staffFetch("/api/admin/inventory", "POST", { variantId: editing.id, quantity: result, expected: editing.quantity, note: note.trim(), key: key.current });
      toast.success(`Qoldiq saqlandi: ${result} dona.`);
      setEditing(null);
      await load();
    } catch (e) {
      setError(errorText(e, "Saqlanmadi"));
      void load();
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const variants = useMemo(() => data?.variants ?? [], [data]);
  const outCount = variants.filter(v => v.active && v.quantity === 0).length;
  const needle = search.toLowerCase().trim();
  const filtered = variants
    .filter(v => filter === "all" || (filter === "out" ? v.active && v.quantity === 0 : !v.active))
    .filter(v => !needle || [v.name, v.sku, v.color, v.storage_label].join(" ").toLowerCase().includes(needle));
  const totalUnits = variants.reduce((s, v) => s + (v.active ? v.quantity : 0), 0);

  const qty = (v: Variant) => <span className={cn("font-medium tabular-nums", v.active && v.quantity === 0 && "text-warning-foreground", !v.active && "text-muted-foreground")}>{v.quantity}</span>;

  return (
    <>
      <PageHeader title="Ombor" description={data ? `${variants.length} variant, jami ${totalUnits} dona. Sotuv tasdiqlanganda qoldiq o‘zi kamayadi.` : "Sotuv tasdiqlanganda qoldiq o‘zi kamayadi."}>
        <RefreshButton busy={loading || busy} onClick={() => void load()} />
      </PageHeader>
      {!data ? (
        loadError ? <ErrorState message={loadError} onRetry={() => void load()} /> : <LoadingBlock rows={6} label="Ombor yuklanmoqda" />
      ) : (
        <>
          <InlineError message={loadError} />
          {data.truncated && <Notice>Ro‘yxat uzun: birinchi 500 ta variant ko‘rsatilgan. Qidiruvdan foydalaning.</Notice>}
          <Tabs value={view} onValueChange={v => setView(v as string)} className="gap-4">
            <TabsList variant="line" className="w-full justify-start border-b">
              <TabsTrigger value="stock" className="px-3">
                Qoldiq
                {outCount > 0 && <TabsTriggerCount className="text-warning-foreground">{outCount} tugagan</TabsTriggerCount>}
              </TabsTrigger>
              <TabsTrigger value="history" className="px-3">
                Tarix
                {data.adjustments.length > 0 && <TabsTriggerCount>{data.adjustments.length}</TabsTriggerCount>}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="stock" className="flex flex-col gap-3">
              {variants.length > 0 && (
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <SearchInput aria-label="Qoldiq bo‘yicha qidirish" placeholder="Mahsulot, SKU yoki rang" className="sm:max-w-sm sm:flex-1" value={search} onChange={setSearch} />
                  <Segmented
                    name="stock-filter"
                    aria-label="Ko‘rsatish"
                    className="shrink-0 sm:w-auto sm:*:flex-none"
                    value={filter}
                    onValueChange={setFilter}
                    options={[
                      { value: "all", label: "Hammasi" },
                      { value: "out", label: "Tugagan" },
                      { value: "inactive", label: "Faol emas" },
                    ]}
                  />
                </div>
              )}
              {filtered.length ? (
                <div aria-busy={loading || undefined} className={cn("transition-opacity duration-200", loading && "opacity-60")}>
                  <ul className="flex flex-col divide-y rounded-xl border sm:hidden" aria-label="Qoldiq">
                    {filtered.map(v => (
                      <li key={v.id}>
                        <button type="button" className="flex w-full items-center gap-3 px-4 py-3 text-left outline-none focus-visible:bg-fill-1 active:bg-fill-1" aria-label={`${v.name}, ${variantLabel(v)}: ${v.quantity} dona. Qoldiqni o‘zgartirish`} onClick={() => openAdjust(v)}>
                          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <span className="truncate font-medium">{v.name}</span>
                            <span className="truncate text-sm text-muted-foreground">{variantLabel(v) || v.sku}</span>
                          </span>
                          <span className="flex flex-col items-end gap-1">
                            <span className="text-base">{qty(v)}</span>
                            {stockStatus(v) !== "in_stock" && <StatusBadge tone={toneFor("stock", stockStatus(v))}>{stockLabel[stockStatus(v)]}</StatusBadge>}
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
                            <TableHead>Mahsulot</TableHead>
                            <TableHead className="hidden md:table-cell">SKU</TableHead>
                            <TableHead className="text-right">Qoldiq</TableHead>
                            <TableHead className="w-32 text-right">
                              <span className="sr-only">Amal</span>
                            </TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {filtered.map(v => (
                            <TableRow key={v.id}>
                              <TableCell className="whitespace-normal">
                                <span className="flex items-center gap-2">
                                  <span className="font-medium">{v.name}</span>
                                  {/* Only states that need attention get a badge; "in stock" is the quiet default. */}
                                  {stockStatus(v) !== "in_stock" && <StatusBadge tone={toneFor("stock", stockStatus(v))}>{stockLabel[stockStatus(v)]}</StatusBadge>}
                                </span>
                                <span className="block text-muted-foreground">{variantLabel(v)}</span>
                              </TableCell>
                              <TableCell className="hidden font-mono text-xs text-muted-foreground md:table-cell">{v.sku}</TableCell>
                              <TableCell className="text-right">{qty(v)}</TableCell>
                              <TableCell className="text-right">
                                <Button type="button" variant="ghost" size="sm" aria-label={`${v.name}, ${variantLabel(v)}: qoldiqni o‘zgartirish`} onClick={() => openAdjust(v)}>
                                  O‘zgartirish
                                </Button>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </TableFrame>
                  </div>
                </div>
              ) : variants.length ? (
                <EmptyState title="Hech narsa topilmadi" description={filter === "out" && !needle ? "Hamma faol variant omborda bor." : "Qidiruv yoki filtrni o‘zgartirib ko‘ring."} />
              ) : (
                <EmptyState title="Omborda mahsulot yo‘q" description="Mahsulot qo‘shilgach, uning variantlari shu yerda ko‘rinadi." />
              )}
            </TabsContent>

            <TabsContent value="history">
              {data.adjustments.length ? (
                <ul className="flex flex-col divide-y rounded-xl border" aria-label="O‘zgarishlar tarixi">
                  {data.adjustments.map(a => {
                    const delta = a.quantity_after - a.quantity_before;
                    return (
                      <li key={a.id} className="flex items-start gap-4 px-4 py-3">
                        <span className={cn("w-12 shrink-0 text-right text-sm font-semibold tabular-nums", delta > 0 ? "text-success-foreground" : "text-danger-foreground")}>{signed(delta)}</span>
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="text-sm">
                            <span className="font-medium">{a.name}</span>
                            {variantLabel(a) && <span className="text-muted-foreground"> · {variantLabel(a)}</span>}
                          </span>
                          <span className="text-sm text-pretty text-muted-foreground">{a.note}</span>
                        </span>
                        <span className="flex shrink-0 flex-col items-end gap-0.5 text-xs text-muted-foreground tabular-nums">
                          <span>{formatStamp(a.created_at)}</span>
                          <span>
                            {a.quantity_before} → <span className="font-medium text-foreground">{a.quantity_after}</span>
                          </span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <EmptyState title="Hozircha o‘zgarish yo‘q" description="Kirim, chiqim va sanoq shu yerda sababi bilan qoladi." />
              )}
            </TabsContent>
          </Tabs>

          <Dialog open={!!editing} onOpenChange={next => !next && !busy && setEditing(null)}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Qoldiqni o‘zgartirish</DialogTitle>
                <DialogDescription>
                  {editing?.name}
                  {editing && variantLabel(editing) ? " · " + variantLabel(editing) : ""} · hozir <span className="font-medium text-foreground tabular-nums">{editing?.quantity ?? 0} dona</span>
                </DialogDescription>
              </DialogHeader>
              <form
                id="stock-adjustment"
                className="grid gap-4"
                onSubmit={e => {
                  e.preventDefault();
                  void save();
                }}
              >
                <Segmented
                  name="stock-mode"
                  aria-label="Amal turi"
                  value={mode}
                  disabled={busy}
                  onValueChange={v => {
                    setMode(v as Mode);
                    setAmount("");
                    setNote("");
                    key.current = "";
                  }}
                  options={(Object.keys(modes) as Mode[]).map(m => ({ value: m, label: modes[m].label }))}
                />
                <TextField label={modes[mode].field} error={rangeError}>
                  {id => (
                    <Input
                      id={id}
                      name="quantity"
                      inputMode="numeric"
                      autoComplete="off"
                      // oxlint-disable-next-line jsx-a11y/no-autofocus -- focus moves here only after the user opens this field on purpose
                      autoFocus
                      size="lg"
                      className="text-base tabular-nums"
                      placeholder="0"
                      value={amount}
                      disabled={busy}
                      aria-invalid={rangeError ? true : undefined}
                      onChange={e => {
                        setAmount(e.target.value.replace(/[^0-9]/g, "").replace(/^0+(?=\d)/, "").slice(0, 6));
                        key.current = "";
                      }}
                    />
                  )}
                </TextField>
                <TextField label="Sabab">
                  {id => (
                    <div className="flex flex-col gap-2">
                      <div className="flex flex-wrap gap-1.5">
                        {modes[mode].reasons.map(r => (
                          <Button key={r} type="button" size="xs" variant={note === r ? "default" : "secondary"} disabled={busy} onClick={() => { setNote(r); key.current = ""; }}>
                            {r}
                          </Button>
                        ))}
                      </div>
                      <Textarea
                        id={id}
                        name="note"
                        rows={2}
                        maxLength={240}
                        placeholder="Yoki o‘zingiz yozing"
                        value={note}
                        disabled={busy}
                        onChange={e => {
                          setNote(e.target.value);
                          key.current = "";
                        }}
                      />
                    </div>
                  )}
                </TextField>
                {editing && result !== null && changed && !outOfRange && (
                  <p className="rounded-lg bg-fill-1 px-3 py-2.5 text-sm tabular-nums" aria-live="polite">
                    {editing.quantity} → <span className="font-semibold">{result} dona</span>
                    <span className={cn("ml-2", result > editing.quantity ? "text-success-foreground" : "text-danger-foreground")}>{signed(result - editing.quantity)}</span>
                  </p>
                )}
                {editing && mode === "count" && result === editing.quantity && <p className="text-sm text-muted-foreground">Bu hozirgi qoldiq bilan bir xil.</p>}
                <InlineError message={error} />
              </form>
              <DialogFooter>
                <Button type="button" variant="outline" disabled={busy} onClick={() => setEditing(null)}>
                  Ortga
                </Button>
                <Button type="submit" form="stock-adjustment" disabled={!valid}>
                  {busy && <Spinner data-icon="inline-start" />}
                  Saqlash
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      )}
    </>
  );
}
