"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Segmented } from "@/components/admin/choice";
import { InlineError, errorText } from "@/components/admin/kit";
import { Button } from "@/components/ui/button";
import { staffFetch } from "@/lib/staff-client";

export type FundingMode = "investors" | "private";

export const fundingModeLabels: Record<FundingMode, string> = { private: "Xususiy", investors: "Investorlar" };

export const fundingModeHints: Record<FundingMode, string> = {
  private: "Buyurtmaning butun summasi Xususiy kassaga kirim bo‘ladi. Investorlar qatnashmaydi, foyda taqsimlanmaydi.",
  investors: "Tan narxi investorlar kapitalidan qoplanadi, tushumlar Kassaga kiradi va foyda odatdagidek taqsimlanadi.",
};

/** Owner/admin choice for a website order: the private cash book or the investors' pool. */
export function OrderFundingMode({ endpoint, value, onSaved }: { endpoint: string; value: FundingMode | null; onSaved: () => void }) {
  const [mode, setMode] = useState<FundingMode>(value ?? "private");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setBusy(true);
    setError("");
    try {
      await staffFetch(endpoint + "/funding", "PATCH", { mode });
      toast.success(mode === "private" ? "Buyurtma Xususiy kassaga biriktirildi." : "Buyurtma investorlar hisobiga biriktirildi.");
      onSaved();
    } catch (e) {
      setError(errorText(e, "Saqlash imkoni bo‘lmadi"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Segmented
        name="funding-mode"
        aria-label="Hisob"
        value={mode}
        onValueChange={v => setMode(v as FundingMode)}
        options={[
          { value: "private", label: fundingModeLabels.private },
          { value: "investors", label: fundingModeLabels.investors },
        ]}
        disabled={busy}
      />
      <p className="text-sm text-pretty text-muted-foreground">{fundingModeHints[mode]}</p>
      <InlineError message={error} />
      <Button type="button" disabled={busy || mode === value} onClick={() => void save()}>
        Saqlash
      </Button>
    </div>
  );
}
