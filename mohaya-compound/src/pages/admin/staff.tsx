import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ShieldCheck, UserCog, UserPlus } from "lucide-react";
import { AppShell } from "@/layouts/app-shell";
import { QueryState } from "@/components/query-state";
import { PasswordInput } from "@/components/password-input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useAsync } from "@/hooks/use-async";
import { useLanguage } from "@/hooks/use-language";
import { formatDate } from "@/lib/datetime";
import { normalizeSaudiMobile, toLatinDigits } from "@/lib/digits";
import { useSession } from "@/features/auth/session";
import { Chips } from "@/features/reports/ui";
import { createStaff, fetchStaff, setAccountStatus, type NewStaff, type StaffRole, type StaffRow } from "@/features/management/api";
import { errorText, Mobile, ReasonForm, selectCls } from "@/features/management/ui";

type Errors = Partial<Record<keyof NewStaff | "confirm", string>>;

function validate(d: NewStaff & { confirm: string }): Errors {
  const e: Errors = {};
  if (d.fullName.trim().length < 3) e.fullName = "nameTooShort";
  if (!/^[a-z0-9._-]{3,40}$/.test(d.username.trim().toLowerCase())) e.username = "usernameInvalid";
  if (d.employeeId.trim() && !/^[A-Z0-9-]{2,20}$/.test(toLatinDigits(d.employeeId).trim().toUpperCase())) e.employeeId = "employeeIdInvalid";
  if (d.mobile.trim() && !normalizeSaudiMobile(d.mobile)) e.mobile = "mobileInvalid";
  if (d.password.length < 8) e.password = "passwordTooShort";
  else if (!(/\p{L}/u.test(d.password) && /\d/.test(toLatinDigits(d.password)))) e.password = "passwordTooWeak";
  if (d.confirm !== d.password) e.confirm = "passwordsDoNotMatch";
  return e;
}

function StaffForm({ compoundId, onDone, onCancel }: { compoundId: string; onDone: (msg: string) => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const [d, setD] = useState<NewStaff & { confirm: string }>({ role: "SECURITY_GUARD", fullName: "", username: "", employeeId: "", mobile: "", password: "", confirm: "" });
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof d) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setD({ ...d, [k]: e.target.value });
  const err = (k: keyof Errors) => (errors[k] ? t(`manage.staff.errors.${errors[k]}`) : undefined);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const v = validate(d);
    setErrors(v);
    if (Object.keys(v).length) return;
    setBusy(true);
    setError(null);
    try {
      const { confirm: _c, ...input } = d;
      void _c;
      await createStaff(compoundId, { ...input, username: input.username.trim().toLowerCase(), employeeId: toLatinDigits(input.employeeId).trim().toUpperCase() });
      onDone(t("manage.staff.created", { name: d.fullName.trim(), username: d.username.trim().toLowerCase() }));
    } catch (x) { setError(errorText(t, x)); } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} noValidate className="grid gap-4 rounded-lg border border-line bg-ivory p-4 sm:p-5">
      <h2 className="text-lg font-extrabold">{t("manage.staff.newTitle")}</h2>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label={t("manage.staff.role")} required>
          {({ id }) => (
            <select id={id} value={d.role} onChange={set("role")} className={selectCls}>
              <option value="SECURITY_GUARD">{t("manage.staff.roles.SECURITY_GUARD")}</option>
              <option value="ADMIN">{t("manage.staff.roles.ADMIN")}</option>
            </select>
          )}
        </Field>
        <Field label={t("manage.fields.fullName")} required error={err("fullName")}>
          {({ id, describedBy, invalid }) => <Input id={id} aria-describedby={describedBy} aria-invalid={invalid || undefined} value={d.fullName} onChange={set("fullName")} autoComplete="off" />}
        </Field>
        <Field label={t("manage.staff.username")} hint={t("manage.staff.usernameHint")} required error={err("username")}>
          {({ id, describedBy, invalid }) => <Input id={id} aria-describedby={describedBy} aria-invalid={invalid || undefined} dir="ltr" className="text-start" value={d.username} onChange={set("username")} autoComplete="off" autoCapitalize="none" spellCheck={false} />}
        </Field>
        <Field label={t("manage.staff.employeeId")} hint={t("manage.staff.employeeIdHint")} error={err("employeeId")}>
          {({ id, describedBy, invalid }) => <Input id={id} aria-describedby={describedBy} aria-invalid={invalid || undefined} dir="ltr" className="num text-start" value={d.employeeId} onChange={set("employeeId")} autoComplete="off" />}
        </Field>
        <Field label={t("manage.fields.mobile")} error={err("mobile")}>
          {({ id, describedBy, invalid }) => <Input id={id} aria-describedby={describedBy} aria-invalid={invalid || undefined} type="tel" inputMode="tel" dir="ltr" className="num text-start" value={d.mobile} onChange={set("mobile")} placeholder="05XXXXXXXX" />}
        </Field>
        <div className="hidden md:block" />
        <Field label={t("manage.staff.password")} hint={t("manage.staff.passwordHint")} required error={err("password")}>
          {({ id, describedBy, invalid }) => <PasswordInput id={id} aria-describedby={describedBy} aria-invalid={invalid || undefined} value={d.password} onChange={set("password")} autoComplete="new-password" />}
        </Field>
        <Field label={t("manage.staff.confirmPassword")} required error={err("confirm")}>
          {({ id, describedBy, invalid }) => <PasswordInput id={id} aria-describedby={describedBy} aria-invalid={invalid || undefined} value={d.confirm} onChange={set("confirm")} autoComplete="new-password" />}
        </Field>
      </div>
      {d.role === "ADMIN" ? <p role="note" className="rounded-md bg-warning-soft p-3 text-sm font-bold text-[#7a5416]">{t("manage.staff.adminMfaNote")}</p> : null}
      <p className="text-sm text-muted">{t("manage.staff.shareNote")}</p>
      {error ? <p role="alert" className="text-sm font-bold text-error">{error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={busy}>{t("manage.staff.create")}</Button>
        <Button type="button" variant="quiet" onClick={onCancel} disabled={busy}>{t("common.cancel")}</Button>
      </div>
    </form>
  );
}

function StaffItem({ s, onChanged }: { s: StaffRow; onChanged: (msg: string) => void }) {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const suspend = s.status === "active";
  const Icon = s.role === "ADMIN" ? UserCog : ShieldCheck;
  return (
    <li className="flex flex-wrap items-center gap-3 border-b border-line p-4 last:border-0">
      <span className="grid size-11 shrink-0 place-items-center rounded-md bg-sage text-primary"><Icon aria-hidden="true" className="size-5" /></span>
      <div className="min-w-0 flex-1 basis-52">
        <p className="flex flex-wrap items-center gap-2">
          <strong>{s.full_name}</strong>
          {s.is_self ? <Badge tone="info">{t("manage.staff.you")}</Badge> : null}
          <Badge tone={s.status === "active" ? "success" : "error"}>{t(`manage.residents.status.${s.status}`)}</Badge>
        </p>
        <p className="mt-0.5 flex flex-wrap gap-x-4 gap-y-0.5 text-sm text-muted">
          <span dir="ltr">@{s.username}</span>
          {s.employee_id ? <span className="num" dir="ltr">{s.employee_id}</span> : null}
          <Mobile value={s.mobile} />
          <span className="num">{t("manage.residents.since", { date: formatDate(s.created_at, lang) })}</span>
        </p>
      </div>
      {s.is_self ? null : confirm ? (
        <ReasonForm label={t(suspend ? "manage.residents.suspendReason" : "manage.residents.reactivateNote")}
          confirmLabel={t(suspend ? "manage.residents.suspend" : "manage.residents.reactivate")} required={suspend} danger={suspend} busy={busy} error={error}
          onCancel={() => { setConfirm(false); setError(null); }}
          onConfirm={async (reason) => {
            setBusy(true);
            setError(null);
            try {
              await setAccountStatus(s.profile_id, suspend ? "suspended" : "active", reason);
              setConfirm(false);
              onChanged(t(suspend ? "manage.residents.suspendedMsg" : "manage.residents.reactivatedMsg", { name: s.full_name }));
            } catch (x) { setError(errorText(t, x)); } finally { setBusy(false); }
          }} />
      ) : (
        <Button size="sm" variant={suspend ? "quiet" : "secondary"} onClick={() => setConfirm(true)} className="w-full sm:w-auto">
          {t(suspend ? "manage.residents.suspend" : "manage.residents.reactivate")}
        </Button>
      )}
    </li>
  );
}

export default function AdminStaffPage() {
  const { t } = useTranslation();
  const { membership } = useSession();
  const compoundId = membership?.compound_id ?? "";
  const q = useAsync(() => fetchStaff(compoundId), [compoundId]);
  const [role, setRole] = useState<StaffRole>("SECURITY_GUARD");
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const list = (q.data ?? []).filter((s) => s.role === role);
  const count = (r: StaffRole) => (q.data ?? []).filter((s) => s.role === r).length;

  return (
    <AppShell role="ADMIN" title={t("manage.staff.title")}>
      <div className="grid min-w-0 max-w-[1100px] grid-cols-1 gap-4">
        {adding ? (
          <StaffForm compoundId={compoundId} onCancel={() => setAdding(false)} onDone={(m) => { setMsg(m); setAdding(false); void q.reload(); }} />
        ) : (
          <Button size="lg" onClick={() => { setAdding(true); setMsg(null); }} className="w-full sm:w-auto sm:justify-self-start"><UserPlus aria-hidden="true" />{t("manage.staff.add")}</Button>
        )}
        {msg ? <p role="status" className="rounded-md bg-sage p-3 font-bold text-primary">{msg}</p> : null}
        <Chips label={t("manage.staff.role")} value={role} onChange={setRole}
          options={(["SECURITY_GUARD", "ADMIN"] as const).map((r) => ({ value: r, label: `${t(`manage.staff.tabs.${r}`)}${q.data ? ` (${count(r)})` : ""}` }))} />
        <QueryState loading={q.loading && !q.data} error={q.error} onRetry={q.reload}>
          {q.data ? (
            <section className="rounded-lg border border-line bg-ivory">
              {list.length === 0 ? <p className="p-6 text-center text-muted">{t("manage.staff.empty")}</p> : (
                <ul>{list.map((s) => <StaffItem key={s.profile_id} s={s} onChanged={(m) => { setMsg(m); void q.reload(); }} />)}</ul>
              )}
            </section>
          ) : null}
        </QueryState>
      </div>
    </AppShell>
  );
}
