"use client";

import { useMemo } from "react";
import { Combobox as ComboboxPrimitive } from "@base-ui/react";
import { ChevronsUpDownIcon, SearchIcon } from "lucide-react";
import { Combobox, ComboboxCollection, ComboboxContent, ComboboxEmpty, ComboboxGroup, ComboboxItem, ComboboxLabel, ComboboxList } from "@/components/ui/combobox";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

export type ChoiceOption = { value: string; label: string; group?: string; disabled?: boolean };

/** Lists longer than this get a search field (Combobox); shorter ones a plain Select. */
export const CHOICE_SEARCH_THRESHOLD = 8;

type ChoiceProps = {
  /** Put on the trigger, so a `<label htmlFor>` (TextField) focuses and names it. */
  id?: string;
  /** Submitted with the form through a hidden input, like a native select. */
  name?: string;
  value: string;
  onValueChange: (value: string) => void;
  options: ChoiceOption[];
  /** Shown when `value` matches no option (usually ""). */
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  className?: string;
  size?: "sm" | "default" | "lg";
  /** Force or forbid the search field. Default: on when there are more than 8 options. */
  search?: boolean;
  searchPlaceholder?: string;
  emptyText?: string;
};

type Group = { label: string | null; items: ChoiceOption[] };

function groupOptions(options: ChoiceOption[]): Group[] {
  const groups: Group[] = [];
  for (const o of options) {
    const label = o.group ?? null;
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(o);
    else groups.push({ label, items: [o] });
  }
  return groups;
}

// Same field look as SelectTrigger, so both variants sit together in one form.
const triggerClass =
  "flex w-full min-w-0 items-center justify-between gap-2 rounded-lg bg-field pr-2 pl-2.5 text-left text-xs whitespace-nowrap outline-1 -outline-offset-1 outline-field-border transition-[color,box-shadow,outline-color] duration-200 outline-solid focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:ring-2 aria-invalid:ring-destructive/20 aria-invalid:outline-destructive data-[size=default]:h-8 data-[size=lg]:h-9 data-[size=sm]:h-7 data-[size=sm]:rounded-md";

/**
 * The one dropdown for the back office. Replaces native `<select>`: same value/onChange contract
 * (a string), a hidden input for `name`, full keyboard support (arrows, type-ahead, Enter, Esc).
 * Long lists switch to a searchable Combobox automatically.
 */
export function Choice({ id, name, value, onValueChange, options, placeholder = "Tanlang", disabled, required, className, size = "default", search, searchPlaceholder = "Qidirish…", emptyText = "Hech narsa topilmadi", ...aria }: ChoiceProps) {
  const labels = useMemo(() => new Map(options.map(o => [o.value, o.label])), [options]);
  const groups = useMemo(() => groupOptions(options), [options]);
  const grouped = groups.some(g => g.label);
  const searchable = search ?? options.length > CHOICE_SEARCH_THRESHOLD;
  const current = labels.has(value) ? value : null;
  // Base UI treats "" as "nothing selected", so an option whose value is "" (e.g. "Avtomatik") is shown as the placeholder.
  const shownPlaceholder = labels.get("") ?? placeholder;

  if (!searchable) {
    return (
      <Select
        id={id}
        name={name}
        value={current}
        onValueChange={v => onValueChange((v as string | null) ?? "")}
        items={options.map(o => ({ value: o.value, label: o.label }))}
        disabled={disabled}
        required={required}
      >
        <SelectTrigger size={size} className={cn("w-full min-w-0", className)} aria-label={aria["aria-label"]} aria-invalid={aria["aria-invalid"]}>
          <SelectValue placeholder={shownPlaceholder} className="truncate" />
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false}>
          {groups.map((g, i) => (
            <SelectGroup key={g.label ?? `g${i}`}>
              {i > 0 && grouped && <SelectSeparator />}
              {g.label && <SelectLabel>{g.label}</SelectLabel>}
              {g.items.map(o => (
                <SelectItem key={o.value} value={o.value} disabled={o.disabled}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
    );
  }

  const items = grouped ? groups.map(g => ({ value: g.label ?? "", items: g.items.map(o => o.value) })) : options.map(o => o.value);
  const disabledSet = new Set(options.filter(o => o.disabled).map(o => o.value));
  return (
    <Combobox
      id={id}
      name={name}
      value={current}
      onValueChange={v => onValueChange((v as string | null) ?? "")}
      items={items}
      itemToStringLabel={(v: string) => labels.get(v) ?? v}
      disabled={disabled}
      required={required}
      autoHighlight
    >
      <ComboboxPrimitive.Trigger data-size={size} className={cn(triggerClass, className)} aria-label={aria["aria-label"]} aria-invalid={aria["aria-invalid"]}>
        <span className={cn("min-w-0 flex-1 truncate", !current && "text-muted-foreground")}>{current ? labels.get(current) : shownPlaceholder}</span>
        <ChevronsUpDownIcon aria-hidden="true" className="pointer-events-none size-4 shrink-0 text-muted-foreground" />
      </ComboboxPrimitive.Trigger>
      <ComboboxContent className="min-w-(--anchor-width)">
        <div data-slot="input-group" className="relative m-1 mb-0">
          <SearchIcon aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <ComboboxPrimitive.Input placeholder={searchPlaceholder} className="h-9 w-full rounded-lg bg-field pr-2.5 pl-8 text-base sm:h-8 sm:text-sm outline-1 -outline-offset-1 outline-field-border outline-solid placeholder:text-muted-foreground focus-visible:outline-ring" />
        </div>
        <ComboboxEmpty>{emptyText}</ComboboxEmpty>
        <ComboboxList>
          {grouped
            ? (group: { value: string; items: string[] }) => (
                <ComboboxGroup key={group.value} items={group.items}>
                  {group.value && <ComboboxLabel>{group.value}</ComboboxLabel>}
                  <ComboboxCollection>
                    {(v: string) => (
                      <ComboboxItem key={v} value={v} disabled={disabledSet.has(v)}>
                        {labels.get(v)}
                      </ComboboxItem>
                    )}
                  </ComboboxCollection>
                </ComboboxGroup>
              )
            : (v: string) => (
                <ComboboxItem key={v} value={v} disabled={disabledSet.has(v)}>
                  {labels.get(v)}
                </ComboboxItem>
              )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}

/**
 * Two to four short options, all visible at once (payment type, payment method). Native radios under
 * the hood, so arrows, Tab and forms work as usual; looks like a segmented control. Use `Choice` for
 * anything longer.
 */
export function Segmented({ name, value, onValueChange, options, disabled, className, "aria-label": ariaLabel, "aria-labelledby": labelledBy }: { name: string; value: string; onValueChange: (value: string) => void; options: { value: string; label: string }[]; disabled?: boolean; className?: string; "aria-label"?: string; "aria-labelledby"?: string }) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} aria-labelledby={labelledBy} aria-disabled={disabled || undefined} className={cn("inline-flex w-full min-w-0 rounded-lg bg-fill-2 p-0.5", disabled && "opacity-60", className)}>
      {options.map(o => (
        <label
          key={o.value}
          className={cn(
            "relative flex h-7 min-w-0 flex-1 cursor-pointer items-center justify-center rounded-md px-3 text-xs font-medium whitespace-nowrap text-muted-foreground transition-[color,background-color,box-shadow] duration-150 ease-out has-focus-visible:ring-2 has-focus-visible:ring-ring/40 hover:text-foreground",
            value === o.value && "bg-background text-foreground shadow-sm",
            disabled && "cursor-not-allowed hover:text-muted-foreground"
          )}
        >
          <input type="radio" name={name} value={o.value} checked={value === o.value} disabled={disabled} onChange={() => onValueChange(o.value)} className="sr-only" />
          <span className="truncate">{o.label}</span>
        </label>
      ))}
    </div>
  );
}
