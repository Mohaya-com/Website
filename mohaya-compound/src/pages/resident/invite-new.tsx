import { useRef, useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { CheckCircle2 } from "lucide-react";
import { AppShell } from "@/layouts/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Alert } from "@/components/ui/alert";
import { normalizeSaudiMobile } from "@/lib/digits";
import { cn } from "@/lib/utils";
import { createInvitation, VisitorError } from "@/features/visitors/api";
import { SharePanel } from "./pass-sheet";

const HOURS = [2, 4, 8, 24] as const;

/** Today's date and the next half hour in the compound's time zone (Asia/Riyadh, UTC+3, no DST). */
function defaults() {
  const riyadh = new Date(Date.now() + 3 * 3600_000);
  riyadh.setUTCMinutes(Math.ceil((riyadh.getUTCMinutes() + 1) / 30) * 30, 0, 0);
  const iso = riyadh.toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}

export default function InviteNewPage() {
  const { t } = useTranslation();
  const d = defaults();
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [date, setDate] = useState(d.date);
  const [time, setTime] = useState(d.time);
  const [hours, setHours] = useState<(typeof HOURS)[number]>(4);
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
    const validFrom = new Date(`${date}T${time}:00+03:00`);
    if (Number.isNaN(validFrom.getTime()) || validFrom.getTime() < Date.now() - 15 * 60_000) errs.when = t("invites.errors.past");
    else if (validFrom.getTime() > Date.now() + 30 * 86400_000) errs.when = t("invites.errors.tooFar");
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const r = await createInvitation({ visitorName: name.trim(), mobile: m!, validFrom: validFrom.toISOString(), hours, clientRequestId: requestId.current });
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
            <Field label={t("invites.visitorName")} error={errors.name} required>
              {({ id, describedBy, invalid }) => (
                <Input id={id} aria-describedby={describedBy} aria-invalid={invalid} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
              )}
            </Field>
            <Field label={t("invites.visitorMobile")} hint={t("invites.mobileHint")} error={errors.mobile} required>
              {({ id, describedBy, invalid }) => (
                <Input id={id} aria-describedby={describedBy} aria-invalid={invalid} value={mobile} onChange={(e) => setMobile(e.target.value)} type="tel" inputMode="tel" autoComplete="off" dir="ltr" className="num text-start" />
              )}
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t("invites.date")} required>
                {({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}
              </Field>
              <Field label={t("invites.time")} required>
                {({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} type="time" value={time} onChange={(e) => setTime(e.target.value)} />}
              </Field>
            </div>
            {errors.when ? <p role="alert" className="-mt-2 text-xs font-bold text-error">{errors.when}</p> : null}
            <fieldset className="grid gap-2">
              <legend className="mb-1.5 text-sm font-bold">{t("invites.validity")}</legend>
              <div className="grid grid-cols-4 gap-1.5 rounded-md bg-mist p-1.5">
                {HOURS.map((h) => (
                  <label key={h} className={cn("grid min-h-11 cursor-pointer place-items-center rounded-sm px-1 text-center text-sm font-bold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus", hours === h ? "bg-primary text-white" : "text-ink")}>
                    <input type="radio" name="hours" value={h} checked={hours === h} onChange={() => setHours(h)} className="sr-only" />
                    {t(`invites.validityOptions.h${h}`)}
                  </label>
                ))}
              </div>
            </fieldset>
            {errors.server ? <Alert tone="error" title={errors.server} /> : null}
            <Button type="submit" size="lg" loading={busy}>{t("invites.create")}</Button>
          </form>
        )}
      </div>
    </AppShell>
  );
}
