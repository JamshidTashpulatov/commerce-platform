"use client";

import { useState } from "react";
import { toast } from "sonner";
import { InlineError, SubmitButton, TextField, errorText } from "./kit";
import { Input } from "@/components/ui/input";
import { staffFetch } from "@/lib/staff-client";

/** The masked phone, or a plain note for a customer saved without one. */
export const phoneLabel = (masked: string | null) => masked ?? "Telefon kiritilmagan";
const digits = (v: string) => v.replace(/[^0-9]/g, "").length;
/** The field starts with the country code; alone it means no phone was given. */
export const phoneEmpty = (v: string) => digits(v) <= 3;
/** Left empty, or long enough to be a number. The server checks the format. */
export const phoneAllowed = (v: string) => phoneEmpty(v) || digits(v) >= 9;

/** Adds the phone of a customer who has none. A saved phone is not changed here. */
export function AddCustomerPhone({ customerId, onSaved }: { customerId: string; onSaved: (phoneMasked: string) => void }) {
  const [phone, setPhone] = useState("+998");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const d = await staffFetch<{ customer: { phone_masked: string } }>("/api/admin/customers", "POST", { action: "phone", customerId, phone });
      toast.success("Telefon raqami saqlandi.");
      onSaved(d.customer.phone_masked);
    } catch (e) {
      setError(errorText(e, "Telefon raqamini saqlab bo‘lmadi"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="flex flex-col gap-3 rounded-lg border p-3"
      onSubmit={e => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <TextField label="Telefon raqami" className="sm:max-w-xs sm:flex-1">
          {id => <Input id={id} name="phone" type="tel" inputMode="tel" autoComplete="off" placeholder="+998 90 123 45 67" maxLength={32} value={phone} disabled={busy} onChange={e => setPhone(e.target.value)} />}
        </TextField>
        <SubmitButton variant="outline" busy={busy} disabled={phoneEmpty(phone) || !phoneAllowed(phone)}>
          Telefonni saqlash
        </SubmitButton>
      </div>
      <InlineError message={error} />
    </form>
  );
}
