"use client";

import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ArrowLeftIcon, CheckIcon, ChevronDownIcon, CopyIcon, InboxIcon, RefreshCwIcon, SearchIcon } from "lucide-react";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { CURRENCY, MONEY_MAX_DIGITS, formatCents, formatMoney, groupMoneyDigits } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { Tone } from "@/lib/ui/status-tone";

export type { Tone };

export type StaffRole = "owner" | "admin" | "seller";
const RoleContext = createContext<StaffRole>("seller");
export function RoleProvider({ role, children }: { role: StaffRole; children: ReactNode }) {
  return <RoleContext.Provider value={role}>{children}</RoleContext.Provider>;
}
export const useStaffRole = () => useContext(RoleContext);
export const isAdminRole = (role: StaffRole) => role === "owner" || role === "admin";
export const roleLabels: Record<StaffRole, string> = { owner: "Egasi", admin: "Administrator", seller: "Sotuvchi" };

/** Today's date in Tashkent as YYYY-MM-DD, the format every API date field expects. */
export function tashkentToday() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  return ["year", "month", "day"].map(k => parts.find(p => p.type === k)?.value).join("-");
}
export function formatDay(value: string | null | undefined) {
  if (!value) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : value;
}
/** Timestamp shown as a Tashkent calendar day, DD.MM.YYYY. */
export function formatStamp(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const pick = (k: string) => parts.find(p => p.type === k)?.value;
  return `${pick("day")}.${pick("month")}.${pick("year")}`;
}
/** An amount as the store shows it: whole US dollars, "$1,250". One formatter for the whole project. */
export const formatSum = (value: string | bigint) => formatMoney(value);
/** A positive whole-dollar amount the money inputs can hold (up to $999,999,999). */
export const isAmount = (value: string) => new RegExp(`^[1-9][0-9]{0,${MONEY_MAX_DIGITS - 1}}$`).test(value);
export const errorText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

/**
 * Page title row: title left, actions right while they fit (they wrap under the title on a narrow
 * phone), the description below. One primary action at most; refresh is an icon on phones.
 */
export function PageHeader({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <h1 className="min-w-0 font-heading text-xl font-semibold tracking-tight text-balance">{title}</h1>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
      {description && <p className="-mt-1 basis-full text-sm text-pretty text-muted-foreground"><span className="block max-w-2xl">{description}</span></p>}
    </div>
  );
}

/** The one "back to the list" link above a record or a multi-step form; same place and weight everywhere. */
export const backLinkClass = buttonVariants({ variant: "ghost", size: "sm", className: "-ml-2 self-start text-muted-foreground" });
export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className={backLinkClass}>
      <ArrowLeftIcon data-icon="inline-start" />
      {children}
    </Link>
  );
}

export function RefreshButton({ onClick, busy, label = "Yangilash" }: { onClick: () => void; busy?: boolean; label?: string }) {
  return (
    <Button type="button" variant="outline" onClick={onClick} disabled={busy} className="max-sm:w-8 max-sm:p-0">
      <RefreshCwIcon data-icon="inline-start" className={cn(busy && "animate-spin")} />
      <span className="max-sm:sr-only">{label}</span>
    </Button>
  );
}

/**
 * A page section: heading, optional description and action, then content directly on the page.
 * Deliberately not a card, so tables, stat tiles and sub-forms inside are the only framed level.
 */
export function Section({ title, description, action, children, className, plain }: { title: string; description?: string; action?: ReactNode; children: ReactNode; className?: string; plain?: boolean }) {
  // `plain`: the caller (a step of the order flow) already shows the title and explanation.
  if (plain)
    return (
      <section aria-label={title} className={cn("flex flex-col gap-4", className)}>
        {action && <div data-section-action className="flex justify-end">{action}</div>}
        {children}
      </section>
    );
  return (
    <section className={cn("flex flex-col gap-4 border-t pt-6", className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="min-w-0 font-heading text-base font-semibold">{title}</h2>
        {action && <div className="flex flex-wrap items-center gap-2">{action}</div>}
        {description && <p className="-mt-1 basis-full text-sm text-pretty text-muted-foreground"><span className="block max-w-2xl">{description}</span></p>}
      </div>
      {children}
    </section>
  );
}

export function Money({ value, className }: { value: string | bigint | null | undefined; className?: string }) {
  return <span className={cn("tabular-nums whitespace-nowrap", className)}>{value === null || value === undefined ? "—" : formatSum(value)}</span>;
}

/** An amount stored in cents (distributed profit): "$21.25". */
export function MoneyCents({ value, className }: { value: string | bigint | null | undefined; className?: string }) {
  return <span className={cn("tabular-nums whitespace-nowrap", className)}>{formatCents(value)}</span>;
}

export function LoadingBlock({ rows = 3, label = "Yuklanmoqda" }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="flex flex-col gap-2">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-9 w-full" />
      ))}
    </div>
  );
}

export function ErrorState({ message, onRetry, title = "Yuklab bo‘lmadi" }: { message: string; onRetry?: () => void; title?: string }) {
  return (
    <Alert variant="danger">
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
      {onRetry && (
        <AlertAction>
          <Button type="button" variant="outline" size="xs" onClick={onRetry}>
            Qayta urinish
          </Button>
        </AlertAction>
      )}
    </Alert>
  );
}

export function InlineError({ message }: { message: string }) {
  if (!message) return null;
  return (
    <Alert variant="danger">
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}

/** A calm inline message. `info` by default; use `warning` when someone has to act, `success` to confirm. */
export function Notice({ children, tone = "info", title, action }: { children: ReactNode; tone?: Exclude<Tone, "neutral">; title?: string; action?: ReactNode }) {
  return (
    <Alert variant={tone}>
      {title && <AlertTitle>{title}</AlertTitle>}
      <AlertDescription>{children}</AlertDescription>
      {action && <AlertAction>{action}</AlertAction>}
    </Alert>
  );
}

export function EmptyState({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return (
    <Empty className="flex-none rounded-xl border border-dashed py-10">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <InboxIcon />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {description && <EmptyDescription>{description}</EmptyDescription>}
      </EmptyHeader>
      {children}
    </Empty>
  );
}

/** shadcn data-table frame: rounded border, horizontal scroll kept inside the frame. */
export function TableFrame({ children }: { children: ReactNode }) {
  return <div className="overflow-hidden rounded-lg border [&_[data-slot=table-container]]:overscroll-x-contain">{children}</div>;
}

/**
 * A status pill: soft tinted surface, text in the same hue. Pick the tone with `toneFor()` from
 * lib/ui/status-tone so one state looks the same on every screen. A solid leading dot is on by
 * default so every status pill reads the same; pass `dot={false}` only for non-status labels.
 */
export function StatusBadge({ tone = "neutral", dot = true, className, children }: { tone?: Tone; dot?: boolean; className?: string; children: ReactNode }) {
  return (
    <Badge variant={tone} dot={dot} className={className}>
      {children}
    </Badge>
  );
}

export function TextField({ label, description, error, className, children }: { label: string; description?: ReactNode; error?: string; className?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <Field className={className} data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {children(id)}
      {description && <FieldDescription>{description}</FieldDescription>}
      {error && <FieldError>{error}</FieldError>}
    </Field>
  );
}

/** Whole-dollar input. Keeps a plain digit string (what the API expects) and shows "$" and thousands separators. */
export function MoneyInput({ id, value, onChange, disabled, placeholder = "0", name, ...rest }: { id?: string; name?: string; value: string; onChange: (digits: string) => void; disabled?: boolean; placeholder?: string; "aria-label"?: string; "aria-invalid"?: boolean }) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-xs text-muted-foreground" aria-hidden="true">
        {CURRENCY.symbol}
      </span>
      <Input
        id={id}
        name={name}
        inputMode="numeric"
        autoComplete="off"
        className="pl-6 tabular-nums"
        value={value ? groupMoneyDigits(value) : ""}
        placeholder={placeholder}
        disabled={disabled}
        onChange={e => onChange(e.target.value.replace(/[^0-9]/g, "").replace(/^0+(?=\d)/, "").slice(0, MONEY_MAX_DIGITS))}
        {...rest}
      />
    </div>
  );
}

export function SubmitButton({ busy, children, ...props }: React.ComponentProps<typeof Button> & { busy?: boolean }) {
  return (
    <Button type="submit" {...props} disabled={props.disabled || busy}>
      {busy && <Spinner data-icon="inline-start" />}
      {children}
    </Button>
  );
}

type ConfirmHost = { slot: HTMLDivElement | null; claim: (back: () => void) => () => void };
const ConfirmHostContext = createContext<ConfirmHost | null>(null);

/**
 * A dialog for one action over a page. A confirmation asked inside it replaces the form in the same
 * window, so a second dialog never opens over the first. Closing while it asks goes back to the form.
 */
export function ActionDialog({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const [back, setBack] = useState<(() => void) | null>(null);
  const host = useMemo<ConfirmHost>(
    () => ({
      slot,
      claim: fn => {
        setBack(() => fn);
        return () => setBack(null);
      },
    }),
    [slot],
  );
  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (next) return;
        if (back) back();
        else onClose();
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain sm:max-w-2xl [&_[data-section-action]]:hidden">
        <ConfirmHostContext.Provider value={host}>
          <div className={back ? "hidden" : "contents"}>
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
            </DialogHeader>
            {children}
          </div>
          <div ref={setSlot} className={back ? "contents" : "hidden"} />
        </ConfirmHostContext.Provider>
      </DialogContent>
    </Dialog>
  );
}

type ConfirmProps = { open: boolean; onOpenChange: (open: boolean) => void; title: string; description?: ReactNode; confirmLabel: string; destructive?: boolean; busy?: boolean; disabled?: boolean; onConfirm: () => void; children?: ReactNode };

/** Confirmation before a money-affecting or irreversible action. Inside an ActionDialog it takes the dialog's place instead of stacking on it. */
export function ConfirmDialog(props: ConfirmProps) {
  const host = useContext(ConfirmHostContext);
  return host ? <InlineConfirm host={host} {...props} /> : <ModalConfirm {...props} />;
}

function InlineConfirm({ host, open, onOpenChange, title, description, confirmLabel, destructive, busy, disabled, onConfirm, children }: ConfirmProps & { host: ConfirmHost }) {
  const latest = useRef({ busy, onOpenChange });
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    latest.current = { busy, onOpenChange };
  });
  useEffect(() => {
    if (!open) return;
    const release = host.claim(() => {
      if (!latest.current.busy) latest.current.onOpenChange(false);
    });
    cancel.current?.focus();
    return release;
  }, [host, open]);
  if (!open || !host.slot) return null;
  return createPortal(
    <>
      <DialogHeader>
        <h2 className="font-heading text-base leading-none font-medium">{title}</h2>
        {description && <DialogDescription>{description}</DialogDescription>}
      </DialogHeader>
      {children}
      <DialogFooter>
        <Button ref={cancel} type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
          Ortga
        </Button>
        <Button type="button" variant={destructive ? "destructive" : "default"} disabled={busy || disabled} onClick={onConfirm}>
          {busy && <Spinner data-icon="inline-start" />}
          {confirmLabel}
        </Button>
      </DialogFooter>
    </>,
    host.slot,
  );
}

function ModalConfirm({ open, onOpenChange, title, description, confirmLabel, destructive, busy, disabled, onConfirm, children }: ConfirmProps) {
  return (
    <AlertDialog open={open} onOpenChange={next => !busy && onOpenChange(next)}>
      {/* Title and buttons stay on screen; only the content between them scrolls, so a long investor list never hides the confirm button. */}
      <AlertDialogContent className="flex flex-col overflow-hidden">
        <AlertDialogHeader className="shrink-0">
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description && <AlertDialogDescription>{description}</AlertDialogDescription>}
        </AlertDialogHeader>
        {children && <div className="-mx-6 min-h-0 overflow-y-auto overscroll-contain px-6">{children}</div>}
        <AlertDialogFooter className="shrink-0">
          <AlertDialogCancel disabled={busy}>Ortga</AlertDialogCancel>
          <AlertDialogAction variant={destructive ? "destructive" : "default"} disabled={busy || disabled} onClick={onConfirm}>
            {busy && <Spinner data-icon="inline-start" />}
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * Label–value rows with hairline dividers. With `copy`, a button in the top-right corner copies
 * the rows as plain text ("label: value" per line) to paste into a chat with the buyer.
 */
export function SummaryList({ rows, copy = false }: { rows: [string, ReactNode][]; copy?: boolean }) {
  const list = useRef<HTMLDListElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);
  async function copyRows() {
    const lines = Array.from(list.current?.children ?? [], row => {
      const [k, v] = Array.from(row.children, cell => (cell as HTMLElement).innerText.trim());
      return `${k}: ${v}`;
    });
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
    } catch {}
  }
  return (
    <div className="relative rounded-lg bg-muted/50 text-sm">
      <dl ref={list} className={cn("divide-y divide-border/70 px-3 py-0.5", copy && "pr-11")}>
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-baseline justify-between gap-4 py-2">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="text-right font-medium tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      {copy && (
        <Button type="button" variant="ghost" size="icon-sm" className="absolute top-1 right-1 text-muted-foreground" aria-label={copied ? "Nusxa olindi" : "Nusxalash"} onClick={copyRows}>
          {copied ? <CheckIcon /> : <CopyIcon />}
        </Button>
      )}
    </div>
  );
}

/**
 * Key figures that should read at a glance: one framed strip, hairline dividers, the number large
 * and the label muted. `tone` colours the number only when it means something (overdue, negative).
 */
export function Figures({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cn("grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border max-lg:[&>*:last-child:nth-child(odd)]:col-span-2 lg:grid-flow-col lg:auto-cols-fr lg:grid-cols-none", className)}>{children}</dl>;
}
export function Figure({ label, value, hint, tone, className }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "success" | "danger" | "warning" | "muted"; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-0.5 bg-card px-4 py-3", className)}>
      <dt className="truncate text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("text-lg font-semibold tracking-tight tabular-nums", tone === "success" && "text-success-foreground", tone === "danger" && "text-danger-foreground", tone === "warning" && "text-warning-foreground", tone === "muted" && "text-muted-foreground")}>{value}</dd>
      {hint && <dd className="text-xs text-pretty text-muted-foreground">{hint}</dd>}
    </div>
  );
}

/** Label/value pairs in a quiet two-column list (secondary numbers under the key figures). */
export function DetailList({ rows, className }: { rows: [string, ReactNode][]; className?: string }) {
  return (
    <dl className={cn("grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2", className)}>
      {rows.map(([k, v]) => (
        <div key={k} className="flex items-baseline justify-between gap-4 border-b border-dashed pb-2">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="font-medium tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Advanced or rarely needed content folded away (native details/summary: keyboard and screen
 * readers work without script). `count` shows how many items are inside.
 */
export function FoldSection({ title, description, count, defaultOpen, children, className }: { title: string; description?: string; count?: number; defaultOpen?: boolean; children: ReactNode; className?: string }) {
  return (
    <details open={defaultOpen} className={cn("group/disclosure rounded-xl border", className)}>
      <summary className="flex cursor-pointer list-none items-center gap-3 rounded-xl px-4 py-3 outline-none select-none hover:bg-fill-1 focus-visible:ring-2 focus-visible:ring-ring/40 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 text-sm font-medium">
            {title}
            {count !== undefined && <Badge variant="neutral">{count}</Badge>}
          </span>
          {description && <span className="mt-0.5 block text-xs text-pretty text-muted-foreground">{description}</span>}
        </span>
        <ChevronDownIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open/disclosure:rotate-180" />
      </summary>
      <div className="flex flex-col gap-4 border-t px-4 py-4">{children}</div>
    </details>
  );
}

/**
 * Phone layout for a table: the same rows as a list of compact cards. Render the table inside
 * `hidden sm:block` and this list with `sm:hidden` (both are in the DOM; only one is visible).
 */
export function CardList({ children, className, label }: { children: ReactNode; className?: string; label?: string }) {
  return (
    <ul aria-label={label} className={cn("flex flex-col divide-y overflow-hidden rounded-xl border sm:hidden", className)}>
      {children}
    </ul>
  );
}
export function CardListItem({ title, meta, value, valueHint, children }: { title: ReactNode; meta?: ReactNode; value?: ReactNode; valueHint?: ReactNode; children?: ReactNode }) {
  return (
    <li className="relative flex flex-col gap-2 px-3 py-3 has-[a:hover]:bg-fill-1">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="truncate text-sm font-medium">{title}</div>
          {meta && <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">{meta}</div>}
        </div>
        {value !== undefined && (
          <div className="flex shrink-0 flex-col items-end gap-0.5">
            <div className="text-sm font-semibold tabular-nums">{value}</div>
            {valueHint && <div className="text-xs text-muted-foreground tabular-nums">{valueHint}</div>}
          </div>
        )}
      </div>
      {children}
    </li>
  );
}

/**
 * Advanced or rarely needed fields, folded away until asked for. The summary says what is inside
 * (and, closed, what is set), so nothing is hidden by surprise.
 */
export function Disclosure({ title, summary, defaultOpen = false, children, className }: { title: string; summary?: ReactNode; defaultOpen?: boolean; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div className={cn("flex flex-col gap-4", className)}>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(o => !o)} className="group flex w-full items-center gap-2 rounded-md py-1 text-left text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/30">
        <ChevronDownIcon aria-hidden="true" className={cn("size-4 shrink-0 text-muted-foreground transition-transform duration-200 ease-out motion-reduce:transition-none", !open && "-rotate-90")} />
        <span>{title}</span>
        {summary && !open && <span className="min-w-0 truncate font-normal text-muted-foreground">{summary}</span>}
      </button>
      <div id={id} hidden={!open} className="flex flex-col gap-4 pl-6">
        {children}
      </div>
    </div>
  );
}

/** List search: magnifier inside the field, `type=search` so Esc clears it. */
export function SearchInput({ value, onChange, placeholder, "aria-label": label, className }: { value: string; onChange: (value: string) => void; placeholder?: string; "aria-label": string; className?: string }) {
  return (
    <div className={cn("relative min-w-0", className)}>
      <SearchIcon aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input type="search" name="search" autoComplete="off" aria-label={label} placeholder={placeholder} className="pl-8" value={value} onChange={e => onChange(e.target.value)} />
    </div>
  );
}
