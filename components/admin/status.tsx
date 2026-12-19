import { deliveryLabels, requestLabels, saleLabels } from "@/lib/staff-client";
import { StatusBadge } from "./kit";
import { toneFor } from "@/lib/ui/status-tone";

export function RequestBadge({ status }: { status: string }) {
  return <StatusBadge tone={toneFor("request", status)}>{requestLabels[status] ?? status}</StatusBadge>;
}
export function SaleBadge({ status }: { status: string }) {
  return <StatusBadge tone={toneFor("sale", status)}>{saleLabels[status] ?? status}</StatusBadge>;
}
export function DeliveryBadge({ status }: { status: string }) {
  return <StatusBadge tone={toneFor("delivery", status)}>{deliveryLabels[status] ?? status}</StatusBadge>;
}
export function RecordBadge({ reversed }: { reversed: boolean }) {
  return <StatusBadge tone={toneFor("record", reversed ? "reversed" : "posted")}>{reversed ? "Bekor qilingan" : "Qayd etilgan"}</StatusBadge>;
}
