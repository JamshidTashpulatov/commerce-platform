"use client";

import { useState } from "react";
import { LogOutIcon } from "lucide-react";
import { InlineError } from "@/components/admin/kit";
import { Button } from "@/components/ui/button";
import { staffFetch } from "@/lib/staff-client";

export function LogoutButton({ to = "/login" }: { to?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function logout() {
    setBusy(true);
    setError("");
    try {
      await staffFetch("/api/auth/logout", "POST", {});
      window.location.replace(to);
    } catch {
      setError("Hisobdan chiqib bo‘lmadi. Qayta urinib ko‘ring.");
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-col gap-2 border-t pt-4">
      <Button type="button" variant="ghost" className="self-start text-muted-foreground" disabled={busy} onClick={() => void logout()}>
        <LogOutIcon data-icon="inline-start" />
        Hisobdan chiqish
      </Button>
      <InlineError message={error} />
    </div>
  );
}
