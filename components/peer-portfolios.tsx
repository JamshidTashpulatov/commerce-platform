"use client";

import { useCallback, useEffect, useState } from "react";
import { CardList, CardListItem, Money, RefreshButton, Section, TableFrame, errorText } from "@/components/admin/kit";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { staffFetch } from "@/lib/staff-client";

type Peer = { account_id: string; name: string; principal: string; allocated: string; returned: string; outstanding: string; available: string; distributed: string };

/** Other investors' portfolios, shown only when the administrator allows it. Read-only. */
export function PeerPortfolios() {
  const [data, setData] = useState<{ enabled: boolean; items: Peer[] } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      setData(await staffFetch<{ enabled: boolean; items: Peer[] }>("/api/investor/portfolios"));
    } catch (e) {
      setData(null);
      setError(errorText(e, "Portfoliolar yuklanmadi"));
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    void load();
    const visible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", visible);
    return () => document.removeEventListener("visibilitychange", visible);
  }, [load]);

  // As before the redesign: a failed read (outage, lapsed session) hides the section instead of showing an error card.
  if (error || !data?.enabled) return null;
  return (
    <Section title="Boshqa investorlar" description="Faqat ko‘rish uchun. Faqat tasdiqlangan boshlang‘ich qaytimlar hisobga olingan." action={<RefreshButton busy={busy} onClick={() => void load()} />}>
      {data.items.length ? (
        <>
          <div className="hidden sm:block">
            <TableFrame>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Investor</TableHead>
                    <TableHead className="text-right">Asosiy kapital</TableHead>
                    <TableHead className="text-right">Aylanmada</TableHead>
                    <TableHead className="text-right">Bo‘sh</TableHead>
                    <TableHead className="text-right">Foyda qaydlari</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map(i => (
                    <TableRow key={i.account_id}>
                      <TableCell className="font-medium">{i.name}</TableCell>
                      {[i.principal, i.outstanding, i.available, i.distributed].map((v, n) => (
                        <TableCell key={n} className="text-right">
                          <Money value={v} />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableFrame>
          </div>
          <CardList label="Boshqa investorlar">
            {data.items.map(i => (
              <CardListItem key={i.account_id} title={i.name} meta={<span>Aylanmada <Money value={i.outstanding} /></span>} value={<Money value={i.principal} />} valueHint={<>Bo‘sh <Money value={i.available} /></>} />
            ))}
          </CardList>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">Boshqa investorlar yo‘q.</p>
      )}
    </Section>
  );
}
