"use client";

import { useEffect, useState } from "react";
import { CheckIcon, ClockIcon, XIcon } from "lucide-react";
import { Money, Notice, StatusBadge, formatDay } from "./kit";
import type { CustomerRating } from "@/lib/customer-rating";
import { staffFetch } from "@/lib/staff-client";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { toneFor } from "@/lib/ui/status-tone";

export type RatedCustomer = { id: string; name: string; phone_masked: string | null; has_passport: boolean; rating: CustomerRating };
// One colour per level, always next to the letter and the name, so it reads without colour too.
export const isRisky = (rating: CustomerRating) => rating.level?.key === "C" || rating.level?.key === "D";

export function RatingBadge({ rating }: { rating: CustomerRating }) {
  if (!rating.level) return <StatusBadge tone="neutral">Yangi mijoz, tarix yo‘q</StatusBadge>;
  return (
    <StatusBadge tone={toneFor("rating", rating.level.key)}>
      {rating.level.key} · {rating.level.name}
    </StatusBadge>
  );
}

const markLabel = { on_time: "vaqtida", late: "kechikib", overdue: "to‘lanmagan" } as const;
/** The last six instalments as small marks, oldest first. Each has a text alternative. */
export function RecentMarks({ rating }: { rating: CustomerRating }) {
  if (!rating.recent.length) return null;
  return (
    <ul aria-label="Oxirgi to‘lovlar" className="flex gap-1">
      {rating.recent.map(m => (
        <li key={m.due} title={`${formatDay(m.due)}: ${markLabel[m.state]}${m.days ? ", " + m.days + " kun" : ""}`} className={cn("flex size-6 items-center justify-center rounded-md border", m.state === "on_time" ? "border-success-border bg-success-soft text-success-foreground" : m.state === "late" ? "border-warning-border bg-warning-soft text-warning-foreground" : "border-danger-border bg-danger-soft text-danger-foreground")}>
          {m.state === "on_time" ? <CheckIcon aria-hidden="true" className="size-3.5" /> : m.state === "late" ? <ClockIcon aria-hidden="true" className="size-3.5" /> : <XIcon aria-hidden="true" className="size-3.5" />}
          <span className="sr-only">
            {formatDay(m.due)}: {markLabel[m.state]}
            {m.days ? `, ${m.days} kun` : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The level with the numbers behind it. A level never appears without its reason. */
export function RatingDetails({ rating, warn }: { rating: CustomerRating; warn?: boolean }) {
  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <RatingBadge rating={rating} />
        {rating.score !== null && <span className="font-medium tabular-nums">{rating.score} ball</span>}
        <RecentMarks rating={rating} />
      </div>
      {rating.reason !== "Yangi mijoz, tarix yo‘q." && <p className="text-muted-foreground">{rating.reason}</p>}
      {rating.contracts > 0 && (
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
          <div>
            <dt className="text-muted-foreground">Shartnomalar</dt>
            <dd className="font-medium tabular-nums">
              {rating.contracts} ta, {rating.activeContracts} tasi faol
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Vaqtida to‘langan</dt>
            <dd className="font-medium tabular-nums">{rating.due ? Math.round((rating.onTime / rating.due) * 100) + "%" : "—"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Qolgan qarz</dt>
            <dd className="font-medium">
              <Money value={rating.remainingDebt} />
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Kechikish</dt>
            <dd className="font-medium tabular-nums">{rating.due ? `o‘rtacha ${String(rating.averageDelayDays).replace(".", ",")} kun, eng ko‘pi ${rating.worstDelayDays} kun` : "—"}</dd>
          </div>
        </dl>
      )}
      {warn && isRisky(rating) && <Notice tone="warning">Bu mijozning to‘lov tarixi xavfli. Qaror sizda: tizim sotuvni to‘xtatmaydi, faqat ogohlantiradi.</Notice>}
    </div>
  );
}

/**
 * Loads and shows one customer's rating. A quiet placeholder holds the space while it loads, so the
 * page does not jump; shows nothing if it cannot be loaded: the rating is only a hint.
 * `bare`: no frame of its own, for use inside a card that already has one.
 */
export function CustomerRatingCard({ customerId, warn, bare }: { customerId: string; warn?: boolean; bare?: boolean }) {
  const [state, setState] = useState<{ id: string; rating: CustomerRating | null; failed: boolean } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    staffFetch<{ customer: RatedCustomer }>("/api/admin/customers/ratings?id=" + encodeURIComponent(customerId), "GET", undefined, controller.signal)
      .then(d => setState({ id: customerId, rating: d.customer.rating, failed: false }))
      .catch(() => !controller.signal.aborted && setState({ id: customerId, rating: null, failed: true }));
    return () => controller.abort();
  }, [customerId]);
  const current = state?.id === customerId ? state : null;
  if (current?.failed) return null;
  const frame = bare ? "" : "rounded-lg border p-3";
  if (!current?.rating)
    return (
      <div role="status" aria-label="Reyting yuklanmoqda" className={cn("flex flex-col gap-2", frame)}>
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-4 w-full max-w-sm" />
      </div>
    );
  return (
    <div className={frame || undefined}>
      <RatingDetails rating={current.rating} warn={warn} />
    </div>
  );
}
