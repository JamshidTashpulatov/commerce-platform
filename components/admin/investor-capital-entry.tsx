"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { Choice, Segmented } from "./choice";
import { InlineError, Money, MoneyInput, SummaryList, SubmitButton, TextField, errorText, isAmount } from "./kit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { staffFetch } from "@/lib/staff-client";

export type CapitalInvestor = { account_id: string; name: string; available: string };
export const capitalLabels: Record<string, string> = { contribution: "Kapital kiritilishi", withdrawal: "Kapital qaytarilishi", distribution: "Foyda taqsimoti qaydi" };
const typeOptions = [
  { value: "contribution", label: "Kiritish" },
  { value: "withdrawal", label: "Qaytarish" },
  { value: "distribution", label: "Foyda qaydi" },
];

/**
 * Record a capital event in two short steps: what (investor, operation, amount), then a review
 * with the one Save button. Same request as before: one idempotency key per distinct entry, so a
 * double click or a retry after a network error never records it twice.
 */
export function CapitalEntryDialog({ open, onOpenChange, investors, investorId, onSaved }: { open: boolean; onOpenChange: (open: boolean) => void; investors: CapitalInvestor[]; /** Fixed investor (investor page): the picker is hidden. */ investorId?: string; onSaved: () => void | Promise<void> }) {
  const [id, setId] = useState(investorId ?? "");
  const [type, setType] = useState("contribution");
  const [amount, setAmount] = useState("");
  const [step, setStep] = useState<"form" | "review">("form");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const key = useRef("");
  const pending = useRef(false);

  const selected = investors.find(i => i.account_id === (investorId ?? id));
  const overAvailable = !!selected && type === "withdrawal" && isAmount(amount) && BigInt(amount) > BigInt(selected.available);
  const valid = !!selected && isAmount(amount) && !overAvailable && !busy;
  const touch = () => {
    key.current = "";
  };
  function close(next: boolean) {
    if (busy) return;
    onOpenChange(next);
    if (!next) {
      setStep("form");
      setError("");
    }
  }

  async function post() {
    if (!valid || !selected || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      key.current ||= crypto.randomUUID();
      await staffFetch("/api/admin/investors", "POST", { accountId: selected.account_id, type, amount, key: key.current });
      key.current = "";
      setAmount("");
      setStep("form");
      onOpenChange(false);
      toast.success("Kapital qaydi saqlandi.");
      await onSaved();
    } catch (e) {
      setStep("form");
      setError(errorText(e, "Saqlash imkoni bo‘lmadi"));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{step === "form" ? "Kapital qaydi" : "Qaydni tekshiring"}</DialogTitle>
          <DialogDescription>{step === "form" ? "Tizimdan tashqarida bajarilgan operatsiya qayd etiladi, pul o‘tkazilmaydi." : "Qayd investor portfeli va kassa hisobotida ko‘rinadi. Saqlangan qaydni o‘zgartirib bo‘lmaydi."}</DialogDescription>
        </DialogHeader>
        {step === "form" ? (
          <form
            id="capital-entry"
            className="grid gap-4"
            onSubmit={e => {
              e.preventDefault();
              if (valid) setStep("review");
            }}
          >
            {!investorId && (
              <TextField label="Investor">
                {fieldId => (
                  <Choice
                    id={fieldId}
                    name="accountId"
                    value={id}
                    placeholder="Investorni tanlang"
                    onValueChange={v => {
                      setId(v);
                      touch();
                    }}
                    options={investors.map(i => ({ value: i.account_id, label: i.name }))}
                  />
                )}
              </TextField>
            )}
            <div className="grid gap-2">
              <span id="capital-type-label" className="text-sm font-medium">
                Operatsiya
              </span>
              <Segmented
                name="type"
                aria-labelledby="capital-type-label"
                value={type}
                options={typeOptions}
                onValueChange={v => {
                  setType(v);
                  touch();
                }}
              />
            </div>
            <TextField
              label="Summa"
              description={
                selected ? (
                  <>
                    Bo‘sh kapital: <Money value={selected.available} />
                  </>
                ) : undefined
              }
              error={overAvailable ? "Bo‘sh kapitaldan ko‘p qaytarib bo‘lmaydi." : undefined}
            >
              {fieldId => (
                <MoneyInput
                  id={fieldId}
                  name="amount"
                  value={amount}
                  aria-invalid={overAvailable || undefined}
                  onChange={value => {
                    setAmount(value);
                    touch();
                  }}
                />
              )}
            </TextField>
            <InlineError message={error} />
          </form>
        ) : (
          <SummaryList
            rows={[
              ["Investor", selected?.name ?? "—"],
              ["Operatsiya", capitalLabels[type]],
              ["Summa", <Money key="a" value={amount || "0"} />],
            ]}
          />
        )}
        <DialogFooter>
          {step === "form" ? (
            <>
              <Button type="button" variant="outline" onClick={() => close(false)}>
                Bekor qilish
              </Button>
              <SubmitButton form="capital-entry" disabled={!valid}>
                Davom etish
              </SubmitButton>
            </>
          ) : (
            <>
              <Button type="button" variant="outline" disabled={busy} onClick={() => setStep("form")}>
                Ortga
              </Button>
              <Button type="button" disabled={!valid} onClick={() => void post()}>
                {busy && <Spinner data-icon="inline-start" />}
                Qaydni saqlash
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
