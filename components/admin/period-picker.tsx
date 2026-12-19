"use client";

import { useState } from "react";
import { Segmented } from "./choice";
import { TextField, tashkentToday } from "./kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export type Period = { from: string; to: string };
export type PeriodPreset = "month" | "last-month" | "year" | "custom";

/** The period a preset stands for, in Tashkent calendar days (YYYY-MM-DD). */
export function presetPeriod(preset: Exclude<PeriodPreset, "custom">, today = tashkentToday()): Period {
  const [y, m] = today.split("-").map(Number);
  if (preset === "year") return { from: `${y}-01-01`, to: today };
  if (preset === "month") return { from: today.slice(0, 7) + "-01", to: today };
  const py = m === 1 ? y - 1 : y;
  const pm = m === 1 ? 12 : m - 1;
  const last = new Date(Date.UTC(py, pm, 0)).getUTCDate();
  const mm = String(pm).padStart(2, "0");
  return { from: `${py}-${mm}-01`, to: `${py}-${mm}-${String(last).padStart(2, "0")}` };
}

const options: { value: PeriodPreset; label: string }[] = [
  { value: "month", label: "Bu oy" },
  { value: "last-month", label: "O‘tgan oy" },
  { value: "year", label: "Bu yil" },
  { value: "custom", label: "Boshqa" },
];

/**
 * Report period: three one-tap presets (applied at once) and "Boshqa" for an exact range, which
 * opens two date fields and a Show button. Replaces the always-visible date pair + submit button.
 */
export function PeriodPicker({ initial, value, onChange, busy, className }: { initial: PeriodPreset; value: Period; onChange: (period: Period) => void; busy?: boolean; className?: string }) {
  const [preset, setPreset] = useState<PeriodPreset>(initial);
  const [from, setFrom] = useState(value.from);
  const [to, setTo] = useState(value.to);
  const valid = !!from && !!to && from <= to;
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <Segmented
        name="period"
        aria-label="Hisobot davri"
        className="sm:w-auto sm:max-w-md [&>label]:px-1.5 sm:[&>label]:px-3"
        value={preset}
        options={options}
        onValueChange={v => {
          const next = v as PeriodPreset;
          setPreset(next);
          if (next === "custom") return;
          const p = presetPeriod(next);
          setFrom(p.from);
          setTo(p.to);
          onChange(p);
        }}
      />
      {preset === "custom" && (
        <form
          className="grid grid-cols-2 items-end gap-3 sm:flex"
          onSubmit={e => {
            e.preventDefault();
            if (valid) onChange({ from, to });
          }}
        >
          <TextField label="Boshlanish" className="sm:w-44">
            {id => <Input id={id} name="from" type="date" required value={from} onChange={e => setFrom(e.target.value)} />}
          </TextField>
          <TextField label="Tugash" className="sm:w-44">
            {id => <Input id={id} name="to" type="date" required min={from || undefined} value={to} onChange={e => setTo(e.target.value)} />}
          </TextField>
          <Button type="submit" variant="outline" disabled={!valid || busy} className="col-span-2 sm:col-span-1">
            Ko‘rsatish
          </Button>
        </form>
      )}
    </div>
  );
}
