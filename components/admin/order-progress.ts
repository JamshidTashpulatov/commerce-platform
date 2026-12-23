"use client";

import { useCallback, useEffect, useState } from "react";
import { staffFetch } from "@/lib/staff-client";

type Customer = { id: string; name: string; phone_masked: string | null; has_passport: boolean };
type Payments = {
  can_review: boolean;
  terms: { agreed_total_uzs: string; payment_type: "cash" | "installment"; initial_due_uzs: string; cost_uzs: string | null; term_months: number | null } | null;
  receipts: { id: string; amount_uzs: string; kind: "cash" | "initial"; method: string; received_on: string; reversed: boolean }[];
  received_uzs: string;
  remaining_uzs: string | null;
  manual_received_uzs: string;
  has_schedule: boolean;
};
type Funding = { debt?: { value: boolean; settled: boolean; available: boolean }; principal: string | null; allocations: { amount_uzs: string }[]; enabled: boolean; can_assign?: boolean; mode?: { website: boolean; value: "investors" | "private" | null; changeable: boolean } };
type Installments = {
  can_review: boolean;
  contract: { status: string } | null;
  schedule: { id: string; sequence_no: number; due_date: string; amount_uzs: string; paid_uzs: string; state: string }[];
  receipts: { id: string; payment_key: string | null; sequence_no: number; amount_uzs: string; received_on: string; method: string; reversed: boolean }[];
  has_passport: boolean;
  customers_enabled?: boolean;
};
type Returns = { cost: string | null; canPost: boolean; receipts: { posted: boolean }[]; correction: { allowed: boolean } | null };
export type OrderInvestors = {
  cost: string | null;
  fully_funded: boolean;
  initial_mismatch: boolean;
  investors: { account_id: string; name: string; invested_uzs: string; share_bps: number; initial_returned_uzs: string; initial_expected_uzs: string | null; monthly_principal_uzs: string; profit_cents: string; investor_bps: number | null; outstanding_uzs: string }[];
  totals: { invested_uzs: string; initial_returned_uzs: string; monthly_principal_uzs: string; profit_cents: string; outstanding_uzs: string };
  distribution?: { frozen: boolean; ehson_cents: string; buxgalteriya_cents: string; seller_cents: string; investors_cents: string; company_cents: string };
};
export type OrderEvent = { id: string; action: string; created_at: string; actor_role: string | null };
export type WebsiteRequest = {
  checkout: { reference: string; channel: "cart" | "one_click"; name: string; phone: string; comment: string | null; created_at: string; telegram_signed_in: boolean } | null;
  siblings?: { id: string; request_status: string; sale_status: string; quantity: number | null; name: string | null; color: string | null; storage_label: string | null }[];
  existing_customer?: Customer | null;
  customer_linked?: boolean;
};
export type OrderProgress = {
  ready: boolean;
  /** null when the customer module is off or failed; the step then explains instead of blocking. */
  customer: { linked: Customer | null; enabled: boolean } | null;
  payments: Payments | null;
  funding: Funding | null;
  installments: Installments | null;
  returns: Returns | null;
  investors: OrderInvestors | null;
  history: OrderEvent[] | null;
  website: WebsiteRequest | null;
};

const optional = <T,>(url: string, signal?: AbortSignal) => staffFetch<T>(url, "GET", undefined, signal).catch(() => null);

/**
 * Read-only snapshot of where an order stands, taken from the same GET endpoints the sections use.
 * It decides which step is current; every action still goes through its own section and API call.
 * All reads run in parallel; a newer `version` (or unmount) aborts the older batch, so a slow answer
 * never overwrites a fresh one. `isWebsite`: also read the website request; the endpoint answers
 * `{checkout:null}` for staff orders, so the order page can ask from the first render without waiting.
 */
export function useOrderProgress(endpoint: string, version: number, isWebsite: boolean, enabled = true) {
  const [progress, setProgress] = useState<OrderProgress>({ ready: false, customer: null, payments: null, funding: null, installments: null, returns: null, investors: null, history: null, website: null });
  const load = useCallback(
    async (signal?: AbortSignal) => {
      if (!enabled) return;
      const [customer, payments, funding, installments, returns, investors, history, website] = await Promise.all([
        optional<{ customer: Customer | null; enabled?: boolean }>(endpoint + "/customer", signal),
        optional<Payments>(endpoint + "/payments", signal),
        optional<Funding>(endpoint + "/funding", signal),
        optional<Installments>(endpoint + "/installments", signal),
        optional<Returns>(endpoint + "/capital-returns", signal),
        optional<OrderInvestors>(endpoint + "/investors", signal),
        optional<{ events: OrderEvent[] }>(endpoint + "/history", signal),
        isWebsite ? optional<WebsiteRequest>(endpoint + "/website", signal) : Promise.resolve(null),
      ]);
      if (signal?.aborted) return;
      setProgress({ ready: true, customer: customer ? { linked: customer.customer, enabled: customer.enabled !== false } : null, payments, funding, installments, returns, investors, history: history?.events ?? null, website: website?.checkout ? website : null });
    },
    [endpoint, isWebsite, enabled]
  );
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, version]);
  return { progress, reload: load };
}
