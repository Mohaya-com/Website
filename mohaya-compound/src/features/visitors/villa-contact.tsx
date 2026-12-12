import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { MessageCircle, Phone, UserRound } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { fetchVillaContact, VisitorError, type VillaContact } from "./api";

/**
 * Shows the guard who lives in a villa (name + call button) once the number stops changing.
 * With `whatsappText`, each resident also gets a free one-tap wa.me button that opens WhatsApp
 * on the guard's phone with the message prefilled (no paid API; the guard presses send).
 */
export function VillaContactCard({ compoundId, villa, showUnknown = true, whatsappText, title }: { compoundId: string; villa: string; showUnknown?: boolean; whatsappText?: string; title?: string }) {
  const { t } = useTranslation();
  const [state, setState] = useState<{ villa: string; data?: VillaContact; error?: string } | null>(null);

  useEffect(() => {
    if (!villa || !compoundId) return;
    let live = true;
    const h = setTimeout(async () => {
      try {
        const data = await fetchVillaContact(compoundId, villa);
        if (live) setState({ villa, data });
      } catch (err) {
        if (live) setState({ villa, error: err instanceof VisitorError ? err.message : "UNKNOWN" });
      }
    }, 600);
    return () => { live = false; clearTimeout(h); };
  }, [compoundId, villa]);

  if (!villa || !state || state.villa !== villa) return null;
  if (state.error) {
    return state.error === "VILLA_NOT_FOUND" && !showUnknown ? null : (
      <p className="text-sm font-bold text-error">{t(`villaContact.errors.${state.error}`, { defaultValue: t("villaContact.errors.UNKNOWN") })}</p>
    );
  }
  const people = state.data!.residents;
  return (
    <section aria-label={t("villaContact.title", { villa })} className="grid gap-2 rounded-lg border border-line bg-paper p-3">
      <h3 className="text-sm font-bold text-muted">{title ?? t("villaContact.title", { villa })}</h3>
      {people.length === 0 ? (
        <p className="text-sm font-bold text-[#7a5416]">{t("villaContact.none")}</p>
      ) : (
        <ul className="grid gap-2">
          {people.map((p, i) => (
            <li key={i} className={whatsappText ? "grid gap-2" : "flex items-center justify-between gap-3"}>
              <span className="flex min-w-0 flex-1 items-center gap-2">
                <UserRound aria-hidden="true" className="size-5 shrink-0 text-muted" />
                <span className="grid min-w-0 justify-items-start gap-0.5">
                  <span className="max-w-full truncate font-bold">{p.full_name}</span>
                  {p.mobile ? <span className="num text-sm text-muted" dir="ltr">{p.mobile.replace(/^\+966/, "0")}</span> : null}
                  {p.is_primary ? <Badge tone="info" className="whitespace-nowrap">{t("villaContact.primary")}</Badge> : null}
                </span>
              </span>
              {p.mobile ? (
                <span className={whatsappText ? "flex gap-2" : "flex shrink-0 gap-2"}>
                  {whatsappText && /^\+9665\d{8}$/.test(p.mobile) ? (
                    <a
                      href={`https://wa.me/${p.mobile.slice(1)}?text=${encodeURIComponent(whatsappText)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={t("villaContact.whatsappTo", { name: p.full_name })}
                      className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md bg-[#1f7a4d] px-4 font-bold text-white"
                    >
                      <MessageCircle aria-hidden="true" className="size-4" />{t("villaContact.whatsapp")}
                    </a>
                  ) : null}
                  <a href={`tel:${p.mobile}`} className="inline-flex min-h-11 items-center gap-2 rounded-md border border-line bg-ivory px-4 font-bold text-primary">
                    <Phone aria-hidden="true" className="size-4" />{t("villaContact.call")}
                  </a>
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
