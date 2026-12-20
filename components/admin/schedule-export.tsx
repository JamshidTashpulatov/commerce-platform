"use client";

import { useState } from "react";
import { FileTextIcon, ImageIcon } from "lucide-react";
import { formatDay, formatSum } from "./kit";
import { Button } from "@/components/ui/button";
import { jpegToPdf } from "@/lib/ui/image-pdf";

export type ScheduleSheet = {
  /** Shown as the heading, e.g. the product. */
  title: string;
  /** Label and value pairs under the heading: buyer, total, initial payment. */
  facts: [string, string][];
  rows: { sequence_no: number; due_date: string; amount_uzs: string }[];
  /** File name without extension. */
  file: string;
};

const W = 1240;
const PAD = 72;
const ROW = 52;
const FONT = "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif";

/** Draws the schedule on a white canvas at print resolution. */
function draw(sheet: ScheduleSheet) {
  const factsH = sheet.facts.length * 40;
  const height = PAD + 56 + 24 + factsH + 40 + ROW * (sheet.rows.length + 2) + PAD;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = height;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, W, height);
  g.textBaseline = "middle";

  let y = PAD + 20;
  g.fillStyle = "#0a0a0a";
  g.font = `600 40px ${FONT}`;
  g.fillText("To‘lov jadvali", PAD, y);
  y += 56;
  g.font = `500 28px ${FONT}`;
  g.fillText(sheet.title, PAD, y, W - PAD * 2);
  y += 24;
  for (const [label, value] of sheet.facts) {
    y += 40;
    g.font = `400 24px ${FONT}`;
    g.fillStyle = "#737373";
    g.fillText(label, PAD, y);
    g.fillStyle = "#0a0a0a";
    g.font = `500 24px ${FONT}`;
    g.textAlign = "right";
    g.fillText(value, W - PAD, y);
    g.textAlign = "left";
  }
  y += 40;

  const cols = [PAD + 16, PAD + 160, W - PAD - 16];
  const header = (top: number) => {
    g.fillStyle = "#f5f5f5";
    g.fillRect(PAD, top, W - PAD * 2, ROW);
    g.fillStyle = "#525252";
    g.font = `500 22px ${FONT}`;
    g.fillText("Oy", cols[0], top + ROW / 2);
    g.fillText("Sana", cols[1], top + ROW / 2);
    g.textAlign = "right";
    g.fillText("Summa", cols[2], top + ROW / 2);
    g.textAlign = "left";
  };
  header(y);
  y += ROW;
  let total = BigInt(0);
  for (const r of sheet.rows) {
    total += BigInt(r.amount_uzs);
    g.strokeStyle = "#e5e5e5";
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(PAD, y + ROW);
    g.lineTo(W - PAD, y + ROW);
    g.stroke();
    g.fillStyle = "#0a0a0a";
    g.font = `400 24px ${FONT}`;
    g.fillText(String(r.sequence_no), cols[0], y + ROW / 2);
    g.fillText(formatDay(r.due_date), cols[1], y + ROW / 2);
    g.textAlign = "right";
    g.fillText(formatSum(r.amount_uzs), cols[2], y + ROW / 2);
    g.textAlign = "left";
    y += ROW;
  }
  g.font = `600 24px ${FONT}`;
  g.fillText("Jami", cols[0], y + ROW / 2);
  g.textAlign = "right";
  g.fillText(formatSum(total), cols[2], y + ROW / 2);
  g.textAlign = "left";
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

/** Two buttons that download the schedule as a PNG picture or a one-page PDF. */
export function ScheduleExport({ sheet }: { sheet: ScheduleSheet }) {
  const [busy, setBusy] = useState(false);
  async function run(kind: "png" | "pdf") {
    setBusy(true);
    try {
      await document.fonts?.ready;
      const canvas = draw(sheet);
      if (kind === "png") save(await toBlob(canvas, "image/png"), sheet.file + ".png");
      else save(jpegToPdf(new Uint8Array(await (await toBlob(canvas, "image/jpeg")).arrayBuffer()), canvas.width, canvas.height), sheet.file + ".pdf");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" disabled={busy} onClick={() => void run("png")}>
        <ImageIcon data-icon="inline-start" />
        Rasm
      </Button>
      <Button type="button" variant="outline" disabled={busy} onClick={() => void run("pdf")}>
        <FileTextIcon data-icon="inline-start" />
        PDF
      </Button>
    </div>
  );
}
