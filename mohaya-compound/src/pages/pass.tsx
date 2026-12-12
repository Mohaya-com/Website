import { useParams } from "react-router";
import { useTranslation } from "react-i18next";
import { CalendarClock, Home, MapPin, UserRound } from "lucide-react";
import { PublicLayout } from "@/layouts/public-layout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { QrCode } from "@/components/qr-code";
import { QueryState } from "@/components/query-state";
import { useAsync } from "@/hooks/use-async";
import { useLanguage } from "@/hooks/use-language";
import { formatDate, formatTime } from "@/lib/datetime";
import { extractToken, fetchPass, passUrl, type InvitationStatus } from "@/features/visitors/api";

const TONE: Record<InvitationStatus, "success" | "warning" | "error" | "neutral" | "info"> = {
  active: "success", pending_approval: "warning", used: "info", cancelled: "error", expired: "neutral", declined: "error",
};

/** Public digital visitor pass. No login, no personal data beyond what the host entered for this visit. */
export default function PassPage() {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  const { token: raw = "" } = useParams();
  const token = extractToken(raw);
  const q = useAsync(() => (token ? fetchPass(token) : Promise.resolve(null)), [token]);
  const p = q.data;

  return (
    <PublicLayout>
      <main id="main" className="mx-auto grid w-[min(480px,calc(100%-28px))] gap-4 py-6">
        <QueryState loading={q.loading} error={q.error} onRetry={q.reload}>
          {!p || !token ? (
            <section className="rounded-lg border border-line bg-ivory p-6 text-center">
              <h1 className="text-2xl font-extrabold">{t("pass.notFound")}</h1>
              <p className="mt-2 text-muted">{t("pass.notFoundBody")}</p>
            </section>
          ) : (
            <article aria-labelledby="pass-h" className="overflow-hidden rounded-xl border border-line bg-ivory shadow-sm">
              <header className="bg-primary px-5 py-4 text-white">
                <p className="text-sm text-[#cddbd0]">{t("pass.title")}</p>
                <h1 id="pass-h" className="text-xl font-extrabold">{lang === "ar" ? p.compound_name_ar : p.compound_name_en}</h1>
              </header>
              <div className="grid justify-items-center gap-3 px-5 pt-5">
                <Badge tone={TONE[p.status]}>{t(`invites.status.${p.status}`)}</Badge>
                {p.status === "active" ? (
                  <>
                    <QrCode value={passUrl(token)} label={t("pass.title")} className="max-w-72 border border-line" />
                    <p className="text-sm font-bold">{t("pass.showAtGate")}</p>
                  </>
                ) : null}
              </div>
              <dl className="grid gap-3 p-5">
                <div className="flex items-center gap-3"><UserRound aria-hidden="true" className="size-5 shrink-0 text-muted" /><dt className="sr-only">{t("pass.visitor")}</dt><dd className="font-bold">{p.visitor_name}</dd></div>
                <div className="flex items-center gap-3"><Home aria-hidden="true" className="size-5 shrink-0 text-muted" /><dt className="sr-only">{t("pass.villa")}</dt><dd className="num">{t("resident.villaLabel", { villa: p.villa_number })}</dd></div>
                <div className="flex items-center gap-3"><CalendarClock aria-hidden="true" className="size-5 shrink-0 text-muted" /><dt className="sr-only">{t("pass.when")}</dt>
                  <dd className="num">{t("invites.validWindow", { date: formatDate(p.valid_from, lang), from: formatTime(p.valid_from, lang), to: formatTime(p.valid_until, lang) })}</dd></div>
              </dl>
              {p.maps_url ? (
                <div className="px-5 pb-5">
                  <Button variant="secondary" size="lg" className="w-full" asChild>
                    <a href={p.maps_url} target="_blank" rel="noopener noreferrer"><MapPin aria-hidden="true" />{t("pass.directions")}</a>
                  </Button>
                </div>
              ) : null}
              <p className="border-t border-line px-5 py-3 text-center text-xs text-muted">{t("pass.privacy")}</p>
            </article>
          )}
        </QueryState>
      </main>
    </PublicLayout>
  );
}
