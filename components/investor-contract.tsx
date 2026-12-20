"use client";

import { useState } from "react";
import { FileTextIcon } from "lucide-react";
import { ActionDialog, ErrorState, LoadingBlock, errorText } from "@/components/admin/kit";
import { drawContract, type ContractSheet } from "@/components/admin/schedule-export";
import { Button } from "@/components/ui/button";
import { staffFetch } from "@/lib/staff-client";

/**
 * "To‘lov jadvali" for an investor: opens the payment schedule of an order they fund as a picture, read-only,
 * the same sheet the shop hands to the buyer (with the buyer's phone masked). Nothing to download.
 */
export function ContractView({ orderId, number, compact }: { orderId: string; number: number; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [image, setImage] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function show() {
    setOpen(true);
    if (image) return;
    setError("");
    try {
      const [sheet] = await Promise.all([staffFetch<ContractSheet>(`/api/investor/orders/${orderId}/contract`), document.fonts?.ready]);
      setImage(drawContract(sheet).toDataURL("image/png"));
    } catch (e) {
      setError(errorText(e, "To‘lov jadvalini yuklab bo‘lmadi"));
    }
  }

  return (
    <>
      <Button type="button" variant="outline" size={compact ? "sm" : "default"} onClick={() => void show()}>
        <FileTextIcon data-icon="inline-start" />
        To‘lov jadvali
      </Button>
      <ActionDialog open={open} title={`To‘lov jadvali · № ${number}`} onClose={() => setOpen(false)}>
        {error ? (
          <ErrorState message={error} onRetry={() => void show()} />
        ) : image ? (
          // eslint-disable-next-line @next/next/no-img-element -- a picture drawn in the browser, not a file to optimise
          <img src={image} alt={`To‘lov jadvali · № ${number}`} className="w-full rounded-lg border select-none" draggable={false} onContextMenu={e => e.preventDefault()} />
        ) : (
          <LoadingBlock rows={6} label="To‘lov jadvali yuklanmoqda" />
        )}
      </ActionDialog>
    </>
  );
}
