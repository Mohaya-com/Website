import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Copy, MessageCircle, MessageSquareText, Share2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { QrCode } from "@/components/qr-code";
import { useSession } from "@/features/auth/session";
import { useAsync } from "@/hooks/use-async";
import { useLanguage } from "@/hooks/use-language";
import { formatDate, formatTime } from "@/lib/datetime";
import { invitationToken, passUrl, type Invitation } from "@/features/visitors/api";

/** QR + send to the visitor's own number (wa.me / sms:, no paid API) + native share / copy link. */
export function SharePanel({ token, visitorName, validFrom, mobile }: { token: string; visitorName: string; validFrom: string; mobile?: string | null }) {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  const { membership } = useSession();
  const [copied, setCopied] = useState(false);
  const url = passUrl(token);
  const text = t("invites.shareText", {
    compound: lang === "ar" ? membership?.compound_name_ar : membership?.compound_name_en,
    villa: membership?.villa_number ?? "",
    when: `${formatDate(validFrom, lang)} ${formatTime(validFrom, lang)}`,
    url,
  }) + (membership?.maps_url ? `\n${t("invites.shareMap", { url: membership.maps_url })}` : "");
  const intl = mobile && /^\+9665\d{8}$/.test(mobile) ? mobile : null;

  async function nativeShare() {
    try {
      await navigator.share({ title: t("pass.title"), text, url });
    } catch {
      /* user cancelled */
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="grid justify-items-center gap-4">
      <QrCode value={url} label={t("pass.title") + " — " + visitorName} />
      <p className="text-xs text-muted">{t("pass.privacy")}</p>
      {intl ? (
        <div className="grid w-full gap-2">
          <Button size="lg" asChild>
            <a href={`https://wa.me/${intl.slice(1)}?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer">
              <MessageCircle aria-hidden="true" />{t("invites.sendWhatsapp")}
            </a>
          </Button>
          <Button variant="secondary" asChild>
            <a href={`sms:${intl}?&body=${encodeURIComponent(text)}`}>
              <MessageSquareText aria-hidden="true" />{t("invites.sendSms")}
            </a>
          </Button>
          <p className="num text-center text-xs text-muted" dir="ltr">{intl}</p>
        </div>
      ) : null}
      {intl ? <p className="text-sm font-bold text-muted">{t("invites.orShare")}</p> : null}
      <div className="grid w-full gap-2 sm:grid-cols-3">
        {typeof navigator !== "undefined" && "share" in navigator ? (
          <Button onClick={nativeShare}><Share2 aria-hidden="true" />{t("invites.share")}</Button>
        ) : null}
        <Button variant="secondary" asChild>
          <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer">
            <MessageCircle aria-hidden="true" />{t("invites.whatsapp")}
          </a>
        </Button>
        <Button variant="secondary" onClick={copy}><Copy aria-hidden="true" />{t("invites.copy")}</Button>
      </div>
      <p role="status" className="min-h-5 text-sm font-bold text-success">{copied ? t("invites.copied") : ""}</p>
    </div>
  );
}

export function PassSheet({ invitation, onClose }: { invitation: Invitation; onClose: () => void }) {
  const { t } = useTranslation();
  const tokenQ = useAsync(() => invitationToken(invitation.id), [invitation.id]);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 grid place-items-end bg-forest/50 sm:place-items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pass-sheet-h"
        onClick={(e) => e.stopPropagation()}
        className="pb-safe-5 max-h-[92dvh] w-full overflow-y-auto rounded-t-xl bg-paper p-5 sm:max-w-md sm:rounded-xl"
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 id="pass-sheet-h" className="text-lg font-extrabold">{invitation.visitor_name}</h2>
          <button ref={closeRef} type="button" onClick={onClose} aria-label={t("common.close")} className="grid size-11 place-items-center rounded-full border border-line">
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>
        {tokenQ.data ? (
          <SharePanel token={tokenQ.data} visitorName={invitation.visitor_name} validFrom={invitation.valid_from} mobile={invitation.visitor_mobile} />
        ) : tokenQ.error ? (
          <p role="alert" className="text-error">{t("auth.errors.NETWORK")}</p>
        ) : (
          <div role="status" aria-label={t("common.loading")} className="mx-auto aspect-square w-full max-w-64 animate-pulse rounded-md bg-mist" />
        )}
      </div>
    </div>
  );
}
