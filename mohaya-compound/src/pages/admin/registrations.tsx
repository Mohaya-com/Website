import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Check, UserRoundPlus, X } from "lucide-react";
import { AppShell } from "@/layouts/app-shell";
import { QueryState } from "@/components/query-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAsync } from "@/hooks/use-async";
import { useLanguage } from "@/hooks/use-language";
import { formatDateTime } from "@/lib/datetime";
import { useSession } from "@/features/auth/session";
import { Chips, Pager } from "@/features/reports/ui";
import { fetchRegistrations, reviewRegistration, type RegistrationRow, type RegistrationStatus } from "@/features/management/api";
import { errorText, Mobile, ReasonForm } from "@/features/management/ui";

const LIMIT = 20;
const TONE = { pending: "warning", approved: "success", rejected: "error" } as const;

function RequestCard({ r, onDone }: { r: RegistrationRow; onDone: (msg: string) => void }) {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  const [mode, setMode] = useState<"approve" | "reject" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(approve: boolean, note: string) {
    setBusy(true);
    setError(null);
    try {
      await reviewRegistration(r.id, approve, note);
      onDone(t(approve ? "manage.registrations.approvedMsg" : "manage.registrations.rejectedMsg", { name: r.full_name, villa: r.villa_number }));
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="grid gap-3 rounded-lg border border-line bg-ivory p-4 sm:p-5">
      <div className="flex flex-wrap items-start gap-3">
        <span className="grid size-12 shrink-0 place-items-center rounded-md bg-sage text-lg font-extrabold text-primary num" aria-hidden="true">{r.villa_number}</span>
        <div className="min-w-0 flex-1 basis-48">
          <p className="flex flex-wrap items-center gap-2">
            <strong className="text-lg">{r.full_name}</strong>
            <Badge tone={TONE[r.status]}>{t(`manage.registrations.status.${r.status}`)}</Badge>
          </p>
          <dl className="mt-1 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
            <div className="flex gap-2"><dt className="text-muted">{t("manage.fields.villa")}</dt><dd className="num font-bold">{r.villa_number}</dd></div>
            <div className="flex gap-2"><dt className="text-muted">{t("manage.fields.mobile")}</dt><dd><Mobile value={r.mobile} /></dd></div>
            <div className="flex gap-2"><dt className="text-muted">{t("manage.fields.idLast4")}</dt><dd className="num" dir="ltr">{r.id_last4 ? `•••• ${r.id_last4}` : "—"}</dd></div>
            <div className="flex gap-2"><dt className="text-muted">{t("manage.registrations.submitted")}</dt><dd className="num">{formatDateTime(r.submitted_at, lang)}</dd></div>
          </dl>
          {r.status !== "pending" && r.reviewed_at ? (
            <p className="num mt-2 text-sm text-muted">
              {t("manage.registrations.reviewedBy", { name: r.reviewer_name ?? "—", at: formatDateTime(r.reviewed_at, lang) })}
              {r.review_note ? <> · “{r.review_note}”</> : null}
            </p>
          ) : null}
        </div>
      </div>
      {r.status === "pending" && r.villa_taken ? (
        <p role="note" className="flex items-start gap-2 rounded-md bg-warning-soft p-3 text-sm font-bold text-[#7a5416]">
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />{t("manage.registrations.villaTaken")}
        </p>
      ) : null}
      {r.status === "pending" ? (
        mode === "reject" ? (
          <ReasonForm label={t("manage.registrations.rejectReason")} confirmLabel={t("manage.registrations.reject")} required danger busy={busy} error={error}
            onConfirm={(n) => decide(false, n)} onCancel={() => { setMode(null); setError(null); }} />
        ) : mode === "approve" ? (
          <ReasonForm label={t("manage.registrations.approveNote")} confirmLabel={t("manage.registrations.confirmApprove")} busy={busy} error={error}
            onConfirm={(n) => decide(true, n)} onCancel={() => { setMode(null); setError(null); }} />
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setMode("approve")} disabled={r.villa_taken} className="flex-1 sm:flex-none"><Check aria-hidden="true" />{t("manage.registrations.approve")}</Button>
            <Button variant="quiet" onClick={() => setMode("reject")} className="flex-1 sm:flex-none"><X aria-hidden="true" />{t("manage.registrations.reject")}</Button>
          </div>
        )
      ) : null}
    </li>
  );
}

export default function AdminRegistrationsPage() {
  const { t } = useTranslation();
  const { membership } = useSession();
  const compoundId = membership?.compound_id ?? "";
  const [tab, setTab] = useState<RegistrationStatus>("pending");
  const [offset, setOffset] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => setOffset(0), [tab]);
  const q = useAsync(() => fetchRegistrations(compoundId, tab, LIMIT, offset), [compoundId, tab, offset]);

  return (
    <AppShell role="ADMIN" title={t("manage.registrations.title")}>
      <div className="grid min-w-0 max-w-[1000px] grid-cols-1 gap-4">
        <p className="text-muted">{t("manage.registrations.intro")}</p>
        <Chips label={t("reports.log.filterLabel")} value={tab} onChange={(v) => { setTab(v); setMsg(null); }}
          options={(["pending", "approved", "rejected"] as const).map((s) => ({
            value: s, label: s === "pending" && q.data ? `${t("manage.registrations.tabs.pending")} (${q.data.pending})` : t(`manage.registrations.tabs.${s}`),
          }))} />
        {msg ? <p role="status" className="rounded-md bg-sage p-3 font-bold text-primary">{msg}</p> : null}
        <QueryState loading={q.loading && !q.data} error={q.error} onRetry={q.reload}>
          {q.data ? (
            q.data.items.length === 0 ? (
              <div className="grid justify-items-center gap-2 rounded-lg border border-line bg-ivory p-8 text-center text-muted">
                <UserRoundPlus aria-hidden="true" className="size-8" />
                <p>{t(`manage.registrations.empty.${tab}`)}</p>
              </div>
            ) : (
              <>
                <ul className="grid gap-3">{q.data.items.map((r) => <RequestCard key={r.id} r={r} onDone={(m) => { setMsg(m); void q.reload(); }} />)}</ul>
                <Pager total={q.data.total} limit={LIMIT} offset={offset} onChange={setOffset} />
              </>
            )
          ) : null}
        </QueryState>
      </div>
    </AppShell>
  );
}
