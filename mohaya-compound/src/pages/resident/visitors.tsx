import { useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { BellRing, Check, Plus, QrCode as QrIcon, X } from "lucide-react";
import { AppShell } from "@/layouts/app-shell";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { QueryState } from "@/components/query-state";
import { useAsync } from "@/hooks/use-async";
import { useLanguage } from "@/hooks/use-language";
import { formatDate, formatTime } from "@/lib/datetime";
import { cancelInvitation, decideGateRequest, fetchMyInvitations, type Invitation, type InvitationStatus } from "@/features/visitors/api";
import { PassSheet } from "./pass-sheet";

const TONE: Record<InvitationStatus, "success" | "warning" | "error" | "neutral" | "info"> = {
  active: "success", pending_approval: "warning", used: "info", cancelled: "neutral", expired: "neutral", declined: "error",
};

function GateRequestCard({ r, onDone }: { r: Invitation; onDone: (msg: string) => void }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState<"allow" | "decline" | null>(null);
  const [error, setError] = useState(false);
  async function decide(approve: boolean) {
    setBusy(approve ? "allow" : "decline");
    setError(false);
    try {
      await decideGateRequest(r.id, approve);
      onDone(approve ? t("invites.allowed") : t("invites.declined"));
    } catch {
      setError(true);
    } finally {
      setBusy(null);
    }
  }
  return (
    <li aria-live="polite" className="rounded-lg border border-[#e3cf9f] bg-warning-soft p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-md bg-ivory"><BellRing aria-hidden="true" className="size-5 text-warning" /></span>
        <p className="min-w-0 flex-1 font-bold leading-snug">{t("invites.requestBody", { name: r.visitor_name })}</p>
      </div>
      <div className="mt-3 grid gap-2 sm:flex">
        <Button onClick={() => decide(true)} loading={busy === "allow"} disabled={busy !== null} className="sm:min-w-44"><Check aria-hidden="true" />{t("invites.allow")}</Button>
        <Button variant="secondary" onClick={() => decide(false)} loading={busy === "decline"} disabled={busy !== null}><X aria-hidden="true" />{t("invites.decline")}</Button>
      </div>
      {error ? <p role="alert" className="mt-2 text-sm font-bold text-error">{t("auth.errors.NETWORK")}</p> : null}
    </li>
  );
}

function InvitationRow({ inv, onShow, onCancel }: { inv: Invitation; onShow?: () => void; onCancel?: () => void }) {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  return (
    <li className="flex flex-wrap items-center gap-3 border-b border-line py-3 last:border-0 sm:flex-nowrap">
      <div className="min-w-0 flex-1 basis-48">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="truncate">{inv.visitor_name}</strong>
          <Badge tone={TONE[inv.status]}>{t(`invites.status.${inv.status}`)}</Badge>
        </div>
        <p className="num mt-1 text-xs text-muted">
          {t("invites.validWindow", { date: formatDate(inv.valid_from, lang), from: formatTime(inv.valid_from, lang), to: formatTime(inv.valid_until, lang) })}
        </p>
      </div>
      {onShow || onCancel ? (
        <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:flex-nowrap">
          {onShow ? <Button size="sm" variant="secondary" onClick={onShow} className="flex-1 sm:flex-none"><QrIcon aria-hidden="true" />{t("invites.showPass")}</Button> : null}
          {onCancel ? <Button size="sm" variant="quiet" onClick={onCancel} className="flex-1 sm:flex-none">{t("invites.cancel")}</Button> : null}
        </div>
      ) : null}
    </li>
  );
}

export default function ResidentVisitorsPage() {
  const { t } = useTranslation();
  const q = useAsync(fetchMyInvitations, []);
  const [toast, setToast] = useState<string | null>(null);
  const [showing, setShowing] = useState<Invitation | null>(null);

  async function cancel(inv: Invitation) {
    if (!window.confirm(t("invites.cancelConfirm", { name: inv.visitor_name }))) return;
    try {
      await cancelInvitation(inv.id);
      setToast(t("invites.cancelled"));
    } catch {
      setToast(t("auth.errors.NETWORK"));
    }
    void q.reload();
  }

  return (
    <AppShell role="RESIDENT" title={t("invites.title")}>
      <div className="mx-auto grid w-full max-w-[760px] grid-cols-1 gap-5">
        <Button size="lg" asChild className="w-full sm:w-auto sm:justify-self-start">
          <Link to="/resident/visitors/new"><Plus aria-hidden="true" />{t("invites.invite")}</Link>
        </Button>

        {toast ? <p role="status" className="rounded-md bg-[#dcefe8] p-3 text-sm font-bold text-[#0f6450]">{toast}</p> : null}

        <QueryState loading={q.loading && !q.data} error={q.error} onRetry={q.reload}>
          {q.data && q.data.requests.length > 0 ? (
            <section aria-labelledby="req-h" className="grid gap-3">
              <h2 id="req-h" className="text-lg font-extrabold">{t("invites.requestsTitle")}</h2>
              <ul className="grid gap-3">
                {q.data.requests.map((r) => <GateRequestCard key={r.id} r={r} onDone={(m) => { setToast(m); void q.reload(); }} />)}
              </ul>
            </section>
          ) : null}

          <section aria-labelledby="up-h" className="rounded-lg border border-line bg-ivory p-4 sm:p-5">
            <h2 id="up-h" className="text-lg font-extrabold">{t("invites.upcoming")}</h2>
            {q.data?.upcoming.length ? (
              <ul className="mt-1">
                {q.data.upcoming.map((inv) => (
                  <InvitationRow key={inv.id} inv={inv} onShow={() => setShowing(inv)} onCancel={() => cancel(inv)} />
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-muted">{t("invites.empty")}</p>
            )}
          </section>

          {q.data?.past.length ? (
            <section aria-labelledby="past-h" className="rounded-lg border border-line bg-ivory p-4 sm:p-5">
              <h2 id="past-h" className="text-lg font-extrabold">{t("invites.past")}</h2>
              <ul className="mt-1">{q.data.past.map((inv) => <InvitationRow key={inv.id} inv={inv} />)}</ul>
            </section>
          ) : null}
        </QueryState>
      </div>
      {showing ? <PassSheet invitation={showing} onClose={() => setShowing(null)} /> : null}
    </AppShell>
  );
}
