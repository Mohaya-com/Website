"use client";
import { Alert, Button, FieldHint, Input, Label, Select, Textarea } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useState, useTransition, type ReactNode } from "react";
import { deleteConnectionAction, saveConnectionAction, syncNowAction, testConnectionAction } from "@/app/(app)/admin/integrations/actions";
import { useHydrated } from "@/lib/use-hydrated";

export type IntegrationKind = "servicenow" | "jira_sm" | "teams_webhook" | "microsoft_graph";
type Settings = Record<string, unknown>;

const MAPPING_KEYS = ["status", "impact", "urgency", "category", "resolution", "group"] as const;
type MappingKey = (typeof MAPPING_KEYS)[number];

function toLines(map: unknown): string {
  return Object.entries((map as Record<string, unknown>) ?? {})
    .map(([k, v]) => `${k} = ${String(v)}`)
    .join("\n");
}

/** Parses "value = value" lines; returns the 1-based number of the first bad line instead. */
function fromLines(text: string, numeric: boolean): Record<string, string | number> | number {
  const out: Record<string, string | number> = {};
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    if (!line) continue;
    const at = line.lastIndexOf("=");
    if (at <= 0) return i + 1;
    const key = line.slice(0, at).trim();
    const value = line.slice(at + 1).trim();
    if (!key || !value) return i + 1;
    out[key] = numeric ? Number(value) : value;
    if (numeric && !Number.isInteger(out[key])) return i + 1;
  }
  return out;
}

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint ? <FieldHint>{hint}</FieldHint> : null}
    </div>
  );
}

function Check({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" className="size-4 accent-teal-700" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

export function IntegrationForm({
  kind,
  initial,
  secretsConfigured,
}: {
  kind: IntegrationKind;
  initial: { name: string; baseUrl: string | null; settings: Settings; enabled: boolean; hasSecret: boolean } | null;
  secretsConfigured: boolean;
}) {
  const t = useTranslations("admin.integrations");
  const tc = useTranslations("common");
  const router = useRouter();
  const hydrated = useHydrated();
  const uid = useId();
  const id = (k: string) => `${uid}-${k}`;
  const s0 = initial?.settings ?? {};
  const [name, setName] = useState(initial?.name ?? t(`kinds.${kind}`));
  const [baseUrl, setBaseUrl] = useState(initial?.baseUrl ?? "");
  const [enabled, setEnabled] = useState(initial?.enabled ?? true);
  const [secret, setSecret] = useState("");
  const [s, setS] = useState<Settings>(s0);
  const [mapping, setMapping] = useState<Record<MappingKey, string>>(() =>
    Object.fromEntries(MAPPING_KEYS.map((k) => [k, toLines((s0.mapping as Record<string, unknown> | undefined)?.[k])])) as Record<MappingKey, string>,
  );
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const set = (k: string, v: unknown) => setS((prev) => ({ ...prev, [k]: v }));
  const str = (k: string) => String(s[k] ?? "");
  const schedule = (s.schedule as { enabled?: boolean; everyMinutes?: number } | undefined) ?? {};
  const itsm = kind === "servicenow" || kind === "jira_sm";

  function submit() {
    setError(null);
    setSaved(false);
    const settings: Settings = { ...s };
    if (itsm) {
      const parsed: Record<string, unknown> = { ...((s0.mapping as Record<string, unknown>) ?? {}) };
      for (const k of MAPPING_KEYS) {
        const r = fromLines(mapping[k], k === "impact" || k === "urgency");
        if (typeof r === "number") {
          setError(`${t(`mappings.${k}`)}: ${t("badLine", { line: r })}`);
          return;
        }
        parsed[k] = r;
      }
      settings.mapping = parsed;
    }
    start(async () => {
      const r = await saveConnectionAction({
        kind,
        name,
        baseUrl: itsm ? baseUrl || null : null,
        settings,
        secret: secret || undefined,
        enabled,
      });
      if (!r.ok) setError(r.message || tc("error"));
      else {
        setSaved(true);
        setSecret("");
        router.refresh();
      }
    });
  }

  const secretLabel =
    kind === "servicenow" ? t("sn.password") : kind === "jira_sm" ? t("jira.token") : kind === "teams_webhook" ? t("teams.webhook") : t("graph.clientSecret");

  return (
    <form
      method="post"
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Field id={id("name")} label={t("name")}>
          <Input id={id("name")} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required />
        </Field>
        {itsm ? (
          <Field id={id("url")} label={t("baseUrl")}>
            <Input id={id("url")} dir="ltr" type="url" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://" required />
          </Field>
        ) : null}

        {kind === "jira_sm" ? (
          <Field id={id("deployment")} label={t("jira.deployment")}>
            <Select id={id("deployment")} value={str("deployment") || "datacenter"} onChange={(e) => set("deployment", e.target.value)}>
              <option value="datacenter">{t("jira.deployments.datacenter")}</option>
              <option value="cloud">{t("jira.deployments.cloud")}</option>
            </Select>
          </Field>
        ) : null}
        {itsm ? (
          <Field id={id("auth")} label={t("authType")}>
            <Select id={id("auth")} value={str("authType") || "basic"} onChange={(e) => set("authType", e.target.value)}>
              <option value="basic">{t("auth.basic")}</option>
              <option value="bearer">{t("auth.bearer")}</option>
            </Select>
          </Field>
        ) : null}
        {kind === "servicenow" && str("authType") !== "bearer" ? (
          <Field id={id("user")} label={t("sn.username")}>
            <Input id={id("user")} dir="ltr" autoComplete="off" value={str("username")} onChange={(e) => set("username", e.target.value)} />
          </Field>
        ) : null}
        {kind === "jira_sm" && str("authType") === "basic" ? (
          <Field id={id("email")} label={t("jira.email")}>
            <Input id={id("email")} dir="ltr" type="email" autoComplete="off" value={str("email")} onChange={(e) => set("email", e.target.value)} />
          </Field>
        ) : null}

        {kind === "microsoft_graph" ? (
          <>
            <Field id={id("dir")} label={t("graph.directoryId")}>
              <Input id={id("dir")} dir="ltr" value={str("directoryId")} onChange={(e) => set("directoryId", e.target.value)} />
            </Field>
            <Field id={id("client")} label={t("graph.clientId")}>
              <Input id={id("client")} dir="ltr" value={str("clientId")} onChange={(e) => set("clientId", e.target.value)} />
            </Field>
            <Field id={id("authority")} label={t("graph.authorityUrl")}>
              <Input id={id("authority")} dir="ltr" type="url" value={str("authorityUrl")} onChange={(e) => set("authorityUrl", e.target.value)} placeholder="https://login.microsoftonline.com" />
            </Field>
            <Field id={id("graph")} label={t("graph.graphUrl")}>
              <Input id={id("graph")} dir="ltr" type="url" value={str("graphUrl")} onChange={(e) => set("graphUrl", e.target.value)} placeholder="https://graph.microsoft.com" />
            </Field>
            <Field id={id("domains")} label={t("graph.mailboxDomains")}>
              <Input
                id={id("domains")}
                dir="ltr"
                value={((s.mailboxDomains as string[] | undefined) ?? []).join(", ")}
                onChange={(e) =>
                  set(
                    "mailboxDomains",
                    e.target.value
                      .split(",")
                      .map((x) => x.trim())
                      .filter(Boolean),
                  )
                }
              />
            </Field>
            <Field id={id("testmbx")} label={t("graph.testMailbox")}>
              <Input id={id("testmbx")} dir="ltr" type="email" value={str("testMailbox")} onChange={(e) => set("testMailbox", e.target.value)} />
            </Field>
          </>
        ) : null}

        <Field id={id("secret")} label={secretLabel} hint={initial?.hasSecret ? `${t("secretStored")} ${t("secretKeep")}` : kind === "teams_webhook" ? t("teams.webhookHint") : undefined}>
          <Input
            id={id("secret")}
            dir="ltr"
            type="password"
            autoComplete="new-password"
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            disabled={!secretsConfigured}
            required={!initial?.hasSecret && secretsConfigured}
          />
        </Field>

        {kind === "jira_sm" ? (
          <>
            <Field id={id("project")} label={t("jira.projectKey")}>
              <Input id={id("project")} dir="ltr" value={str("projectKey")} onChange={(e) => set("projectKey", e.target.value.toUpperCase())} />
            </Field>
            <Field id={id("types")} label={t("jira.issueTypes")}>
              <Input
                id={id("types")}
                dir="ltr"
                value={((s.issueTypes as string[] | undefined) ?? []).join(", ")}
                onChange={(e) =>
                  set(
                    "issueTypes",
                    e.target.value
                      .split(",")
                      .map((x) => x.trim())
                      .filter(Boolean),
                  )
                }
              />
            </Field>
            {(["impactField", "urgencyField", "groupField", "categoryField"] as const).map((f) => (
              <Field key={f} id={id(f)} label={t(`jira.${f}`)}>
                <Input id={id(f)} dir="ltr" value={str(f)} onChange={(e) => set(f, e.target.value)} placeholder="customfield_10000" />
              </Field>
            ))}
          </>
        ) : null}
        {kind === "servicenow" ? (
          <Field id={id("table")} label={t("sn.table")}>
            <Input id={id("table")} dir="ltr" value={str("table")} onChange={(e) => set("table", e.target.value)} />
          </Field>
        ) : null}
        {itsm ? (
          <Field id={id("tz")} label={t("timeZone")} hint={t("timeZoneHint")}>
            <Input id={id("tz")} dir="ltr" value={str("timeZone")} onChange={(e) => set("timeZone", e.target.value)} />
          </Field>
        ) : null}
        {itsm ? (
          <div className="flex flex-col gap-2">
            <Check checked={schedule.enabled !== false} onChange={(v) => set("schedule", { ...schedule, enabled: v })} label={t("schedule")} />
            <Field id={id("every")} label={t("everyMinutes")}>
              <Input
                id={id("every")}
                type="number"
                min={5}
                max={1440}
                value={String(schedule.everyMinutes ?? 15)}
                onChange={(e) => set("schedule", { ...schedule, everyMinutes: Number(e.target.value) })}
              />
            </Field>
          </div>
        ) : null}
      </div>

      {kind === "teams_webhook" ? <Check checked={s.mention !== false} onChange={(v) => set("mention", v)} label={t("teams.mention")} /> : null}
      {kind === "microsoft_graph" ? (
        <div className="flex flex-col gap-2">
          <Check checked={s.syncTasks !== false} onChange={(v) => set("syncTasks", v)} label={t("graph.syncTasks")} />
          <Check checked={s.syncCab !== false} onChange={(v) => set("syncCab", v)} label={t("graph.syncCab")} />
          <p className="text-xs text-muted-foreground">{t("graph.policyHint")}</p>
        </div>
      ) : null}

      {itsm ? (
        <details className="rounded-md border border-border p-3">
          <summary className="cursor-pointer text-sm font-medium">{t("mapping")}</summary>
          <p className="mt-2 text-xs text-muted-foreground">{t("mappingHint")}</p>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            {MAPPING_KEYS.map((k) => (
              <Field key={k} id={id(`map-${k}`)} label={t(`mappings.${k}`)}>
                <Textarea
                  id={id(`map-${k}`)}
                  dir="ltr"
                  className="font-mono text-xs"
                  rows={5}
                  value={mapping[k]}
                  onChange={(e) => setMapping((m) => ({ ...m, [k]: e.target.value }))}
                />
              </Field>
            ))}
          </div>
        </details>
      ) : null}

      <Check checked={enabled} onChange={setEnabled} label={t("enabled")} />
      {error ? <Alert tone="error">{error}</Alert> : null}
      {saved ? <Alert tone="success">{t("saved")}</Alert> : null}
      <div>
        <Button type="submit" disabled={!hydrated || pending}>
          {t("save")}
        </Button>
      </div>
    </form>
  );
}

export function IntegrationActions({ kind, canSync, connected }: { kind: IntegrationKind; canSync: boolean; connected: boolean }) {
  const t = useTranslations("admin.integrations");
  const tc = useTranslations("common");
  const router = useRouter();
  const [busy, setBusy] = useState<null | "test" | "sync" | "remove">(null);
  const [message, setMessage] = useState<{ tone: "success" | "error" | "info"; text: string; detail?: string } | null>(null);
  const [, start] = useTransition();
  if (!connected) return null;

  const run = (what: "test" | "sync" | "remove") =>
    start(async () => {
      setBusy(what);
      setMessage(null);
      if (what === "test") {
        const r = await testConnectionAction(kind);
        if (!r.ok) setMessage({ tone: "error", text: r.message || tc("error") });
        else
          setMessage(
            r.data.ok
              ? { tone: "success", text: t("testOk"), detail: r.data.detail }
              : { tone: "error", text: t(`codes.${r.data.code as "error"}`), detail: r.data.detail },
          );
      } else if (what === "sync") {
        const r = await syncNowAction(kind);
        if (!r.ok) setMessage({ tone: "error", text: r.message || tc("error") });
        else if (r.data.error) setMessage({ tone: "error", text: t("syncStopped", { error: "" }), detail: r.data.error });
        else setMessage({ tone: r.data.failed ? "info" : "success", text: t("syncDone", { created: r.data.created, updated: r.data.updated, failed: r.data.failed }) });
      } else {
        if (!window.confirm(t("removeConfirm"))) {
          setBusy(null);
          return;
        }
        const r = await deleteConnectionAction(kind);
        if (!r.ok) setMessage({ tone: "error", text: r.message || tc("error") });
      }
      setBusy(null);
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" disabled={!!busy} onClick={() => run("test")}>
          {busy === "test" ? t("testing") : t("test")}
        </Button>
        {canSync ? (
          <Button type="button" variant="outline" size="sm" disabled={!!busy} onClick={() => run("sync")}>
            {busy === "sync" ? t("syncing") : t("syncNow")}
          </Button>
        ) : null}
        <Button type="button" variant="ghost" size="sm" disabled={!!busy} onClick={() => run("remove")}>
          {t("remove")}
        </Button>
      </div>
      {message ? (
        <Alert tone={message.tone} role="status">
          {message.text}
          {message.detail ? (
            <span className="mt-1 block break-all font-mono text-xs">
              <bdi>{message.detail}</bdi>
            </span>
          ) : null}
        </Alert>
      ) : null}
    </div>
  );
}
