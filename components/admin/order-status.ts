import type { StaffOrder } from "@/lib/staff-client";
import { toneFor, type Tone } from "@/lib/ui/status-tone";

export type OrderStateKey = "new" | "accepted" | "sold" | "delivered" | "installment" | "closed" | "cancelled";

const labels: Record<OrderStateKey, string> = {
  new: "Yangi",
  accepted: "Qabul qilingan",
  sold: "Sotilgan",
  delivered: "Yetkazilgan",
  installment: "Nasiya to‘lanmoqda",
  closed: "Yopilgan",
  cancelled: "Bekor qilingan",
};

/**
 * One status for a whole order, built from its three stored fields (request, sale, delivery).
 * The list knows only those fields; the order page also passes what it knows about payments,
 * so it can say "closed" or "instalment running". Same words and tones on both screens.
 */
export function orderState(o: Pick<StaffOrder, "request_status" | "sale_status" | "fulfillment_status">, money?: { settled: boolean; contractActive: boolean }): { key: OrderStateKey; label: string; tone: Tone } {
  const sold = o.sale_status === "sold";
  const delivered = o.fulfillment_status === "delivered";
  const key: OrderStateKey =
    o.request_status === "cancelled"
      ? "cancelled"
      : sold && delivered && money?.settled
        ? "closed"
        : sold && delivered && money?.contractActive
          ? "installment"
          : delivered
            ? "delivered"
            : sold
              ? "sold"
              : o.request_status === "in_progress"
                ? "accepted"
                : "new";
  return { key, label: labels[key], tone: toneFor("order", key) };
}
