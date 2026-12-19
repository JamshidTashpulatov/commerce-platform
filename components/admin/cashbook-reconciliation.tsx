"use client";

import { useState } from "react";
import { Money } from "./kit";
import { Input } from "@/components/ui/input";

type Props = { opening: string; groups: { kind: string; amount_uzs: string }[] };

/**
 * Compare the period with a source document. Entries stay on this screen only, nothing is saved.
 * Difference = source amount minus the system amount; zero shows a quiet tick, anything else in danger.
 */
export function CashbookReconciliation({ opening, groups }: Props) {
  const [expected, setExpected] = useState<Record<string, string>>({});
  const amounts = new Map(groups.map(g => [g.kind, g.amount_uzs]));
  const checks: [string, string, string][] = [
    ["opening", "Davr boshidagi qoldiq", opening],
    ["cash", "To‘liq to‘lovlar", amounts.get("cash_sale_receipt") ?? "0"],
    ["initial", "Boshlang‘ich to‘lovlar", amounts.get("initial_receipt") ?? "0"],
    ["monthly", "Oylik tushumlar", amounts.get("monthly_receipt") ?? "0"],
    ["reversals", "Bekor qilingan tushumlar", String(-BigInt(amounts.get("manual_receipt_reversal") ?? 0) - BigInt(amounts.get("monthly_receipt_reversal") ?? 0))],
  ];
  return (
    <div className="flex flex-col">
      <div className="hidden grid-cols-[minmax(0,1fr)_8rem_10rem_8rem] gap-3 border-b pb-2 text-xs font-medium text-muted-foreground sm:grid">
        <span>Ko‘rsatkich</span>
        <span className="text-right">Tizimda</span>
        <span>Manbada</span>
        <span className="text-right">Farq</span>
      </div>
      <ul className="flex flex-col divide-y">
        {checks.map(([key, label, amount]) => {
          const value = expected[key] ?? "";
          const ready = value !== "" && value !== "-";
          const diff = ready ? BigInt(value) - BigInt(amount) : null;
          return (
            <li key={key} className="grid grid-cols-2 items-center gap-x-3 gap-y-1.5 py-2.5 text-sm sm:grid-cols-[minmax(0,1fr)_8rem_10rem_8rem]">
              <span className="col-span-2 font-medium sm:col-span-1">{label}</span>
              <span className="text-muted-foreground sm:text-right sm:text-foreground">
                <span className="sm:hidden">Tizimda </span>
                <Money value={amount} />
              </span>
              <span className="text-right sm:order-last">
                <span className="text-muted-foreground sm:hidden">Farq </span>
                {diff === null ? <span className="text-muted-foreground">—</span> : <Money value={diff} className={diff === BigInt(0) ? "text-success-foreground" : "font-medium text-danger-foreground"} />}
              </span>
              <Input
                name={"expected-" + key}
                inputMode="text"
                aria-label={label + " — manbadagi summa"}
                className="col-span-2 tabular-nums sm:col-span-1"
                maxLength={32}
                placeholder="Manbadagi summa"
                value={value}
                onChange={e => {
                  const next = e.target.value;
                  if (/^-?\d*$/.test(next)) setExpected(v => ({ ...v, [key]: next }));
                }}
              />
            </li>
          );
        })}
      </ul>
    </div>
  );
}
