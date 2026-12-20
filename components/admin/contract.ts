import type { ContractSheet } from "./schedule-export";
import { staffFetch, type StaffItem, type StaffOrder } from "@/lib/staff-client";

type Installments = { terms: { initial_due_uzs: string; cost_uzs: string | null } | null; schedule: { due_date: string; amount_uzs: string; state: string }[] };
type Customer = { customer: { name: string; relation?: string | null; phone?: string } | null };

const itemLabel = (i: StaffItem) => [i.name, i.storage_label, i.color].filter(Boolean).join(" ") + (i.quantity > 1 ? ` × ${i.quantity}` : "");

/**
 * Gathers the contract of an order from the server: its number and product, the terms and schedule
 * (with each month's state), and the buyer with the full phone. Used by both download buttons.
 */
export async function loadContract(orderId: string): Promise<ContractSheet> {
  const base = "/api/admin/orders/" + orderId;
  const [o, plan, c] = await Promise.all([
    staffFetch<{ order: StaffOrder; items: StaffItem[] }>(base),
    staffFetch<Installments>(base + "/installments"),
    staffFetch<Customer>(base + "/customer?contract=1").catch(() => ({ customer: null }) as Customer),
  ]);
  return {
    number: o.order.number,
    buyer: c.customer ? { name: c.customer.name, relation: c.customer.relation, phone: c.customer.phone } : null,
    product: o.items.map(itemLabel).join(", ") || "—",
    cost: plan.terms?.cost_uzs ?? null,
    initial: plan.terms?.initial_due_uzs ?? "0",
    rows: plan.schedule,
    file: `tolov-jadvali-${o.order.number}`,
  };
}
