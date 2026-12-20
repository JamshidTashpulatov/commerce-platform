"use client";

import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SPEC_LIMITS, type SpecSection } from "@/lib/product-content";

// Specifications as titled sections of "label — value" rows. Rows and sections carry keys only
// while editing; what is saved is the plain list (see specsOut).
export type SpecRowDraft = { key: string; label: string; value: string };
export type SpecSectionDraft = { key: string; title: string; rows: SpecRowDraft[] };

const uid = () => crypto.randomUUID();
export const specsIn = (specs: SpecSection[]): SpecSectionDraft[] => specs.map(s => ({ key: uid(), title: s.title, rows: s.rows.map(r => ({ key: uid(), ...r })) }));
export const specsOut = (draft: SpecSectionDraft[]): SpecSection[] =>
  draft.map(s => ({ title: s.title.trim(), rows: s.rows.map(r => ({ label: r.label.trim(), value: r.value.trim() })).filter(r => r.label || r.value) })).filter(s => s.rows.length);
/** A row with only one of its two halves filled cannot be saved. */
export const specsProblem = (draft: SpecSectionDraft[]) => draft.some(s => s.rows.some(r => !!r.label.trim() !== !!r.value.trim()));

const blankRow = (): SpecRowDraft => ({ key: uid(), label: "", value: "" });

export function SpecsEditor({ value, onChange, disabled }: { value: SpecSectionDraft[]; onChange: (v: SpecSectionDraft[]) => void; disabled?: boolean }) {
  const section = (key: string, patch: Partial<SpecSectionDraft>) => onChange(value.map(s => (s.key === key ? { ...s, ...patch } : s)));
  const row = (s: SpecSectionDraft, key: string, patch: Partial<SpecRowDraft>) => section(s.key, { rows: s.rows.map(r => (r.key === key ? { ...r, ...patch } : r)) });
  const move = (i: number, by: number) => {
    const next = [...value];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    onChange(next);
  };

  return (
    <div className="flex flex-col gap-4">
      {value.map((s, i) => (
        <fieldset key={s.key} className="flex flex-col gap-2 rounded-xl border p-3">
          <legend className="sr-only">{s.title || `Bo‘lim ${i + 1}`}</legend>
          <div className="flex items-center gap-2">
            <Input aria-label="Bo‘lim nomi" placeholder="Bo‘lim nomi, masalan: Ekran" className="font-medium" maxLength={SPEC_LIMITS.title} value={s.title} disabled={disabled} onChange={e => section(s.key, { title: e.target.value })} />
            <Button type="button" variant="ghost" size="icon" aria-label="Bo‘limni yuqoriga" disabled={disabled || i === 0} onClick={() => move(i, -1)}>
              <ArrowUpIcon />
            </Button>
            <Button type="button" variant="ghost" size="icon" aria-label="Bo‘limni pastga" disabled={disabled || i === value.length - 1} onClick={() => move(i, 1)}>
              <ArrowDownIcon />
            </Button>
            <Button type="button" variant="ghost" size="icon" aria-label="Bo‘limni o‘chirish" disabled={disabled} onClick={() => onChange(value.filter(x => x.key !== s.key))}>
              <Trash2Icon />
            </Button>
          </div>
          <div className="flex flex-col gap-1.5">
            {s.rows.map(r => {
              const half = !!r.label.trim() !== !!r.value.trim();
              return (
                <div key={r.key} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] items-start gap-2">
                  <Input aria-label="Xususiyat" placeholder="Masalan: Diagonal" maxLength={SPEC_LIMITS.label} value={r.label} disabled={disabled} aria-invalid={half && !r.label.trim() ? true : undefined} onChange={e => row(s, r.key, { label: e.target.value })} />
                  <Input aria-label="Qiymat" placeholder="Masalan: 6,3 dyuym" maxLength={SPEC_LIMITS.value} value={r.value} disabled={disabled} aria-invalid={half && !r.value.trim() ? true : undefined} onChange={e => row(s, r.key, { value: e.target.value })} />
                  <Button type="button" variant="ghost" size="icon" aria-label="Qatorni o‘chirish" disabled={disabled} onClick={() => section(s.key, { rows: s.rows.length > 1 ? s.rows.filter(x => x.key !== r.key) : [blankRow()] })}>
                    <Trash2Icon />
                  </Button>
                </div>
              );
            })}
          </div>
          <Button type="button" variant="ghost" size="sm" className="self-start" disabled={disabled || s.rows.length >= SPEC_LIMITS.rows} onClick={() => section(s.key, { rows: [...s.rows, blankRow()] })}>
            <PlusIcon data-icon="inline-start" />
            Qator
          </Button>
        </fieldset>
      ))}
      <Button type="button" variant="outline" className="self-start" disabled={disabled || value.length >= SPEC_LIMITS.sections} onClick={() => onChange([...value, { key: uid(), title: "", rows: [blankRow(), blankRow()] }])}>
        <PlusIcon data-icon="inline-start" />
        {value.length ? "Yana bo‘lim" : "Bo‘lim qo‘shish"}
      </Button>
    </div>
  );
}
