import { aiStatus, aiUnavailableText, aiUsage, providerAvailability } from "@murshid/core/ai";
import { Alert, Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, PageHeader, Stat, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { AiSettingsForm } from "@/components/admin/ai-settings-form";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("admin.ai"))("title") };
}

export default async function AiSettingsPage() {
  const { ctx } = await requirePage("ai:configure");
  const t = await getTranslations("admin.ai");
  const format = await getFormatter();
  const text = await textPicker();
  const status = aiStatus(ctx);
  const usage = await aiUsage(ctx);
  const ai = ctx.settings.ai;

  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <div className="grid gap-6 xl:grid-cols-[1fr_26rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <CardContent className="grid grid-cols-2 gap-4 pt-6 sm:grid-cols-4">
              <Stat
                label={t("status")}
                value={status.available ? <Badge variant="success">{t("on")}</Badge> : <Badge variant="muted">{t("off")}</Badge>}
                hint={status.reason ? text(aiUnavailableText(status.reason)) : undefined}
              />
              <Stat label={t("provider")} value={<span className="text-base">{t(`providers.${status.provider}`)}</span>} hint={status.model ?? undefined} />
              <Stat label={t("tokensThisMonth")} value={format.number(usage.tokensThisMonth)} hint={usage.quota ? t("ofQuota", { quota: format.number(usage.quota) }) : t("noQuota")} />
              <Stat label={t("dataLeaves")} value={status.external ? t("yes") : t("no")} />
            </CardContent>
          </Card>
          {ai.externalAcknowledgedAt ? (
            <Alert tone="info">{t("acknowledgedAt", { date: format.dateTime(new Date(ai.externalAcknowledgedAt), { dateStyle: "medium", timeStyle: "short" }) })}</Alert>
          ) : null}
          <section aria-labelledby="by-feature" className="flex flex-col gap-2">
            <h2 id="by-feature" className="font-semibold text-navy-900">
              {t("byFeature")}
            </h2>
            {usage.byFeature.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("noUsage")}</p>
            ) : (
              <Table>
                <THead>
                  <tr>
                    <TH>{t("feature")}</TH>
                    <TH>{t("calls")}</TH>
                    <TH>{t("tokens")}</TH>
                    <TH>{t("failures")}</TH>
                  </tr>
                </THead>
                <TBody>
                  {usage.byFeature.map((f) => (
                    <TR key={f.feature}>
                      <TD>
                        <code className="text-xs">{f.feature}</code>
                      </TD>
                      <TD className="tabular-nums">{format.number(f.calls)}</TD>
                      <TD className="tabular-nums">{format.number(f.tokens)}</TD>
                      <TD className="tabular-nums">{format.number(f.failures)}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </section>
          <section aria-labelledby="recent" className="flex flex-col gap-2">
            <h2 id="recent" className="font-semibold text-navy-900">
              {t("recent")}
            </h2>
            <p className="text-xs text-muted-foreground">{t("recentHint")}</p>
            {usage.recent.length ? (
              <Table scrollLabel={t("recent")}>
                <THead>
                  <tr>
                    <TH>{t("when")}</TH>
                    <TH>{t("feature")}</TH>
                    <TH>{t("model")}</TH>
                    <TH>{t("outcome")}</TH>
                    <TH>{t("grounding")}</TH>
                    <TH>{t("redactions")}</TH>
                    <TH>{t("decision")}</TH>
                  </tr>
                </THead>
                <TBody>
                  {usage.recent.map((r) => (
                    <TR key={r.id}>
                      <TD className="whitespace-nowrap">{format.dateTime(r.createdAt, { dateStyle: "short", timeStyle: "short" })}</TD>
                      <TD>
                        <code className="text-xs">{r.feature}</code>
                      </TD>
                      <TD className="text-xs" dir="ltr">
                        {r.provider} · {r.model}
                      </TD>
                      <TD>
                        <Badge variant={r.outcome === "ok" ? "success" : "destructive"}>{t(`outcomes.${r.outcome}`)}</Badge>
                      </TD>
                      <TD className="text-xs">{t(`groundings.${r.grounding}`)}</TD>
                      <TD className="tabular-nums">{r.redactions}</TD>
                      <TD className="text-xs">{r.humanDecision ? t(`decisions.${r.humanDecision as "accepted" | "modified" | "rejected"}`) : "—"}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            ) : null}
          </section>
        </div>
        <Card>
          <CardHeader>
            <CardTitle>{t("settings")}</CardTitle>
            <CardDescription>{t("settingsHint")}</CardDescription>
          </CardHeader>
          <CardContent>
            <AiSettingsForm
              current={{
                provider: ai.provider,
                model: ai.model,
                redactPii: ai.redactPii,
                monthlyTokenQuota: ai.monthlyTokenQuota,
                acknowledged: !!ai.externalAcknowledgedAt,
              }}
              availability={providerAvailability(ctx.settings)}
            />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
