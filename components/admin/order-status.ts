import type { StaffOrder } from "@/lib/staff-client";
import { toneFor, type Tone } from "@/lib/ui/status-tone";

/**
 * The single status of an order:
 * - new: placed on the website, nobody on staff has looked at it yet;
 * - draft ("Jarayonda"): its details are not complete, it is not sold yet;
 * - active ("Faol"): sold on instalment, money still owed;
 * - closed ("Yopilgan"): sold on instalment and paid in full;
 * - sold ("Sotilgan"): sold outright, not on instalment;
 * - cancelled.
 * The server computes the same key (`state`) for filtering; see app/api/admin/orders/route.ts.
 */
export type OrderStateKey = "new" | "draft" | "active" | "closed" | "sold" | "cancelled";

export const orderStateLabels: Record<OrderStateKey, string> = {
  active: "Faol",
  closed: "Yopilgan",
  sold: "Sotilgan",
  new: "Yangi",
  draft: "Jarayonda",
  cancelled: "Bekor qilingan",
};

type Input = Pick<StaffOrder, "source" | "request_status" | "sale_status"> & { payment_type?: string | null; contract_status?: string | null };

export function orderStateKey(o: Input): OrderStateKey {
  if (o.request_status === "cancelled") return "cancelled";
  if (o.sale_status === "sold") {
    if (o.payment_type !== "installment") return "sold";
    return o.contract_status === "settled" ? "closed" : "active";
  }
  return o.source === "website" && o.request_status === "new" ? "new" : "draft";
}

export function orderState(o: Input): { key: OrderStateKey; label: string; tone: Tone } {
  const key = orderStateKey(o);
  return { key, label: orderStateLabels[key], tone: toneFor("order", key) };
}
