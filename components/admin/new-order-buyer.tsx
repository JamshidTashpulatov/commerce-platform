"use client";

import { useRef, useState } from "react";
import { SearchIcon, UserPlusIcon } from "lucide-react";
import { CustomerRatingCard, RatingBadge, type RatedCustomer } from "./customer-rating";
import { phoneLabel } from "./customer-phone";
import { InlineError, StatusBadge, TextField, errorText } from "./kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { staffFetch } from "@/lib/staff-client";
import { toneFor } from "@/lib/ui/status-tone";

export type BuyerRecord = { id: string; name: string; phone_masked: string | null; relation?: string | null; has_passport: boolean };
/** The buyer chosen in the new-order form. Nothing is saved until the order is created. */
export type Buyer = { kind: "existing"; customer: BuyerRecord } | { kind: "new"; name: string; phone: string; relation: string; passport: string } | null;

export const passportOk = (v: string) => /^[A-Z0-9]{6,20}$/.test(v);
const phoneDigits = (v: string) => v.replace(/[^0-9]/g, "").length;
const looksLikePhone = (v: string) => phoneDigits(v) >= 7 && !/[a-zа-яёўқғҳ]/i.test(v);
const upper = (v: string) => v.toUpperCase().replace(/\s/g, "");

/**
 * Pick the buyer of a new order: find by phone or name, or fill in a new one. The parent keeps the
 * choice; the stepper unmounts this between steps, so only the search itself is local.
 */
export function BuyerPicker({ value, onChange, disabled }: { value: Buyer; onChange: (buyer: Buyer) => void; disabled?: boolean }) {
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<RatedCustomer[] | null>(null);
  const [found, setFound] = useState<BuyerRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const all = useRef<RatedCustomer[] | null>(null);

  async function search() {
    const q = query.trim();
    if (busy || q.length < 2) return;
    setBusy(true);
    setError("");
    setFound(null);
    setMatches(null);
    try {
      if (looksLikePhone(q)) {
        const d = await staffFetch<{ customer: BuyerRecord | null }>("/api/admin/customers", "POST", { action: "find", phone: q });
        if (d.customer) setFound(d.customer);
        // Not found by phone: the new-buyer fields open with the number filled in.
        else onChange({ kind: "new", name: "", phone: q.startsWith("+") ? q : "+" + q.replace(/[^0-9]/g, ""), relation: "", passport: "" });
        return;
      }
      // Names are stored encrypted, so they are matched here against the list the staff may already see.
      all.current ??= (await staffFetch<{ customers: RatedCustomer[] }>("/api/admin/customers/ratings")).customers;
      setMatches(all.current.filter(c => c.name.toLowerCase().includes(q.toLowerCase())).slice(0, 8));
    } catch (e) {
      setError(errorText(e, "Qidirib bo‘lmadi"));
    } finally {
      setBusy(false);
    }
  }

  const pick = (customer: BuyerRecord) => {
    setFound(null);
    setMatches(null);
    setQuery("");
    onChange({ kind: "existing", customer });
  };

  if (value?.kind === "existing") {
    const c = value.customer;
    return (
      <div className="flex flex-col gap-3 rounded-lg border p-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <dl className="grid flex-1 grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-muted-foreground">Ism</dt>
              <dd className="font-medium">{c.name}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Telefon</dt>
              <dd className="font-medium tabular-nums">{phoneLabel(c.phone_masked)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Pasport</dt>
              <dd>
                <StatusBadge tone={toneFor("requirement", c.has_passport ? "ready" : "missing")}>{c.has_passport ? "Kiritilgan" : "Kiritilmagan"}</StatusBadge>
              </dd>
            </div>
          </dl>
          <Button type="button" variant="ghost" disabled={disabled} onClick={() => onChange(null)}>
            Boshqa xaridor
          </Button>
        </div>
        <CustomerRatingCard bare customerId={c.id} warn />
      </div>
    );
  }

  if (value?.kind === "new") {
    const set = (patch: Partial<{ name: string; phone: string; relation: string; passport: string }>) => onChange({ ...value, ...patch });
    return (
      <div className="flex flex-col gap-4 rounded-lg border p-3">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-medium">Yangi xaridor</h3>
          <Button type="button" variant="ghost" disabled={disabled} onClick={() => onChange(null)}>
            Bekor qilish
          </Button>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Ism va familiya">{id => <Input id={id} name="name" value={value.name} autoComplete="off" maxLength={120} disabled={disabled} onChange={e => set({ name: e.target.value })} />}</TextField>
          <TextField label="Telefon" description="Ixtiyoriy. Keyin ham qo‘shish mumkin.">{id => <Input id={id} name="phone" type="tel" inputMode="tel" autoComplete="off" placeholder="+998 90 123 45 67" maxLength={32} value={value.phone} disabled={disabled} onChange={e => set({ phone: e.target.value })} />}</TextField>
          <TextField label="Pasport yoki ID" description="Nasiya uchun kerak." error={value.passport && !passportOk(value.passport) ? "6–20 ta harf va raqam." : undefined}>
            {id => <Input id={id} name="passport" value={value.passport} autoComplete="off" maxLength={20} disabled={disabled} onChange={e => set({ passport: upper(e.target.value) })} />}
          </TextField>
          <TextField label="Aloqasi" description="Ixtiyoriy. Masalan, «Izzatning tanishi».">
            {id => <Input id={id} name="relation" value={value.relation} autoComplete="off" maxLength={120} disabled={disabled} onChange={e => set({ relation: e.target.value })} />}
          </TextField>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <TextField label="Xaridorni topish" className="sm:max-w-sm sm:flex-1">
          {id => (
            <div className="relative">
              <SearchIcon aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id={id}
                name="customer-search"
                type="search"
                autoComplete="off"
                className="pl-8"
                placeholder="Telefon yoki ism"
                maxLength={120}
                value={query}
                disabled={busy || disabled}
                onChange={e => setQuery(e.target.value)}
                // Enter searches here instead of moving the whole form to the next step.
                onKeyDown={e => {
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  void search();
                }}
              />
            </div>
          )}
        </TextField>
        <Button type="button" variant="outline" disabled={busy || disabled || query.trim().length < 2} onClick={() => void search()}>
          {busy && <Spinner data-icon="inline-start" />}
          Qidirish
        </Button>
        <Button type="button" variant="outline" disabled={busy || disabled} onClick={() => onChange({ kind: "new", name: "", phone: "+998", relation: "", passport: "" })}>
          <UserPlusIcon data-icon="inline-start" />
          Yangi xaridor
        </Button>
      </div>
      <InlineError message={error} />
      {found && (
        <ul className="flex flex-col divide-y rounded-lg border" aria-label="Topilgan xaridor">
          <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
            <div className="min-w-40 flex-1 text-sm">
              <span className="block font-medium">{found.name}</span>
              <span className="block text-muted-foreground tabular-nums">
                {phoneLabel(found.phone_masked)} · pasport {found.has_passport ? "bor" : "yo‘q"}
              </span>
            </div>
            <Button type="button" variant="secondary" onClick={() => pick(found)}>
              Tanlash
            </Button>
          </li>
        </ul>
      )}
      {matches &&
        (matches.length ? (
          <ul className="flex flex-col divide-y rounded-lg border" aria-label="Topilgan xaridorlar">
            {matches.map(c => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
                <div className="min-w-40 flex-1 text-sm">
                  <span className="block font-medium">{c.name}</span>
                  <span className="block text-muted-foreground tabular-nums">
                    {phoneLabel(c.phone_masked)} · pasport {c.has_passport ? "bor" : "yo‘q"}
                  </span>
                </div>
                <RatingBadge rating={c.rating} />
                <Button type="button" variant="secondary" aria-label={`${c.name}: tanlash`} onClick={() => pick(c)}>
                  Tanlash
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Bu ism bilan xaridor topilmadi. Telefon bo‘yicha qidiring yoki yangi xaridor qo‘shing.</p>
        ))}
    </div>
  );
}
