import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { CheckCircle2, UserCheck } from "lucide-react";
import { AppShell } from "@/layouts/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Alert } from "@/components/ui/alert";
import { normalizeSaudiMobile } from "@/lib/digits";
import { createInvitation, fetchMyInvitations, VisitorError } from "@/features/visitors/api";
import { SharePanel } from "./pass-sheet";

/** Every invitation is valid for 24 hours and admits the visitor once (owner rule 2026-12-12). */
const HOURS = 24;

/** Today's date in the compound's time zone (Asia/Riyadh, UTC+3, no DST). */
const todayRiyadh = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);

/** The pass starts at the beginning of the chosen day, or now when the chosen day is today. */
function startOf(date: string): Date {
  const dayStart = new Date(`${date}T00:00:00+03:00`);
  return dayStart.getTime() < Date.now() ? new Date() : dayStart;
}

export default function InviteNewPage() {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [date, setDate] = useState(todayRiyadh);
  // Name filled from this villa's own earlier invitations for the same mobile (nothing compound-wide).
  const [known, setKnown] = useState<string | null>(null);
  const normalized = normalizeSaudiMobile(mobile);
  useEffect(() => {
    if (!normalized) { setKnown(null); return; }
    let alive = true;
    fetchMyInvitations()
      .then((r) => {
        if (!alive) return;
        const hit = [...r.upcoming, ...r.past].find((i) => i.visitor_mobile === normalized && i.visitor_name.trim());
        setKnown(hit ? hit.visitor_name : null);
        if (hit) setName((cur) => (cur.trim() ? cur : hit.visitor_name));
      })
      .catch(() => { if (alive) setKnown(null); });
    return () => { alive = false; };
  }, [normalized]);
  const [errors, setErrors] = useState<{ name?: string; mobile?: string; when?: string; server?: string }>({});
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ token: string; name: string; validFrom: string; mobile: string } | null>(null);
  const requestId = useRef(crypto.randomUUID());

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs: typeof errors = {};
    if (name.trim().length < 2) errs.name = t("invites.errors.nameTooShort");
    const m = normalizeSaudiMobile(mobile);
    if (!m) errs.mobile = t("invites.errors.mobileInvalid");
    const validFrom = startOf(date);
    if (!date || Number.isNaN(validFrom.getTime()) || date < todayRiyadh()) errs.when = t("invites.errors.past");
    else if (validFrom.getTime() > Date.now() + 30 * 86400_000) errs.when = t("invites.errors.tooFar");
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const r = await createInvitation({ visitorName: name.trim(), mobile: m!, validFrom: validFrom.toISOString(), hours: HOURS, clientRequestId: requestId.current });
      setCreated({ token: r.token, name: name.trim(), validFrom: validFrom.toISOString(), mobile: m! });
    } catch (err) {
      const code = err instanceof VisitorError ? err.message : "UNKNOWN";
      setErrors({ server: t(`invites.errors.${code}`, { defaultValue: t("invites.errors.UNKNOWN") }) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell role="RESIDENT" title={t("invites.newTitle")}>
      <div className="mx-auto grid w-full max-w-[560px] grid-cols-1 gap-5">
        {created ? (
          <section aria-live="polite" className="grid gap-4 rounded-lg border border-line bg-ivory p-5 text-center sm:p-6">
            <CheckCircle2 aria-hidden="true" className="mx-auto size-12 text-success" strokeWidth={1.5} />
            <h2 className="text-2xl font-extrabold">{t("invites.createdTitle")}</h2>
            <p className="text-muted">{t("invites.createdBody", { name: created.name })}</p>
            <SharePanel token={created.token} visitorName={created.name} validFrom={created.validFrom} mobile={created.mobile} />
            <Button size="lg" variant="light" asChild><Link to="/resident/visitors">{t("invites.done")}</Link></Button>
          </section>
        ) : (
          <form onSubmit={submit} noValidate className="grid gap-4 rounded-lg border border-line bg-ivory p-4 sm:p-6">
            <Field label={t("invites.visitorMobile")} hint={t("invites.mobileHint")} error={errors.mobile} required>
              {({ id, describedBy, invalid }) => (
                <Input id={id} aria-describedby={describedBy} aria-invalid={invalid} value={mobile} onChange={(e) => setMobile(e.target.value)} type="tel" inputMode="tel" autoComplete="off" dir="ltr" className="num text-start" />
              )}
            </Field>
            {known ? (
              <p role="status" className="-mt-2 flex items-center gap-2 rounded-sm bg-sage px-3 py-2 text-xs font-bold text-primary">
                <UserCheck aria-hidden="true" className="size-4 shrink-0" />
                {t("invites.knownVisitor")}
              </p>
            ) : null}
            <Field label={t("invites.visitorName")} error={errors.name} required>
              {({ id, describedBy, invalid }) => (
                <Input id={id} aria-describedby={describedBy} aria-invalid={invalid} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
              )}
            </Field>
            <Field label={t("invites.date")} hint={t("invites.validityRule")} error={errors.when} required>
              {({ id, describedBy, invalid }) => (
                <Input id={id} aria-describedby={describedBy} aria-invalid={invalid} type="date" min={todayRiyadh()} value={date} onChange={(e) => setDate(e.target.value)} />
              )}
            </Field>
            {errors.server ? <Alert tone="error" title={errors.server} /> : null}
            <Button type="submit" size="lg" loading={busy}>{t("invites.create")}</Button>
          </form>
        )}
      </div>
    </AppShell>
  );
}
