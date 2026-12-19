/**
 * One place that decides which colour a status gets. Screens never pick a tone inline:
 * they call `toneFor(domain, status)` and render `<StatusBadge tone=…>` or `<Badge variant=…>`.
 *
 * Meaning of each tone, everywhere in the back office:
 *   success  finished, paid, in stock, published: nothing left to do
 *   info     in motion and on track (active schedule, current step, signed in)
 *   warning  needs someone's attention soon (new request, missing document, not yet distributed)
 *   danger   overdue, cancelled, reversed, at risk
 *   neutral  waiting, draft, inactive: no colour, so colour stays meaningful
 */
export type Tone = "neutral" | "success" | "warning" | "danger" | "info";

export const statusTones = {
  /** Order request status (lib/staff-client requestLabels). */
  request: { new: "info", in_progress: "warning", cancelled: "danger" },
  sale: { sold: "success", not_sold: "neutral" },
  delivery: { delivered: "success", in_transit: "warning", not_delivered: "neutral" },
  /** The single status shown for a whole order (app/staff/orders/[id]). */
  order: { new: "warning", accepted: "warning", sold: "info", delivered: "success", installment: "info", closed: "success", cancelled: "danger" },
  /** An instalment month or a payment line. */
  installment: { paid: "success", overdue: "danger", pending: "neutral", waiting: "neutral" },
  contract: { active: "info", settled: "success" },
  /** Cashbook or receipt record. */
  record: { posted: "success", reversed: "danger" },
  stock: { in_stock: "success", out_of_stock: "warning", inactive: "neutral" },
  publish: { published: "success", draft: "neutral" },
  signIn: { linked: "success", pending: "warning", none: "neutral" },
  review: { open: "warning", resolved: "success" },
  step: { done: "success", current: "info", open: "neutral", blocked: "neutral" },
  /** Customer payment rating (lib/customer-rating). */
  rating: { "A+": "success", A: "info", B: "neutral", C: "warning", D: "danger" },
  /** A required document or prerequisite: present or still needed. */
  requirement: { ready: "success", missing: "warning" },
  capitalReturn: { posted: "success", unposted: "warning" },
  homeSlot: { auto: "neutral", chosen: "success" },
} as const satisfies Record<string, Record<string, Tone>>;

export type StatusDomain = keyof typeof statusTones;
export type StatusOf<D extends StatusDomain> = keyof (typeof statusTones)[D] & string;

/** The tone for a status. Unknown statuses fall back to neutral rather than guessing a colour. */
export function toneFor<D extends StatusDomain>(domain: D, status: StatusOf<D> | (string & {}) | null | undefined): Tone {
  if (status == null) return "neutral";
  const map = statusTones[domain] as Record<string, Tone>;
  return map[status] ?? "neutral";
}
