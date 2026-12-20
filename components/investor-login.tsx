"use client";

import { useState, type FormEvent } from "react";
import { PasswordInput } from "@/components/admin-login";
import { InlineError, SubmitButton } from "@/components/admin/kit";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";

const digitsOf = (value: string) => value.replace(/\D/g, "").replace(/^998(?=\d{9})/, "").slice(0, 9);
const shown = (d: string) => [d.slice(0, 2), d.slice(2, 5), d.slice(5, 7), d.slice(7, 9)].filter(Boolean).join(" ");

/** Phone and the password the administrator gave; on success the page loads the investor's data. */
export function InvestorLogin({ onSignedIn }: { onSignedIn: () => void }) {
  const [digits, setDigits] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const password = new FormData(e.currentTarget).get("password");
    try {
      const res = await fetch("/api/auth/investor", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: "+998" + digits, password }) });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(typeof data?.error === "string" ? data.error : "Kirib bo‘lmadi. Qayta urinib ko‘ring.");
        return;
      }
      onSignedIn();
    } catch {
      setError("Ulanishni tekshirib, qayta urinib ko‘ring.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="mx-auto w-full max-w-sm">
      <CardHeader>
        <CardTitle>
          <h2>Investor kabinetiga kirish</h2>
        </CardTitle>
        <CardDescription>Telefon raqamingiz va administrator bergan parolni kiriting.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="investor-phone">Telefon raqam</FieldLabel>
              <InputGroup>
                <InputGroupAddon>
                  <InputGroupText>+998</InputGroupText>
                </InputGroupAddon>
                <InputGroupInput id="investor-phone" name="phone" type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="90 123 45 67" className="tabular-nums" value={shown(digits)} onChange={e => setDigits(digitsOf(e.target.value))} required disabled={busy} />
              </InputGroup>
            </Field>
            <Field>
              <FieldLabel htmlFor="investor-password">Parol</FieldLabel>
              <PasswordInput id="investor-password" name="password" autoComplete="current-password" autoCapitalize="none" spellCheck={false} maxLength={64} required disabled={busy} />
              <FieldDescription>Parolni unutsangiz, administrator yangisini beradi.</FieldDescription>
            </Field>
            <InlineError message={error} />
            <SubmitButton busy={busy} disabled={digits.length !== 9}>
              Kirish
            </SubmitButton>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}
