import { auditActionLabel, listAuditEntries, verifyAuditChain } from "@murshid/core/audit";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Input,
  Label,
  PageHeader,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@murshid/ui";
import { ScrollText } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("admin.audit"))("title") };
}

const ENTITY_TYPES = [
  "tenant_membership",
  "role_assignment",
  "group",
  "department",
  "tenant",
  "tenant_sso_config",
  "framework",
  "break_glass_grant",
];

function Json({ value }: { value: unknown }) {
  if (value === null || value === undefined) return <span className="text-muted-foreground">—</span>;
  return (
    <pre className="max-h-64 overflow-auto rounded-sm bg-muted p-2 text-xs" dir="ltr">
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{ action?: string; entity?: string; before?: string }>;
}) {
  const { ctx } = await requirePage("audit:read");
  const sp = await searchParams;
  const t = await getTranslations("admin.audit");
  const tc = await getTranslations("common");
  const format = await getFormatter();
  const text = await textPicker();
  const before = sp.before && /^\d+$/.test(sp.before) ? sp.before : undefined;
  const [{ entries, nextBefore }, chain] = await Promise.all([
    listAuditEntries(ctx, {
      before,
      action: sp.action?.trim() || undefined,
      entityType: sp.entity || undefined,
      limit: 50,
    }),
    verifyAuditChain(ctx),
  ]);
  const query = (extra: Record<string, string>) =>
    `?${new URLSearchParams({ ...(sp.action ? { action: sp.action } : {}), ...(sp.entity ? { entity: sp.entity } : {}), ...extra })}`;

  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <Alert tone={chain.firstBrokenId ? "error" : "success"} className="mb-4" role="status">
        {chain.firstBrokenId
          ? t("chainBroken", { id: chain.firstBrokenId })
          : t("chainOk", { count: chain.checked })}
      </Alert>
      <form className="mb-4 flex flex-wrap items-end gap-3" role="search">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="action">{t("filterAction")}</Label>
          <Input
            id="action"
            name="action"
            defaultValue={sp.action}
            placeholder="auth."
            dir="ltr"
            className="w-56"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="entity">{t("filterEntity")}</Label>
          <select
            id="entity"
            name="entity"
            defaultValue={sp.entity ?? ""}
            className="h-10 rounded-md border border-input bg-surface px-3 text-sm"
          >
            <option value="">{tc("all")}</option>
            {ENTITY_TYPES.map((e) => (
              <option key={e} value={e}>
                {e}
              </option>
            ))}
          </select>
        </div>
        <Button type="submit" variant="outline">
          {tc("apply")}
        </Button>
      </form>
      {entries.length === 0 ? (
        <EmptyState icon={<ScrollText />} title={t("empty")} />
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>{t("when")}</TH>
              <TH>{t("actor")}</TH>
              <TH>{t("action")}</TH>
              <TH>{t("entity")}</TH>
              <TH>{t("changes")}</TH>
            </TR>
          </THead>
          <TBody>
            {entries.map((e) => {
              const label = auditActionLabel(e.action);
              return (
                <TR key={e.id} className="align-top">
                  <TD className="whitespace-nowrap tabular-nums">
                    {format.dateTime(e.occurredAt, { dateStyle: "medium", timeStyle: "medium" })}
                    <div className="text-xs text-muted-foreground">#{e.id}</div>
                  </TD>
                  <TD>
                    {e.actor ? (
                      (e.actor.name ?? (e.actorType === "platform" ? t("platformAdmin") : "—"))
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
                    <div className="font-medium">{label ? text(label) : e.action}</div>
                    <code className="text-xs text-muted-foreground" dir="ltr">
                      {e.action}
                    </code>
                  </TD>
                  <TD>
                    {e.entityType ? (
                      <code className="text-xs" dir="ltr">
                        {e.entityType}
                      </code>
                    ) : (
                      "—"
                    )}
                    {e.entityId ? (
                      <div
                        className="max-w-48 truncate text-xs text-muted-foreground"
                        dir="ltr"
                        title={e.entityId}
                      >
                        {e.entityId}
                      </div>
                    ) : null}
                  </TD>
                  <TD className="max-w-md">
                    {e.changedFields.length ? (
                      <div className="text-xs" dir="ltr">
                        {e.changedFields.join(", ")}
                      </div>
                    ) : null}
                    {e.reason ? (
                      <div className="text-xs">
                        <span className="text-muted-foreground">{tc("reason")}:</span> {e.reason}
                      </div>
                    ) : null}
                    <details className="mt-1">
                      <summary className="cursor-pointer text-xs text-accent">{t("showDetails")}</summary>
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
                            <dt className="font-medium">metadata</dt>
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
      )}
      <nav className="mt-4 flex gap-4 text-sm" aria-label="pagination">
        {before ? (
          <Link className="underline" href={query({})}>
            {t("newest")}
          </Link>
        ) : null}
        {nextBefore ? (
          <Link className="underline" href={query({ before: nextBefore })}>
            {t("older")}
          </Link>
        ) : null}
      </nav>
    </>
  );
}
