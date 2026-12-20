"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { CapitalCaveat } from "@/components/admin/capital-caveat";
import { CapitalEntryDialog } from "@/components/admin/investor-capital-entry";
import { InvestorReport } from "@/components/admin/investor-report";
import { BackLink, ConfirmDialog, DetailList, ErrorState, Figure, Figures, InlineError, LoadingBlock, Money, Section, StatusBadge, SubmitButton, TextField, errorText } from "@/components/admin/kit";
import { Button } from "@/components/ui/button";
import { staffFetch } from "@/lib/staff-client";
import { toneFor } from "@/lib/ui/status-tone";
import type { InvestorBalance } from "@/lib/server/finance-reports";
import { PhoneInput, localPhoneDigits, principalOf, signInLabels, type InvestorsData } from "../investors-view";

export function InvestorView({ id, initial }: { id: string; initial: InvestorsData | null }) {
  const [data, setData] = useState<InvestorsData | null>(initial);
  const [loading, setLoading] = useState(!initial);
  const [error, setError] = useState("");
  const [entryOpen, setEntryOpen] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    try {
      setData(await staffFetch<InvestorsData>("/api/admin/investors", "GET", undefined, signal));
    } catch (e) {
      if (signal?.aborted) return;
      setError(errorText(e, "Yuklab bo‘lmadi"));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);
  useEffect(() => {
    if (initial) return;
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [initial, load]);

  const investor = data?.items.find(i => i.account_id === id) ?? null;
  const back = <BackLink href="/staff/investors">Investorlar</BackLink>;
  if (loading && !data)
    return (
      <>
        {back}
        <LoadingBlock rows={6} label="Investor yuklanmoqda" />
      </>
    );
  if (!investor)
    return (
      <>
        {back}
        <ErrorState title={data ? "Investor topilmadi" : undefined} message={data ? "Hisob o‘chirilgan yoki havola noto‘g‘ri." : error || "Yuklab bo‘lmadi"} onRetry={() => void load()} />
      </>
    );

  const principal = principalOf(investor);
  const outstanding = BigInt(investor.outstanding);
  const available = BigInt(investor.available);
  return (
    <>
      <div className="flex flex-col gap-1">
        {back}
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1.5">
            <h1 className="font-heading text-xl font-semibold tracking-tight text-balance">{investor.name}</h1>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <StatusBadge dot tone={toneFor("signIn", investor.sign_in)}>
                {signInLabels[investor.sign_in]}
              </StatusBadge>
              <span className="tabular-nums">{investor.phone_masked ?? (investor.sign_in === "linked" ? "Telegram ID orqali" : "Telefon kiritilmagan")}</span>
            </div>
          </div>
          <Button type="button" disabled={!data?.enabled} onClick={() => setEntryOpen(true)}>
            Kapital qaydi
          </Button>
        </div>
      </div>

      <div aria-busy={loading || undefined} className="flex flex-col gap-4 transition-opacity aria-busy:opacity-60">
        <InlineError message={error} />
        <Figures>
          <Figure label="Asosiy kapital" value={<Money value={principal} />} />
          <Figure label="Aylanmada" value={<Money value={outstanding} />} />
          <Figure label="Bo‘sh kapital" value={<Money value={available} />} tone={available < BigInt(0) ? "danger" : undefined} />
          <Figure label="Foyda qaydlari" value={<Money value={investor.distributed} />} />
        </Figures>
        <CapitalBar outstanding={outstanding} available={available} />
        <DetailList
          rows={[
            ["Kiritilgan", <Money key="c" value={investor.contributed} />],
            ["Yechilgan", <Money key="w" value={investor.withdrawn} />],
            ["Ajratilgan (yalpi)", <Money key="a" value={investor.allocated} />],
            ["Qaytgan", <Money key="r" value={investor.returned} />],
          ]}
        />
        <CapitalCaveat inline />
      </div>

      <SignInSection investor={investor} onChanged={() => load()} />

      <Section title="Davriy hisobot" description="Davr operatsiya qayd etilgan sana bo‘yicha, Toshkent vaqtida.">
        <InvestorReport key={investor.account_id} accountId={investor.account_id} />
      </Section>

      {data && <CapitalEntryDialog open={entryOpen} onOpenChange={setEntryOpen} investors={data.items} investorId={investor.account_id} onSaved={() => load()} />}
    </>
  );
}

/** Share of the principal that is lent out vs free, as one thin bar (replaces the donut). */
function CapitalBar({ outstanding, available }: { outstanding: bigint; available: bigint }) {
  const free = available > BigInt(0) ? available : BigInt(0);
  const sum = outstanding + free;
  if (sum <= BigInt(0)) return null;
  const share = Number((outstanding * BigInt(1000)) / sum) / 10;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex h-2 overflow-hidden rounded-full bg-fill-2" aria-hidden="true">
        <div className="h-full rounded-full bg-primary" style={{ width: share + "%" }} />
      </div>
      <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
        <span>Aylanmada {share}%</span>
        <span>Bo‘sh {Math.round((100 - share) * 10) / 10}%</span>
      </div>
    </div>
  );
}

type Credentials = { phone: string | null; password: string | null; hasPassword: boolean };
const formatPhone = (p: string) => (/^\+998\d{9}$/.test(p) ? `${p.slice(0, 4)} ${p.slice(4, 6)} ${p.slice(6, 9)} ${p.slice(9, 11)} ${p.slice(11)}` : p);

function SignInSection({ investor, onChanged }: { investor: InvestorBalance; onChanged: () => Promise<void> }) {
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [phone, setPhone] = useState("");
  const [savingPhone, setSavingPhone] = useState(false);
  const [error, setError] = useState("");
  const phoneDigits = localPhoneDigits(phone);
  const [editingPhone, setEditingPhone] = useState(false);
  const needsPhone = !investor.by_phone && investor.sign_in === "none";
  const phoneForm = needsPhone || editingPhone;
  const canReset = investor.by_phone && investor.sign_in === "linked";
  const [confirmPassword, setConfirmPassword] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const [creds, setCreds] = useState<Credentials | null>(null);
  const [copied, setCopied] = useState(false);

  // The sign-in phone and password stay visible to the owner and administrators, to pass on again.
  const loadCredentials = useCallback(async () => {
    try {
      setCreds(await staffFetch<Credentials>("/api/admin/investors/accounts", "POST", { action: "credentials", accountId: investor.account_id }));
    } catch (e) {
      setError(errorText(e, "Kirish ma’lumotlari yuklanmadi"));
    }
  }, [investor.account_id]);
  useEffect(() => {
    if (investor.by_phone) void loadCredentials();
  }, [investor.by_phone, investor.has_password, investor.phone_masked, loadCredentials]);

  // The system makes the password; the administrator only passes it on. A new one replaces the old one.
  async function issuePassword() {
    if (issuing) return;
    setIssuing(true);
    setError("");
    try {
      await staffFetch("/api/admin/investors/accounts", "POST", { action: "setPassword", accountId: investor.account_id });
      setCopied(false);
      toast.success("Parol yaratildi. Uni investorga yuboring.");
      await onChanged();
      await loadCredentials();
    } catch (e) {
      setError(errorText(e, "Parol yaratib bo‘lmadi"));
    } finally {
      setConfirmPassword(false);
      setIssuing(false);
    }
  }
  async function copyCredentials() {
    if (!creds?.password || !creds.phone) return;
    try {
      await navigator.clipboard.writeText(`Kirish: ${location.origin}/investor\nTelefon: ${formatPhone(creds.phone)}\nParol: ${creds.password}`);
      setCopied(true);
    } catch {
      toast.error("Nusxa olib bo‘lmadi. Parolni qo‘lda yozib oling.");
    }
  }

  async function resetSignIn() {
    if (resetting) return;
    setResetting(true);
    setError("");
    try {
      await staffFetch("/api/admin/investors/accounts", "POST", { action: "resetSignIn", accountId: investor.account_id });
      toast.success("Kirish qayta sozlandi. Investor raqamini qaytadan tasdiqlaydi.");
      await onChanged();
    } catch (e) {
      setError(errorText(e, "Kirishni qayta sozlab bo‘lmadi"));
    } finally {
      setConfirmReset(false);
      setResetting(false);
    }
  }
  async function savePhone() {
    if (savingPhone || phoneDigits.length !== 9) return;
    setSavingPhone(true);
    setError("");
    try {
      await staffFetch("/api/admin/investors/accounts", "POST", { action: "setSignInPhone", accountId: investor.account_id, phone: "+998" + phoneDigits });
      setPhone("");
      toast.success(editingPhone ? "Telefon raqam o‘zgartirildi. Investor endi yangi raqam bilan kiradi." : "Telefon raqam saqlandi. Investor birinchi kirishda uni tasdiqlaydi.");
      setEditingPhone(false);
      await loadCredentials();
      await onChanged();
    } catch (e) {
      setError(errorText(e, "Telefon raqamni saqlab bo‘lmadi"));
    } finally {
      setSavingPhone(false);
    }
  }

  return (
    <Section
      title="Kirish"
      description={
        needsPhone
          ? "Bu investor hali kira olmaydi. Avval telefon raqam kiriting."
          : "Investor Telegram mini ilovasi orqali yoki /investor sahifasida telefon raqami va parol bilan kiradi."
      }
    >
      {investor.by_phone && (
        <div className="flex flex-col gap-4 rounded-xl border p-4">
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Telefon</dt>
            <dd className="font-medium tabular-nums select-all">{creds?.phone ? formatPhone(creds.phone) : (investor.phone_masked ?? "—")}</dd>
            <dt className="text-muted-foreground">Parol</dt>
            <dd>
              {creds?.password ? (
                <span className="font-mono text-base font-semibold tracking-wide select-all">{creds.password}</span>
              ) : (
                <span className="text-muted-foreground">{!investor.has_password ? "Hali berilmagan" : creds ? "Avvalroq berilgan, saqlanmagan. Ko‘rinishi uchun yangisini yarating." : "…"}</span>
              )}
            </dd>
          </dl>
          <div className="flex flex-col gap-2 sm:flex-row">
            {creds?.password && (
              <Button type="button" onClick={() => void copyCredentials()}>
                {copied ? "Nusxa olindi" : "Nusxa olish"}
              </Button>
            )}
            {!editingPhone && (
              <Button type="button" variant="outline" onClick={() => setEditingPhone(true)}>
                Raqamni o‘zgartirish
              </Button>
            )}
            <Button type="button" variant="outline" disabled={issuing} onClick={() => (investor.has_password ? setConfirmPassword(true) : void issuePassword())}>
              {investor.has_password ? "Yangi parol yaratish" : "Parol yaratish"}
            </Button>
          </div>
        </div>
      )}
      {phoneForm && (
        <form
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={e => {
            e.preventDefault();
            void savePhone();
          }}
        >
          <TextField label="Telefon raqam" className="sm:max-w-xs">
            {fieldId => <PhoneInput id={fieldId} digits={phoneDigits} disabled={savingPhone} onChange={setPhone} />}
          </TextField>
          <SubmitButton variant="outline" busy={savingPhone} disabled={phoneDigits.length !== 9}>
            Raqamni saqlash
          </SubmitButton>
          {editingPhone && (
            <Button type="button" variant="ghost" disabled={savingPhone} onClick={() => { setEditingPhone(false); setPhone(""); }}>
              Bekor qilish
            </Button>
          )}
        </form>
      )}
      {canReset && (
        <Button type="button" variant="outline" className="self-start" disabled={resetting} onClick={() => setConfirmReset(true)}>
          Kirishni qayta sozlash
        </Button>
      )}
      <InlineError message={error} />
      <ConfirmDialog open={confirmPassword} onOpenChange={setConfirmPassword} title="Yangi parol yaratasizmi?" description="Eski parol ishlamay qoladi va investor parol bilan ochgan sessiyalari yopiladi. Kapital va hisobotlar o‘zgarmaydi." confirmLabel="Yangi parol yaratish" busy={issuing} onConfirm={() => void issuePassword()} />
      <ConfirmDialog open={confirmReset} onOpenChange={setConfirmReset} title="Kirishni qayta sozlaysizmi?" description="Ulangan Telegram hisobi uziladi va investorning ochiq sessiyalari yopiladi. U mini ilovaga kirganda telefon raqamini qaytadan tasdiqlaydi. Kapital va hisobotlar o‘zgarmaydi." confirmLabel="Qayta sozlash" destructive busy={resetting} onConfirm={() => void resetSignIn()} />
    </Section>
  );
}
