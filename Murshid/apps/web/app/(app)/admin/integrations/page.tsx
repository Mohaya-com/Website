import { getIntegrations, listSyncRuns, type ConnectionView, type IntegrationKind, type SyncRunView } from "@murshid/core/integrations";
import { Alert, Badge, Card, CardContent, CardHeader, CardTitle, PageHeader, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { IntegrationActions, IntegrationForm } from "@/components/admin/integration-form";
import { requirePage } from "@/lib/context";

const KINDS: IntegrationKind[] = ["servicenow", "jira_sm", "teams_webhook", "microsoft_graph"];
const ITSM: IntegrationKind[] = ["servicenow", "jira_sm"];
const TEST_CODES = new Set([
  "ok",
  "config",
  "error",
  "blocked_url",
  "unreachable",
  "timeout",
  "unauthorized",
  "forbidden",
  "not_found",
  "rate_limited",
  "server_error",
  "bad_response",
]);

const counts = (r: SyncRunView) => ({ created: r.created, updated: r.updated, unchanged: r.unchanged, failed: r.failed });

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("admin.integrations"))("title") };
}

function splitTest(message: string | null): { code: string; detail: string } {
  if (!message) return { code: "error", detail: "" };
  const at = message.indexOf(":");
  const code = at > 0 ? message.slice(0, at) : message;
  return TEST_CODES.has(code) ? { code, detail: at > 0 ? message.slice(at + 1).trim() : "" } : { code: "error", detail: message };
}

export default async function IntegrationsPage() {
  const { ctx } = await requirePage("integration:manage", { tenantWide: true });
  const t = await getTranslations("admin.integrations");
  const format = await getFormatter();
  const overview = await getIntegrations(ctx);
  const runs = Object.fromEntries(
    await Promise.all(ITSM.filter((k) => overview.connections[k]).map(async (k) => [k, await listSyncRuns(ctx, k, 10)] as const)),
  );
  const when = (d: Date) => format.dateTime(d, { dateStyle: "medium", timeStyle: "short" });

  function status(c: ConnectionView | undefined) {
    if (!c) return <Badge variant="muted">{t("notConnected")}</Badge>;
    if (!c.enabled) return <Badge variant="warning">{t("off")}</Badge>;
    return <Badge variant="success">{t("connected")}</Badge>;
  }

  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      {!overview.secretsConfigured ? (
        <Alert tone="warning" className="mb-6">
          {t("noKeyRing")}
        </Alert>
      ) : null}
      <div className="flex flex-col gap-6">
        {KINDS.map((kind) => {
          const c = overview.connections[kind];
          const test = c?.lastTestAt ? splitTest(c.lastTestMessage) : null;
          const kindRuns = runs[kind] ?? [];
          return (
            <Card key={kind} id={kind}>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="min-w-0">{t(`kinds.${kind}`)}</CardTitle>
                  <span className="shrink-0">{status(c)}</span>
                </div>
                <p className="text-sm text-muted-foreground">{t(`about.${kind}`)}</p>
              </CardHeader>
              <CardContent className="flex flex-col gap-5">
                {c ? (
                  <dl className="grid gap-3 text-sm sm:grid-cols-2">
                    <div className="flex min-w-0 flex-col gap-1">
                      <dt className="text-muted-foreground">{t("lastTest")}</dt>
                      <dd>
                        {test && c.lastTestAt ? (
                          <span className="flex flex-col gap-0.5">
                            <span>
                              <Badge variant={c.lastTestOk ? "success" : "destructive"}>{t(`codes.${test.code as "ok"}`)}</Badge>{" "}
                              <span className="text-xs text-muted-foreground">{when(c.lastTestAt)}</span>
                            </span>
                            {test.detail ? (
                              <span className="block break-all font-mono text-xs">
                                <bdi>{test.detail}</bdi>
                              </span>
                            ) : null}
                          </span>
                        ) : (
                          t("never")
                        )}
                      </dd>
                    </div>
                    {ITSM.includes(kind) ? (
                      <div className="flex min-w-0 flex-col gap-1">
                        <dt className="text-muted-foreground">{t("lastRun")}</dt>
                        <dd>
                          {c.lastRun ? (
                            <span className="flex flex-col gap-0.5">
                              <span className="text-xs text-muted-foreground">{when(c.lastRun.startedAt)}</span>
                              {c.lastRun.error ? (
                                <span className="block break-all text-xs text-destructive">
                                  <bdi>{c.lastRun.error}</bdi>
                                </span>
                              ) : (
                                <span>{t("runSummary", counts(c.lastRun))}</span>
                              )}
                            </span>
                          ) : (
                            t("never")
                          )}
                        </dd>
                      </div>
                    ) : null}
                  </dl>
                ) : null}

                {kind === "teams_webhook" && c && (!c.enabled || overview.teamsMode !== "webhook") ? (
                  <Alert tone="info">{t("teams.notLive", { mode: overview.teamsMode })}</Alert>
                ) : null}

                <IntegrationActions kind={kind} canSync={ITSM.includes(kind)} connected={!!c} />

                <details className="rounded-md border border-border p-4" open={!c}>
                  <summary className="cursor-pointer text-sm font-medium">{c ? t("edit") : t("connect")}</summary>
                  <div className="mt-4">
                    <IntegrationForm
                      kind={kind}
                      secretsConfigured={overview.secretsConfigured}
                      initial={
                        c ? { name: c.name, baseUrl: c.baseUrl, settings: c.settings, enabled: c.enabled, hasSecret: c.hasSecret } : null
                      }
                    />
                  </div>
                </details>

                {ITSM.includes(kind) && c ? (
                  <section className="flex flex-col gap-2">
                    <h3 className="text-sm font-semibold">{t("runs")}</h3>
                    <p className="text-xs text-muted-foreground">{t("readOnlyNote")}</p>
                    {kindRuns.length === 0 ? (
                      <p className="text-sm text-muted-foreground">{t("runsEmpty")}</p>
                    ) : (
                      <Table scrollLabel={t("runs")}>
                        <THead>
                          <TR>
                            <TH>{t("started")}</TH>
                            <TH>{t("trigger")}</TH>
                            <TH>{t("result")}</TH>
                            <TH>{t("errors")}</TH>
                          </TR>
                        </THead>
                        <TBody>
                          {kindRuns.map((r) => (
                            <TR key={r.id}>
                              <TD className="whitespace-nowrap">{when(r.startedAt)}</TD>
                              <TD>{t(`triggers.${r.trigger === "manual" ? "manual" : "schedule"}`)}</TD>
                              <TD>
                                {r.error ? (
                                  <span className="block break-all text-xs text-destructive">
                                    <bdi>{r.error}</bdi>
                                  </span>
                                ) : !r.finishedAt ? (
                                  t("running")
                                ) : (
                                  t("runSummary", counts(r))
                                )}
                              </TD>
                              <TD>
                                {r.errors.length ? (
                                  <ul className="flex flex-col gap-0.5 text-xs" dir="ltr">
                                    {r.errors.slice(0, 3).map((e) => (
                                      <li key={e.externalId}>
                                        <code>{e.externalId}</code>: {e.message}
                                      </li>
                                    ))}
                                    {r.errors.length > 3 ? <li>… +{r.errors.length - 3}</li> : null}
                                  </ul>
                                ) : (
                                  "—"
                                )}
                              </TD>
                            </TR>
                          ))}
                        </TBody>
                      </Table>
                    )}
                  </section>
                ) : null}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </>
  );
}
