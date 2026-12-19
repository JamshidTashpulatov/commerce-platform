"use client";

import { Button } from "@/components/ui/button";

export default function RootError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-2xl font-semibold">Sahifa ochilmadi</h1>
      <p className="max-w-md text-muted-foreground">Kutilmagan xatolik yuz berdi. Qayta urinib ko‘ring.</p>
      <Button type="button" onClick={reset}>Qayta urinish</Button>
    </main>
  );
}
