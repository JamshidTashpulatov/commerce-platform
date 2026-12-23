"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SearchIcon, UserPlusIcon } from "lucide-react";
import { toast } from "sonner";
import { CustomerRatingCard, RatingBadge, type RatedCustomer } from "./customer-rating";
import { AddCustomerPhone, phoneAllowed, phoneEmpty, phoneLabel } from "./customer-phone";
import { ErrorState, InlineError, LoadingBlock, Notice, Section, StatusBadge, SubmitButton, TextField, errorText } from "./kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { staffFetch } from "@/lib/staff-client";
import { toneFor } from "@/lib/ui/status-tone";

type Customer = { id: string; name: string; phone_masked: string | null; has_passport: boolean };
const passportOk = (v: string) => /^[A-Z0-9]{6,20}$/.test(v);
const looksLikePhone = (v: string) => v.replace(/[^0-9]/g, "").length >= 7 && !/[a-zа-яёўқғҳ]/i.test(v);
export const customersOffText = "Mijozlar moduli o‘chirilgan. Uni administrator serverda yoqishi kerak.";

function CustomerCard({ customer }: { customer: Customer }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
      <div>
        <dt className="text-muted-foreground">Ism</dt>
        <dd className="font-medium">{customer.name}</dd>
      </div>
      <div>
        <dt className="text-muted-foreground">Telefon</dt>
        <dd className="font-medium tabular-nums">{phoneLabel(customer.phone_masked)}</dd>
      </div>
      <div>
        <dt className="text-muted-foreground">Pasport</dt>
        <dd>
          <StatusBadge tone={toneFor("requirement", customer.has_passport ? "ready" : "missing")}>{customer.has_passport ? "Kiritilgan" : "Kiritilmagan"}</StatusBadge>
        </dd>
      </div>
    </dl>
  );
}

/**
 * The buyer of an order: find by phone or name, or create in place, and link. Used as a step of a new
 * order, on the order page and inside the schedule dialog, so a missing buyer or passport is never a dead end.
 * `passportRequired`: the sale is an instalment, where the schedule needs the passport.
 */
export function OrderCustomer({ endpoint, cancelled, onLinked, plain, websiteContact, passportRequired }: { plain?: boolean; websiteContact?: { name: string; phone: string; existing: boolean } | null; endpoint: string; cancelled: boolean; onLinked: () => void; passportRequired?: boolean }) {
  const url = endpoint + "/customer";
  const [linked, setLinked] = useState<Customer | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<RatedCustomer[] | null>(null);
  const [found, setFound] = useState<Customer | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("+998");
  const [passport, setPassport] = useState("");
  const [sitePassport, setSitePassport] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const all = useRef<RatedCustomer[] | null>(null);
  const pending = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const d = await staffFetch<{ customer: Customer | null; enabled?: boolean }>(url);
      setLinked(d.customer);
      setEnabled(d.enabled !== false);
    } catch (e) {
      setLoadError(errorText(e, "Mijozni yuklab bo‘lmadi"));
    } finally {
      setLoading(false);
    }
  }, [url]);
  useEffect(() => {
    void load();
  }, [load]);

  async function run(action: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(errorText(e, "Amal bajarilmadi"));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  const attach = (customer: Customer) =>
    run(async () => {
      await staffFetch(url, "PUT", { customerId: customer.id });
      toast.success("Xaridor buyurtmaga biriktirildi.");
      setFound(null);
      setMatches(null);
      setCreating(false);
      await load();
      onLinked();
    });
  const search = () =>
    run(async () => {
      const q = query.trim();
      setFound(null);
      setMatches(null);
      setCreating(false);
      if (looksLikePhone(q)) {
        const d = await staffFetch<{ customer: Customer | null }>("/api/admin/customers", "POST", { action: "find", phone: q });
        if (d.customer) setFound(d.customer);
        else {
          // Not found by phone: the form to create this buyer opens with the number filled in.
          setPhone(q.startsWith("+") ? q : "+" + q.replace(/[^0-9]/g, ""));
          setCreating(true);
        }
        return;
      }
      // Names are stored encrypted, so they are matched here against the list the staff may already see.
      all.current ??= (await staffFetch<{ customers: RatedCustomer[] }>("/api/admin/customers/ratings")).customers;
      setMatches(all.current.filter(c => c.name.toLowerCase().includes(q.toLowerCase())).slice(0, 8));
    });
  // Creating a buyer links them to the order in the same step.
  const create = () =>
    run(async () => {
      const d = await staffFetch<{ customer: Customer }>("/api/admin/customers", "POST", { action: "create", phone: phoneEmpty(phone) ? "" : phone, name, passport });
      all.current = null;
      await staffFetch(url, "PUT", { customerId: d.customer.id });
      toast.success("Xaridor yaratildi va buyurtmaga biriktirildi.");
      setCreating(false);
      setName("");
      setPassport("");
      setPhone("+998");
      await load();
      onLinked();
    });
  const linkWebsite = () =>
    run(async () => {
      await staffFetch(endpoint + "/website", "POST", { action: "linkCustomer", ...(websiteContact?.existing ? {} : { passport: sitePassport }) });
      toast.success("Xaridor buyurtmaga biriktirildi.");
      await load();
      onLinked();
    });
  const addPassport = () =>
    linked &&
    run(async () => {
      await staffFetch("/api/admin/customers", "POST", { action: "passport", customerId: linked.id, passport });
      toast.success("Pasport ma’lumoti saqlandi.");
      setPassport("");
      await load();
      onLinked();
    });
  const passportHint = passportRequired ? "Nasiya uchun shart." : "Ixtiyoriy. Nasiya uchun kerak bo‘ladi.";

  return (
    <Section plain={plain} title="Xaridor">
      {loading ? (
        <LoadingBlock rows={2} label="Xaridor yuklanmoqda" />
      ) : loadError ? (
        <ErrorState message={loadError} onRetry={() => void load()} />
      ) : !enabled ? (
        <Notice>{customersOffText}</Notice>
      ) : linked ? (
        <>
          <CustomerCard customer={linked} />
          {!linked.phone_masked && (
            <AddCustomerPhone
              customerId={linked.id}
              onSaved={() => {
                void load();
                onLinked();
              }}
            />
          )}
          {!linked.has_passport && (
            <form
              className="flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-end"
              onSubmit={e => {
                e.preventDefault();
                void addPassport();
              }}
            >
              <TextField label="Pasport yoki ID raqami" description={passportHint} className="sm:max-w-xs">
                {id => <Input id={id} name="passport" value={passport} autoComplete="off" maxLength={20} disabled={busy} onChange={e => setPassport(e.target.value.toUpperCase().replace(/\s/g, ""))} />}
              </TextField>
              <SubmitButton variant={passportRequired ? "default" : "outline"} busy={busy} disabled={!passportOk(passport)} className="sm:mb-7">
                Pasportni saqlash
              </SubmitButton>
            </form>
          )}
          <InlineError message={error} />
          <CustomerRatingCard customerId={linked.id} warn />
        </>
      ) : cancelled ? (
        <Notice>Buyurtma bekor qilingan. Xaridor biriktirilmaydi.</Notice>
      ) : (
        <>
          {websiteContact && (
            <div className="flex flex-col gap-3 rounded-lg border p-3">
              <p className="text-sm">
                <span className="text-muted-foreground">Saytda qoldirilgan kontakt: </span>
                <span className="font-medium">{websiteContact.name}</span>, <span className="tabular-nums">{websiteContact.phone}</span>
              </p>
              {!websiteContact.existing && (
                <TextField label="Pasport yoki ID raqami" description={passportHint} className="sm:max-w-xs">
                  {id => <Input id={id} name="sitePassport" value={sitePassport} autoComplete="off" maxLength={20} disabled={busy} onChange={e => setSitePassport(e.target.value.toUpperCase().replace(/\s/g, ""))} />}
                </TextField>
              )}
              <Button type="button" className="self-start" disabled={busy || (!!sitePassport && !passportOk(sitePassport)) || (!!passportRequired && !websiteContact.existing && !passportOk(sitePassport))} onClick={() => void linkWebsite()}>
                {websiteContact.existing ? "Shu raqamli xaridorni biriktirish" : "Shu kontaktdan xaridor yaratib biriktirish"}
              </Button>
            </div>
          )}
          <form
            className="flex flex-col gap-3 sm:flex-row sm:items-end"
            onSubmit={e => {
              e.preventDefault();
              void search();
            }}
          >
            <TextField label="Xaridorni topish" className="sm:max-w-sm sm:flex-1">
              {id => (
                <div className="relative">
                  <SearchIcon aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input id={id} name="customer-search" type="search" autoComplete="off" className="pl-8" placeholder="Telefon yoki ism" maxLength={120} value={query} disabled={busy} onChange={e => setQuery(e.target.value)} />
                </div>
              )}
            </TextField>
            <SubmitButton variant="outline" busy={busy && !creating && !found} disabled={query.trim().length < 2}>
              Qidirish
            </SubmitButton>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setCreating(true);
                setFound(null);
                setMatches(null);
                setError("");
              }}
            >
              <UserPlusIcon data-icon="inline-start" />
              Yangi xaridor
            </Button>
          </form>
          <InlineError message={error} />
          {found && (
            <div className="flex flex-col gap-3 rounded-lg border p-3">
              <CustomerCard customer={found} />
              <CustomerRatingCard bare customerId={found.id} warn />
              <Button type="button" className="self-start" disabled={busy} onClick={() => void attach(found)}>
                Shu xaridorni biriktirish
              </Button>
            </div>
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
                    <Button type="button" variant="secondary" disabled={busy} aria-label={`${c.name}: biriktirish`} onClick={() => void attach(c)}>
                      Biriktirish
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Bu ism bilan xaridor topilmadi. Telefon bo‘yicha qidiring yoki yangi xaridor yarating.</p>
            ))}
          {creating && (
            <form
              className="flex flex-col gap-4 rounded-lg border p-3"
              onSubmit={e => {
                e.preventDefault();
                void create();
              }}
            >
              <h3 className="text-sm font-medium">Yangi xaridor</h3>
              <div className="grid gap-4 sm:grid-cols-3">
                <TextField label="Ism va familiya">{id => <Input id={id} name="name" value={name} autoComplete="off" maxLength={120} required disabled={busy} onChange={e => setName(e.target.value)} />}</TextField>
                <TextField label="Telefon" description="Ixtiyoriy. Keyin ham qo‘shish mumkin.">{id => <Input id={id} name="phone" type="tel" inputMode="tel" autoComplete="off" placeholder="+998 90 123 45 67" maxLength={32} value={phone} disabled={busy} onChange={e => setPhone(e.target.value)} />}</TextField>
                <TextField label="Pasport yoki ID raqami" description={passportHint}>
                  {id => <Input id={id} name="passport" value={passport} autoComplete="off" maxLength={20} required={passportRequired} disabled={busy} onChange={e => setPassport(e.target.value.toUpperCase().replace(/\s/g, ""))} />}
                </TextField>
              </div>
              <SubmitButton busy={busy} disabled={name.trim().length < 2 || !phoneAllowed(phone) || (passportRequired ? !passportOk(passport) : !!passport && !passportOk(passport))} className="self-start">
                Yaratish va biriktirish
              </SubmitButton>
            </form>
          )}
        </>
      )}
    </Section>
  );
}
