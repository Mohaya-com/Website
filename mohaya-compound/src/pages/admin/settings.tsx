import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Lock } from "lucide-react";
import { AppShell } from "@/layouts/app-shell";
import { BiometricCard } from "@/features/passkey/ui";
import { QueryState } from "@/components/query-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { useAsync } from "@/hooks/use-async";
import { useSession } from "@/features/auth/session";
import { fetchSettings, updateSetting, type EditableSettingKey, type Settings } from "@/features/management/api";
import { errorText } from "@/features/management/ui";

const KINDS = ["delivery", "visitor", "maintenance"] as const;

function Section({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  return (
    <section className="grid gap-4 rounded-lg border border-line bg-ivory p-4 sm:p-5">
      <div>
        <h2 className="text-lg font-extrabold">{title}</h2>
        {intro ? <p className="mt-1 text-sm text-muted">{intro}</p> : null}
      </div>
      {children}
    </section>
  );
}

function NumberInput({ label, value, onChange, min, max, unit }: { label: string; value: number; onChange: (v: number) => void; min: number; max: number; unit: string }) {
  return (
    <label className="grid gap-1.5 text-sm font-bold">
      {label}
      <span className="flex items-center gap-2">
        <Input type="number" inputMode="numeric" min={min} max={max} value={Number.isFinite(value) ? value : ""} dir="ltr"
          onChange={(e) => onChange(e.target.value === "" ? NaN : Number(e.target.value))} className="num w-28 text-start" />
        <span className="font-normal text-muted">{unit}</span>
      </span>
    </label>
  );
}

/** Each section saves on its own; the success message appears only after the server confirms. */
function useSave<K extends EditableSettingKey>(compoundId: string, key: K) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function save(value: Settings[K], invalid?: string | null) {
    if (invalid) return setMsg({ ok: false, text: invalid });
    setBusy(true);
    setMsg(null);
    try { await updateSetting(compoundId, key, value); setMsg({ ok: true, text: t("manage.settings.saved") }); }
    catch (err) { setMsg({ ok: false, text: errorText(t, err) }); }
    finally { setBusy(false); }
  }
  const footer = (onClick: () => void) => (
    <div className="flex flex-wrap items-center gap-3">
      <Button onClick={onClick} loading={busy}>{t("manage.settings.save")}</Button>
      {msg ? <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-sm font-bold text-success" : "text-sm font-bold text-error"}>{msg.text}</p> : null}
    </div>
  );
  return { save, footer };
}

const inRange = (v: number, min: number, max: number) => Number.isInteger(v) && v >= min && v <= max;

function Editor({ compoundId, s }: { compoundId: string; s: Settings }) {
  const { t } = useTranslation();
  const [thr, setThr] = useState(s["visit.thresholds"]);
  const [hours, setHours] = useState(s["invitation.max_validity_hours"]);
  const [fields, setFields] = useState(s["delivery.optional_fields"]);
  const [ret, setRet] = useState(s["retention.days"]);
  const thrSave = useSave(compoundId, "visit.thresholds");
  const hoursSave = useSave(compoundId, "invitation.max_validity_hours");
  const fieldsSave = useSave(compoundId, "delivery.optional_fields");
  const retSave = useSave(compoundId, "retention.days");
  const min = t("manage.settings.minutes");
  const days = t("manage.settings.days");

  const thrInvalid = KINDS.some((k) => !inRange(thr[k].warning, 1, 1440) || !inRange(thr[k].escalation, 2, 2880) || thr[k].warning >= thr[k].escalation)
    ? t("manage.settings.thresholdsInvalid") : null;
  const retInvalid = !inRange(ret.visits, 30, 1825) || !inRange(ret.identity_after_last_visit, 1, 365) || !inRange(ret.notifications, 7, 365)
    ? t("manage.settings.retentionInvalid") : null;

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Section title={t("manage.settings.timers")} intro={t("manage.settings.timersIntro")}>
        <div className="grid gap-4">
          {KINDS.map((k) => (
            <fieldset key={k} className="grid gap-3 border-b border-line pb-4 last:border-0 last:pb-0 sm:grid-cols-[10rem_1fr_1fr] sm:items-end">
              <legend className="sr-only">{t(`reports.kinds.${k}`)}</legend>
              <span aria-hidden="true" className="font-bold sm:pb-3">{t(`reports.kinds.${k}`)}</span>
              <NumberInput label={t("manage.settings.warning")} unit={min} min={1} max={1440} value={thr[k].warning} onChange={(v) => setThr({ ...thr, [k]: { ...thr[k], warning: v } })} />
              <NumberInput label={t("manage.settings.escalation")} unit={min} min={2} max={2880} value={thr[k].escalation} onChange={(v) => setThr({ ...thr, [k]: { ...thr[k], escalation: v } })} />
            </fieldset>
          ))}
        </div>
        {thrSave.footer(() => thrSave.save(thr, thrInvalid))}
      </Section>

      <div className="grid content-start gap-4">
        <Section title={t("manage.settings.passes")} intro={t("manage.settings.passesIntro")}>
          <NumberInput label={t("manage.settings.maxHours")} unit={t("manage.settings.hours")} min={1} max={72} value={hours} onChange={setHours} />
          {hoursSave.footer(() => hoursSave.save(hours, inRange(hours, 1, 72) ? null : t("manage.settings.hoursInvalid")))}
        </Section>

        <Section title={t("manage.settings.deliveryFields")} intro={t("manage.settings.deliveryFieldsIntro")}>
          <div className="grid gap-2 sm:grid-cols-2">
            {(["company", "nationality", "vehicle", "mobile"] as const).map((f) => (
              <Checkbox key={f} label={t(`manage.settings.fields.${f}`)} checked={fields[f]} onChange={(e) => setFields({ ...fields, [f]: e.target.checked })} />
            ))}
          </div>
          {fieldsSave.footer(() => fieldsSave.save(fields))}
        </Section>
      </div>

      <Section title={t("manage.settings.retention")} intro={t("manage.settings.retentionIntro")}>
        <div className="grid gap-4 sm:grid-cols-3">
          <NumberInput label={t("manage.settings.retVisits")} unit={days} min={30} max={1825} value={ret.visits} onChange={(v) => setRet({ ...ret, visits: v })} />
          <NumberInput label={t("manage.settings.retIdentity")} unit={days} min={1} max={365} value={ret.identity_after_last_visit} onChange={(v) => setRet({ ...ret, identity_after_last_visit: v })} />
          <NumberInput label={t("manage.settings.retNotifications")} unit={days} min={7} max={365} value={ret.notifications} onChange={(v) => setRet({ ...ret, notifications: v })} />
        </div>
        {retSave.footer(() => retSave.save(ret, retInvalid))}
      </Section>

      <Section title={t("manage.settings.locked")} intro={t("manage.settings.lockedIntro")}>
        <ul className="grid gap-3">
          {([
            ["identity", s["identity.capture_enabled"]],
            ["mfa", s["security.require_admin_mfa"]],
          ] as const).map(([k, on]) => (
            <li key={k} className="flex items-start gap-3 rounded-md bg-paper p-3">
              <Lock aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-muted" />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-bold">
                  {t(`manage.settings.lockedItems.${k}`)}
                  <Badge tone={on ? "success" : "neutral"}>{t(on ? "manage.settings.on" : "manage.settings.off")}</Badge>
                </p>
                <p className="mt-0.5 text-sm text-muted">{t(`manage.settings.lockedItems.${k}Note`)}</p>
              </div>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

export default function AdminSettingsPage() {
  const { t } = useTranslation();
  const { membership } = useSession();
  const compoundId = membership?.compound_id ?? "";
  const q = useAsync(() => fetchSettings(compoundId), [compoundId]);
  return (
    <AppShell role="ADMIN" title={t("manage.settings.title")}>
      <div className="grid min-w-0 grid-cols-1 gap-4">
        <QueryState loading={q.loading && !q.data} error={q.error} onRetry={q.reload}>
          {q.data ? <Editor compoundId={compoundId} s={q.data} /> : null}
        </QueryState>
        <BiometricCard className="max-w-[720px]" />
      </div>
    </AppShell>
  );
}
