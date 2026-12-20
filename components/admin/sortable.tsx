"use client";

import { useMemo, useState, type ReactNode } from "react";
import { ArrowDownIcon, ArrowUpIcon, ChevronsUpDownIcon } from "lucide-react";
import { TableHead } from "@/components/ui/table";
import { cn } from "@/lib/utils";

export type Sort<K extends string> = { key: K; dir: "asc" | "desc" } | null;
type Value = string | number | bigint | null | undefined;

/**
 * Click-to-sort for a table's rows: first click ascending, second descending, third back to the
 * server's order. Empty values always go last. `get` reads the comparable value of a column.
 */
export function useSort<T, K extends string>(rows: T[], get: Record<K, (row: T) => Value>) {
  const [sort, setSort] = useState<Sort<K>>(null);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const read = get[sort.key];
    const sign = sort.dir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      const x = read(a);
      const y = read(b);
      if (x == null || x === "") return y == null || y === "" ? 0 : 1;
      if (y == null || y === "") return -1;
      if (typeof x === "string" && typeof y === "string") return sign * x.localeCompare(y, "uz", { numeric: true, sensitivity: "base" });
      return sign * (x < y ? -1 : x > y ? 1 : 0);
    });
    // `get` is a fresh object each render; the readers depend only on the column key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sort]);
  const toggle = (key: K) => setSort(s => (s?.key !== key ? { key, dir: "asc" } : s.dir === "asc" ? { key, dir: "desc" } : null));
  return { rows: sorted, sort, toggle };
}

/** A table header that sorts its column. */
export function SortHead<K extends string>({ k, sort, onSort, children, className, align = "left" }: { k: K; sort: Sort<K>; onSort: (key: K) => void; children: ReactNode; className?: string; align?: "left" | "right" }) {
  const active = sort?.key === k;
  const Icon = !active ? ChevronsUpDownIcon : sort.dir === "asc" ? ArrowUpIcon : ArrowDownIcon;
  return (
    <TableHead className={className} aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button
        type="button"
        onClick={() => onSort(k)}
        className={cn("-mx-1 inline-flex items-center gap-1 rounded px-1 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40", align === "right" && "flex-row-reverse", active ? "text-foreground" : "text-muted-foreground")}
      >
        {children}
        <Icon aria-hidden="true" className={cn("size-3.5", !active && "opacity-50")} />
      </button>
    </TableHead>
  );
}
