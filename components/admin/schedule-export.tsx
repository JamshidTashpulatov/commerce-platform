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

// A till receipt: one narrow column in a monospaced face, dashed rules, black ink. Drawn at 3× so the
// picture stays sharp when zoomed and in the PDF.
const W = 640;
const SCALE = 3;
const PAD = 40;
const MONO = "ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace";
const INK = "#000";
const SOFT = "#3f3f46";

/** 1250 → "1 250 $", as the shop writes it. */
const usd = (v: string | bigint) => BigInt(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ") + " $";
/** +998939763020 → "+998 93 976 30 20"; anything else is shown as typed. */
function phone(v: string) {
  const d = v.replace(/\D/g, "");
  return d.length === 12 && d.startsWith("998") ? `+998 ${d.slice(3, 5)} ${d.slice(5, 8)} ${d.slice(8, 10)} ${d.slice(10)}` : v;
}
const stateLabel = (state?: string) => (state === "paid" ? "To‘langan" : state === "overdue" ? "Kechikkan" : "Kutilmoqda");

type Op = { h: number; paint: (g: CanvasRenderingContext2D, y: number) => void };

/** Draws the payment schedule as a till receipt on a white canvas, top to bottom. */
export function drawContract(c: ContractSheet) {
  const months = c.rows.length;
  const sum = c.rows.reduce((a, r) => a + BigInt(r.amount_uzs), BigInt(0));
  const monthly = c.rows[0]?.amount_uzs ?? "0";
  const even = c.rows.every(r => r.amount_uzs === monthly);
  const right = W - PAD;
  const ops: Op[] = [];
  const font = (g: CanvasRenderingContext2D, size: number, weight = 400) => (g.font = `${weight} ${size}px ${MONO}`);
  const put = (g: CanvasRenderingContext2D, value: string, x: number, y: number, size: number, weight = 400, align: CanvasTextAlign = "left", color = INK) => {
    font(g, size, weight);
    g.fillStyle = color;
    g.textAlign = align;
    g.fillText(value, x, y);
  };
  const center = (value: string, size: number, weight = 400, h = size + 14, color = INK) => ops.push({ h, paint: (g, y) => put(g, value, W / 2, y, size, weight, "center", color) });
  const gap = (h: number) => ops.push({ h, paint: () => {} });
  const dashes = (double = false) =>
    ops.push({
      h: 26,
      paint: (g, y) => {
        g.strokeStyle = INK;
        g.lineWidth = 1.5;
        g.setLineDash([6, 5]);
        for (const dy of double ? [-3, 3] : [0]) {
          g.beginPath();
          g.moveTo(PAD, y + dy);
          g.lineTo(right, y + dy);
          g.stroke();
        }
        g.setLineDash([]);
      },
    });
  // "Label ........ value"; a long value wraps under itself, right-aligned.
  const line = (label: string, value: string, size = 18, weight = 400) => {
    const probe = document.createElement("canvas").getContext("2d")!;
    font(probe, size, weight);
    const room = W - PAD * 2 - probe.measureText(label + "  ").width;
    const parts: string[] = [];
    let current = "";
    for (const word of value.split(" ")) {
      const next = current ? current + " " + word : word;
      if (current && probe.measureText(next).width > room) {
        parts.push(current);
        current = word;
      } else current = next;
    }
    parts.push(current);
    parts.forEach((part, i) =>
      ops.push({
        h: size + 12,
        paint: (g, y) => {
          if (i === 0) put(g, label, PAD, y, size, 400, "left", SOFT);
          put(g, part, right, y, size, weight, "right");
        },
      }),
    );
  };

  center("TO‘LOV JADVALI", 30, 700, 44);
  center(`Buyurtma № ${c.number}`, 20, 400, 32);
  gap(6);
  dashes();
  if (c.buyer) {
    line("Mijoz", c.buyer.name);
    if (c.buyer.relation) line("Aloqasi", c.buyer.relation);
    if (c.buyer.phone) line("Telefon", phone(c.buyer.phone));
  }
  line("Mahsulot", c.product);
  dashes();
  if (c.cost) line("Tan narxi", usd(c.cost));
  line("Boshlang‘ich to‘lov", usd(c.initial));
  line("Muddat", `${months} oy`);
  if (even) line("Oylik to‘lov", usd(monthly), 18, 700);
  dashes();
  // The schedule: month, date, amount, state in fixed columns.
  const cols = { n: PAD, date: PAD + 44, sum: PAD + 340, state: right };
  ops.push({
    h: 30,
    paint: (g, y) => {
      put(g, "#", cols.n, y, 15, 700, "left", SOFT);
      put(g, "SANA", cols.date, y, 15, 700, "left", SOFT);
      put(g, "SUMMA", cols.sum, y, 15, 700, "right", SOFT);
      put(g, "HOLAT", cols.state, y, 15, 700, "right", SOFT);
    },
  });
  c.rows.forEach((r, i) =>
    ops.push({
      h: 30,
      paint: (g, y) => {
        put(g, String(i + 1), cols.n, y, 18);
        put(g, formatDay(r.due_date), cols.date, y, 18);
        put(g, usd(r.amount_uzs), cols.sum, y, 18, 700, "right");
        put(g, stateLabel(r.state), cols.state, y, 16, r.state === "overdue" ? 700 : 400, "right", r.state === "paid" ? SOFT : INK);
      },
    }),
  );
  dashes();
  line("Oylik to‘lovlar jami", usd(sum));
  line("JAMI", usd(BigInt(c.initial) + sum), 24, 700);
  dashes(true);
  gap(4);
  center("Rahmat!", 18, 400, 30, SOFT);

  const top = PAD;
  const height = top + ops.reduce((a, o) => a + o.h, 0) + PAD;
  const canvas = document.createElement("canvas");
  canvas.width = W * SCALE;
  canvas.height = height * SCALE;
  const g = canvas.getContext("2d")!;
  g.scale(SCALE, SCALE);
  g.fillStyle = "#fff";
  g.fillRect(0, 0, W, height);
  g.textBaseline = "middle";
  let y = top;
  for (const o of ops) {
    o.paint(g, y + o.h / 2);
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
