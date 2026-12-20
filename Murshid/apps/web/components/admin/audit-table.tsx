import { auditActionLabel, auditEntityLabel, type AuditEntry } from "@murshid/core/audit";
import { Badge, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { textPicker } from "@/lib/i18n";

function Json({ value }: { value: unknown }) {
  if (value === null || value === undefined) return <span className="text-muted-foreground">—</span>;
  return (
    <pre className="max-h-64 overflow-auto rounded-sm bg-muted p-2 text-xs" dir="ltr">
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

/** Audit entries with their actor, action, record and the before/after details. */
export async function AuditTable({ entries, label, showRecord = true }: { entries: AuditEntry[]; label: string; showRecord?: boolean }) {
  const t = await getTranslations("admin.audit");
  const tc = await getTranslations("common");
  const format = await getFormatter();
  const text = await textPicker();
  return (
    <Table scrollLabel={label}>
      <THead>
        <TR>
          <TH>{t("when")}</TH>
          <TH>{t("actor")}</TH>
          <TH>{t("action")}</TH>
          {showRecord ? <TH>{t("entity")}</TH> : null}
          <TH>{t("changes")}</TH>
        </TR>
      </THead>
      <TBody>
        {entries.map((e) => {
          const action = auditActionLabel(e.action);
          const entity = e.entityType ? auditEntityLabel(e.entityType) : null;
          return (
            <TR key={e.id} className="align-top">
              <TD className="whitespace-nowrap tabular-nums">
                {format.dateTime(e.occurredAt, { dateStyle: "medium", timeStyle: "medium" })}
                <div className="text-xs text-muted-foreground">#{e.id}</div>
              </TD>
              <TD>
                {e.actor ? (
                  <bdi>{e.actor.name ?? (e.actorType === "platform" ? t("platformAdmin") : "—")}</bdi>
                ) : (
                  <span className="text-muted-foreground">{t("system")}</span>
                )}
                {e.actorType === "platform" ? (
                  <Badge variant="warning" className="ms-1">
                    {t("platform")}
                  </Badge>
                ) : null}
              </TD>
              <TD>
                <div className="font-medium">{action ? text(action) : e.action}</div>
                <code className="text-xs text-muted-foreground" dir="ltr">
                  {e.action}
                </code>
              </TD>
              {showRecord ? (
                <TD>
                  {e.entityType ? <div>{entity ? text(entity) : <code dir="ltr">{e.entityType}</code>}</div> : "—"}
                  {e.entityId ? (
                    <div className="max-w-48 truncate text-xs text-muted-foreground" dir="ltr" title={e.entityId}>
                      {e.entityId}
                    </div>
                  ) : null}
                  {e.entityType && e.entityId ? (
                    <Link
                      href={`/admin/audit/record?${new URLSearchParams({ type: e.entityType, id: e.entityId })}`}
                      className="text-xs text-accent hover:underline"
                    >
                      {t("history")}
                      <span className="sr-only"> #{e.id}</span>
                    </Link>
                  ) : null}
                </TD>
              ) : null}
              <TD className="max-w-md">
                {e.changedFields.length ? (
                  <div className="text-xs" dir="ltr">
                    {e.changedFields.join(", ")}
                  </div>
                ) : null}
                {e.reason ? (
                  <div className="text-xs">
                    <span className="text-muted-foreground">{tc("reason")}:</span> <bdi>{e.reason}</bdi>
                  </div>
                ) : null}
                <details className="mt-1">
                  <summary className="cursor-pointer text-xs text-accent">
                    {t("showDetails")}
                    <span className="sr-only"> #{e.id}</span>
                  </summary>
                  <dl className="mt-2 grid gap-2 text-xs">
                    <div>
                      <dt className="font-medium">{t("before")}</dt>
                      <dd>
                        <Json value={e.before} />
                      </dd>
                    </div>
                    <div>
                      <dt className="font-medium">{t("after")}</dt>
                      <dd>
                        <Json value={e.after} />
                      </dd>
                    </div>
                    {e.metadata ? (
                      <div>
                        <dt className="font-medium">{t("metadata")}</dt>
                        <dd>
                          <Json value={e.metadata} />
                        </dd>
                      </div>
                    ) : null}
                    <div>
                      <dt className="font-medium">{t("ip")}</dt>
                      <dd dir="ltr">{e.ip ?? "—"}</dd>
                    </div>
                    <div>
                      <dt className="font-medium">{t("requestId")}</dt>
                      <dd dir="ltr">{e.requestId ?? "—"}</dd>
                    </div>
                  </dl>
                </details>
              </TD>
            </TR>
          );
        })}
      </TBody>
    </Table>
  );
}
