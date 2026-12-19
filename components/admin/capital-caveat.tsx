import { InfoIcon } from "lucide-react";
import { Notice } from "./kit";

const text = "Bo‘sh kapital faqat shu tizimga kiritilgan qaydlar bo‘yicha hisoblangan. Tizimgacha tuzilgan shartnomalardagi mablag‘ ayirilmagan, shuning uchun haqiqiy bo‘sh pul bundan kam bo‘lishi mumkin. Biriktirishdan oldin haqiqiy qoldiqni tekshiring.";

/**
 * Free capital is computed from the records in this system only: contributions minus funding
 * that is still outstanding. Contracts made before the system was in use are not entered, so the
 * money tied up in them is not subtracted and the real free cash can be much lower.
 * `inline`: a quiet footnote under report figures; the default Notice is for the moment of
 * allocating capital, where it has to be read.
 * norman: fixed warning, remove once the historical contracts or an agreed opening position are entered.
 */
export function CapitalCaveat({ inline }: { inline?: boolean }) {
  if (inline)
    return (
      <p className="flex items-start gap-2 text-xs text-pretty text-muted-foreground">
        <InfoIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
        <span>{text}</span>
      </p>
    );
  return <Notice>{text}</Notice>;
}
