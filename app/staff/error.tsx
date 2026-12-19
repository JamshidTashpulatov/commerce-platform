"use client";

import { ErrorState } from "@/components/admin/kit";

export default function StaffError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorState title="Sahifa ochilmadi" message="Kutilmagan xatolik yuz berdi. Qayta urinib ko‘ring." onRetry={reset} />;
}
