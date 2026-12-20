"use client";

import { useState } from "react";
import { InlineError, errorText, formatDay } from "./kit";
import { Button } from "@/components/ui/button";
import { jpegToPdf } from "@/lib/ui/image-pdf";

/** Everything the contract file shows. Money is in whole dollars, as strings. */
export type ContractSheet = {
  number: number;
  buyer: { name: string; relation?: string | null; phone?: string | null } | null;
  product: string;
  cost: string | null;
  initial: string;
  rows: { due_date: string; amount_uzs: string; state?: string }[];
  /** File name without extension. */
  file: string;
};

const W = 1240;
const PAD = 88;
const FONT = "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif, 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji'";
const INK = "#0a0a0a";
const MUTED = "#6b6b6b";
const LINE = "#e7e5e4";

/** 1250 → "1 250 $", as the shop writes it. */
const usd = (v: string | bigint) => BigInt(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ") + " $";
/** +998939763020 → "+998 93 976 30 20"; anything else is shown as typed. */
function phone(v: string) {
  const d = v.replace(/\D/g, "");
  return d.length === 12 && d.startsWith("998") ? `+998 ${d.slice(3, 5)} ${d.slice(5, 8)} ${d.slice(8, 10)} ${d.slice(10)}` : v;
}
const mark = (state?: string) => (state === "paid" ? "🟢" : state === "overdue" ? "🔴" : "🟡");

type Op = { h: number; paint: (g: CanvasRenderingContext2D, y: number) => void };

/** Draws the contract on a white canvas at print resolution, top to bottom. */
export function drawContract(c: ContractSheet) {
  const months = c.rows.length;
  const sum = c.rows.reduce((a, r) => a + BigInt(r.amount_uzs), BigInt(0));
  const monthly = c.rows[0]?.amount_uzs ?? "0";
  const even = c.rows.every(r => r.amount_uzs === monthly);
  const ops: Op[] = [];
  const text = (g: CanvasRenderingContext2D, value: string, x: number, y: number, font: string, color = INK) => {
    g.font = `${font} ${FONT}`;
    g.fillStyle = color;
    g.fillText(value, x, y);
    return x + g.measureText(value).width;
  };
  // "🟢 Label: value": the label muted, the value strong.
  const fact = (emoji: string, label: string, value: string, size = 30) =>
    ops.push({
      h: size + 26,
      paint: (g, y) => {
        let x = PAD;
        if (emoji) x = text(g, emoji + "  ", x, y, `400 ${size}px`);
        x = text(g, label + ": ", x, y, `400 ${size}px`, MUTED);
        text(g, value, x, y, `600 ${size}px`);
      },
    });
  const gap = (h: number) => ops.push({ h, paint: () => {} });
  const rule = () =>
    ops.push({
      h: 40,
      paint: (g, y) => {
        g.fillStyle = LINE;
        g.fillRect(PAD, y - 1, W - PAD * 2, 2);
      },
    });

  ops.push({ h: 60, paint: (g, y) => void text(g, `№${c.number} — Shartnoma`, PAD, y, "700 52px") });
  ops.push({ h: 40, paint: (g, y) => void text(g, "Muddatli to‘lov shartnomasi", PAD, y, "400 26px", MUTED) });
  gap(10);
  rule();
  if (c.buyer) {
    fact("🟢", "Ism-familiya", c.buyer.name);
    if (c.buyer.relation) fact("🟢", "Aloqasi", c.buyer.relation);
    if (c.buyer.phone) fact("📞", "Telefon raqami", phone(c.buyer.phone));
  }
  fact("🟢", "Mahsulot", c.product);
  gap(8);
  rule();
  if (c.cost) fact("", "Tan narxi", usd(c.cost));
  fact("", "Boshlang‘ich to‘lov", usd(c.initial));
  gap(12);
  // The terms in one line, on a tinted band so they read first.
  ops.push({
    h: 96,
    paint: (g, y) => {
      g.fillStyle = "#eef4ff";
      g.beginPath();
      g.roundRect(PAD, y - 38, W - PAD * 2, 76, 16);
      g.fill();
      text(g, even ? `${months} ta to‘lov — ${usd(monthly)} dan` : `${months} ta to‘lov`, PAD + 28, y, "700 36px", "#1d4ed8");
    },
  });
  fact("", "Rassrochka to‘lovlari jami", usd(sum));
  fact("", "Umumiy tushum", usd(BigInt(c.initial) + sum));
  gap(8);
  rule();
  ops.push({ h: 56, paint: (g, y) => void text(g, "To‘lov jadvali:", PAD, y, "700 32px") });
  for (const r of c.rows)
    ops.push({
      h: 54,
      paint: (g, y) => {
        let x = text(g, formatDay(r.due_date), PAD, y, "500 30px");
        x = text(g, "  —  ", x, y, "400 30px", MUTED);
        x = text(g, usd(r.amount_uzs), x, y, "700 30px");
        text(g, "  " + mark(r.state), x, y, "400 30px");
      },
    });
  gap(16);
  ops.push({ h: 40, paint: (g, y) => void text(g, "🟢 to‘langan    🟡 kutilmoqda    🔴 muddati o‘tgan", PAD, y, "400 22px", MUTED) });

  const top = PAD + 20;
  const height = top + ops.reduce((a, o) => a + o.h, 0) + PAD - 20;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = height;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, W, height);
  g.textBaseline = "middle";
  let y = top;
  for (const o of ops) {
    o.paint(g, y + o.h / 2 - 8);
    y += o.h;
  }
  return canvas;
}

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const toBlob = (canvas: HTMLCanvasElement, type: string) => new Promise<Blob>((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error("Rasm yaratilmadi"))), type, 0.92));

/**
 * Two buttons that download the contract as a PNG picture or a one-page PDF. `load` runs on click,
 * so the buyer's full phone is fetched only when a file is actually made.
 */
export function ScheduleExport({ load }: { load: () => Promise<ContractSheet> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(kind: "png" | "pdf") {
    setBusy(true);
    setError("");
    try {
      const [sheet] = await Promise.all([load(), document.fonts?.ready]);
      const canvas = drawContract(sheet);
      if (kind === "png") save(await toBlob(canvas, "image/png"), sheet.file + ".png");
      else save(jpegToPdf(new Uint8Array(await (await toBlob(canvas, "image/jpeg")).arrayBuffer()), canvas.width, canvas.height), sheet.file + ".pdf");
    } catch (e) {
      setError(errorText(e, "Faylni yaratib bo‘lmadi"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={() => void run("png")}>
          <FileBadge label="PNG" className="text-sky-600" />
          Rasm
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => void run("pdf")}>
          <FileBadge label="PDF" className="text-red-600" />
          PDF
        </Button>
      </div>
      <InlineError message={error} />
    </div>
  );
}

// A small file glyph with its type on a coloured band, so the two downloads read apart at a glance.
function FileBadge({ label, className }: { label: string; className: string }) {
  return (
    <svg data-icon="inline-start" viewBox="0 0 20 24" aria-hidden className={`size-5! shrink-0 ${className}`}>
      <path d="M3 1.5h9.5L17.5 6.5V21a1.5 1.5 0 0 1-1.5 1.5H3A1.5 1.5 0 0 1 1.5 21V3A1.5 1.5 0 0 1 3 1.5Z" fill="white" stroke="currentColor" strokeOpacity=".45" />
      <path d="M12.5 1.5V5a1.5 1.5 0 0 0 1.5 1.5h3.5" fill="none" stroke="currentColor" strokeOpacity=".45" />
      <rect x="0" y="12" width="15" height="7.5" rx="1.5" fill="currentColor" />
      <text x="7.5" y="17.6" textAnchor="middle" fontSize="5.6" fontWeight="700" fill="white" fontFamily="ui-sans-serif, system-ui">{label}</text>
    </svg>
  );
}
