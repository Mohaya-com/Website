import { useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { Check, ChevronLeft, ClipboardList, Package, QrCode, UserRound, Users, Wrench, X, type LucideIcon } from "lucide-react";
import { AppShell } from "@/layouts/app-shell";
import { Button } from "@/components/ui/button";
import { StatTile } from "@/components/ui/card";
import { QueryState } from "@/components/query-state";
import { useAsync } from "@/hooks/use-async";
import { useLanguage } from "@/hooks/use-language";
import { formatTime } from "@/lib/datetime";
import { useSession } from "@/features/auth/session";
import { fetchResidentDashboard, respondToDelivery, type ResidentDashboard } from "@/features/residents/api";

export function DeliveryAlert({ d, onDone }: { d: ResidentDashboard["active_deliveries"][number]; onDone: () => void }) {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  const [busy, setBusy] = useState<"received" | "not_mine" | null>(null);
  const [error, setError] = useState(false);

  async function respond(r: "received" | "not_mine") {
    setBusy(r);
    setError(false);
    try {
      await respondToDelivery(d.id, r);
      onDone();
    } catch {
      setError(true);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-live="polite" className="rounded-lg border border-[#e3cf9f] bg-warning-soft p-4 min-[380px]:p-5 sm:p-6">
      <div className="flex items-start gap-3 min-[380px]:gap-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-md bg-ivory">
          <Package aria-hidden="true" className="size-6 text-warning" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg leading-snug font-bold">{t("resident.deliveryTitle")}</h2>
          <p className="mt-1 text-sm text-muted">{t("resident.deliveryMeta", { name: d.visitor_name, time: formatTime(d.checked_in_at, lang) })}</p>
          {d.response ? (
            <p className="mt-3 flex items-center gap-2 text-sm font-bold text-success" role="status">
              <Check aria-hidden="true" className="size-4" />
              {d.response === "received" ? t("resident.receivedDone") : t("resident.notMineDone")}
            </p>
          ) : (
            <div className="mt-4 grid gap-2 sm:flex">
              <Button onClick={() => respond("received")} loading={busy === "received"} disabled={busy !== null} className="whitespace-normal text-center sm:min-w-48">
                <Check aria-hidden="true" />
                {t("resident.received")}
              </Button>
              <Button variant="secondary" onClick={() => respond("not_mine")} loading={busy === "not_mine"} disabled={busy !== null} className="whitespace-normal text-center">
                <X aria-hidden="true" />
                {t("resident.notMine")}
              </Button>
            </div>
          )}
          {error ? <p role="alert" className="mt-2 text-sm font-bold text-error">{t("auth.errors.NETWORK")}</p> : null}
        </div>
      </div>
    </section>
  );
}

function ServiceCard({ to, icon: Icon, title, sub }: { to: string; icon: LucideIcon; title: string; sub: string }) {
  return (
    <Link to={to} className="flex min-h-[132px] flex-col items-start gap-3 rounded-lg border border-line bg-ivory p-4 transition-[border-color,transform] hover:-translate-y-0.5 hover:border-[#9eaa91] sm:min-h-[104px] sm:flex-row sm:items-center sm:gap-4 sm:p-5">
      <span className="grid size-12 shrink-0 place-items-center rounded-md border border-sage-line bg-sage">
        <Icon aria-hidden="true" className="size-6" strokeWidth={1.65} />
      </span>
      <span className="min-w-0 flex-1">
        <strong className="block">{title}</strong>
        <small className="block text-[13px] text-muted">{sub}</small>
      </span>
      <ChevronLeft aria-hidden="true" className="hidden size-5 shrink-0 text-muted sm:block ltr:rotate-180" />
    </Link>
  );
}

export default function ResidentDashboardPage() {
  const { t } = useTranslation();
  const { state, membership } = useSession();
  const q = useAsync(fetchResidentDashboard, []);
  const name = state.status === "signed-in" ? (state.context.profile.full_name.split(" ")[0] ?? "") : "";

  return (
    <AppShell role="RESIDENT" title={t("app.nav.home")} unread={q.data?.unread_notifications ?? 0}>
      <div className="mx-auto grid max-w-[1100px] gap-6">
        <div>
          <p className="text-sm text-muted">{t("resident.villaLabel", { villa: membership?.villa_number ?? "" })}</p>
          <h2 className="text-[clamp(26px,3.5vw,36px)] leading-tight font-extrabold">{t("resident.greeting", { name })}</h2>
        </div>

        <QueryState loading={q.loading && !q.data} error={q.error} onRetry={q.reload}>
          {q.data ? (
            <>
              {q.data.active_deliveries.map((d) => (
                <DeliveryAlert key={d.id} d={d} onDone={q.reload} />
              ))}
              <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                <StatTile label={t("resident.stats.expected")} value={q.data.expected_visitors} />
                <StatTile label={t("resident.stats.inside")} value={q.data.visitors_inside} />
                <StatTile label={t("resident.stats.maintenance")} value={q.data.open_maintenance} />
                <StatTile label={t("resident.stats.notifications")} value={q.data.unread_notifications} tone={q.data.unread_notifications ? "warning" : "default"} />
              </div>
            </>
          ) : null}
        </QueryState>

        <section aria-labelledby="services-h">
          <h2 id="services-h" className="mb-3 text-xl font-bold">{t("resident.servicesTitle")}</h2>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
            <ServiceCard to="/resident/visitors/new" icon={QrCode} title={t("resident.services.invite")} sub={t("resident.services.inviteSub")} />
            <ServiceCard to="/resident/requests/new" icon={Wrench} title={t("resident.services.maintenance")} sub={t("resident.services.maintenanceSub")} />
            <ServiceCard to="/resident/deliveries" icon={Package} title={t("resident.services.deliveries")} sub={t("resident.services.deliveriesSub")} />
            <ServiceCard to="/resident/visitors" icon={Users} title={t("resident.services.visitors")} sub={t("resident.services.visitorsSub")} />
            <ServiceCard to="/resident/requests" icon={ClipboardList} title={t("resident.services.requests")} sub={t("resident.services.requestsSub")} />
            <ServiceCard to="/resident/profile" icon={UserRound} title={t("resident.services.profile")} sub={t("resident.services.profileSub")} />
          </div>
        </section>
      </div>
    </AppShell>
  );
}
