import { hasPermission, NotFoundError } from "@murshid/core";
import { canInSomeScope } from "@murshid/shared";
import { aiStatus } from "@murshid/core/ai";
import { assignableMembers, controlMaturity } from "@murshid/core/assessment";
import { controlKpis, listPackages } from "@murshid/core/itsm";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, PageHeader, Stat, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import { MessageSquareText } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { BestPracticePanel } from "@/components/advisor/best-practice";
import { KpiCard } from "@/components/itsm/kpi-card";
import { currentMonth } from "@/components/itsm/month";
import { PackagesTable } from "@/components/itsm/packages-table";
import { LevelBadge } from "@/components/level-badge";
import { OwnerForm } from "@/components/maturity/owner-form";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

async function load(controlId: string) {
  const page = await requirePage("assessment:read");
  if (!/^[0-9a-f-]{36}$/i.test(controlId)) notFound();
  try {
    return { ...page, m: await controlMaturity(page.ctx, controlId) };
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ controlId: string }> }): Promise<Metadata> {
  const { m } = await load((await params).controlId);
  return { title: `${m.control.code} · ${(await textPicker())(m.control.title)}` };
}

export default async function ControlMaturityPage({ params }: { params: Promise<{ controlId: string }> }) {
  const { ctx, m } = await load((await params).controlId);
  const t = await getTranslations("maturity");
  const ta = await getTranslations("advisor");
  const tc = await getTranslations("common");
  const format = await getFormatter();
  const text = await textPicker();
  const lvl = (n: number | null) => (n == null ? t("notAssessed") : t("levelShort", { level: n }));
  const canManage = hasPermission(ctx, "assessment:manage", { frameworkId: m.control.frameworkId });
  const members = canManage ? await assignableMembers(ctx) : [];
  const ti = await getTranslations("itsm.controlPage");
  const kpiReader = hasPermission(ctx, "kpi:read");
  const [kpis, packages] = kpiReader
    ? await Promise.all([controlKpis(ctx, m.control.id, currentMonth(new Date(), ctx.settings.timeZone), 6), listPackages(ctx, { controlId: m.control.id })])
    : [[], []];

  return (
    <>
      <nav aria-label={tc("back")} className="mb-2 text-sm">
        <Link href={`/maturity?framework=${m.control.frameworkId}`} className="text-accent hover:underline">
          ← {t("backToMap")}
        </Link>
      </nav>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            <code>{m.control.code}</code>
            <span>{text(m.control.title) || tc("untitled")}</span>
          </span>
        }
        description={`${m.control.frameworkCode} · ${m.control.domainCode} ${text(m.control.domainTitle)}`}
        actions={
          <Button asChild variant="outline">
            <Link href={`/advisor?control=${m.control.id}`}>
              <MessageSquareText aria-hidden />
              {ta("askAboutControl")}
            </Link>
          </Button>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <div className="flex flex-col gap-6">
          <Card>
            <CardContent className="grid grid-cols-2 gap-4 pt-6 sm:grid-cols-4">
              <Stat label={t("live")} value={<LevelBadge level={m.level} label={lvl(m.level)} className="text-base" />} />
              <Stat label={t("assessedLevel")} value={m.assessedLevel ?? "—"} />
              <Stat label={t("evidenceLevel")} value={m.evidenceBackedLevel ?? "—"} hint={t("evidenceHint")} />
              <Stat label={t("target")} value={m.target} />
            </CardContent>
          </Card>
          {m.drift !== "none" ? (
            <Badge variant="warning" className="self-start">
              {m.drift === "above" ? t("driftAbove") : t("driftBelow")}
            </Badge>
          ) : null}
          <Card>
            <CardHeader>
              <CardTitle>{t("latest")}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 text-sm">
              {m.latest ? (
                <>
                  <p className="flex flex-wrap items-center gap-2">
                    <LevelBadge level={m.latest.level} label={lvl(m.latest.level)} />
                    <span>
                      {m.latest.confirmedBy ?? "—"}
                      {m.latest.confirmedAt ? ` · ${format.dateTime(m.latest.confirmedAt, { dateStyle: "medium" })}` : ""}
                    </span>
                    <Link
                      href={`/assessments/${m.latest.assessmentId}/controls/${m.latest.controlAssessmentId}`}
                      className="text-accent hover:underline"
                    >
                      {t("openAssessment")}
                    </Link>
                  </p>
                  {m.latest.rationale ? <p dir="auto">{m.latest.rationale}</p> : null}
                  {m.latest.gaps.length ? (
                    <ul className="list-disc ps-5">
                      {m.latest.gaps.map((g, i) => (
                        <li key={i} dir="auto">{g}</li>
                      ))}
                    </ul>
                  ) : null}
                </>
              ) : (
                <p className="text-muted-foreground">{t("neverAssessed")}</p>
              )}
            </CardContent>
          </Card>
          <section aria-labelledby="history">
            <h2 id="history" className="mb-2 font-semibold text-navy-900">
              {t("history")}
            </h2>
            {m.history.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("noHistory")}</p>
            ) : (
              <Table>
                <THead>
                  <tr>
                    <TH>{t("when")}</TH>
                    <TH>{t("level")}</TH>
                    <TH>{t("target")}</TH>
                    <TH>{t("source")}</TH>
                  </tr>
                </THead>
                <TBody>
                  {m.history.map((h, i) => (
                    <TR key={i}>
                      <TD>{format.dateTime(h.takenAt, { dateStyle: "medium", timeStyle: "short" })}</TD>
                      <TD>
                        <LevelBadge level={h.level} label={lvl(h.level)} />
                      </TD>
                      <TD className="tabular-nums">{h.target ?? "—"}</TD>
                      <TD>{t(`sourceKind.${h.source}`)}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </section>
          {kpis.length || packages.length ? (
            <section aria-labelledby="itsm-measures" className="flex flex-col gap-4">
              <div>
                <h2 id="itsm-measures" className="font-semibold text-navy-900">
                  {ti("title")}
                </h2>
                <p className="text-sm text-muted-foreground">{ti("hint")}</p>
              </div>
              {kpis.length ? (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {kpis.map((k) => (
                    <KpiCard key={k.id} kpi={k} />
                  ))}
                </div>
              ) : null}
              <div>
                <h3 className="mb-2 text-sm font-medium">{ti("packages")}</h3>
                <PackagesTable packages={packages.slice(0, 12)} showControl={false} />
              </div>
              <Link href="/itsm/kpis" className="self-start text-sm text-accent hover:underline">
                {ti("more")}
              </Link>
            </section>
          ) : null}
        </div>
        <aside className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>{t("ownership")}</CardTitle>
              <CardDescription>{m.ownerName ?? t("noOwner")}</CardDescription>
            </CardHeader>
            {canManage ? (
              <CardContent>
                <OwnerForm controlId={m.control.id} ownerId={m.ownerId} target={m.target} members={members} />
              </CardContent>
            ) : null}
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{ta("bestPractice")}</CardTitle>
              <CardDescription>{ta("bestPracticeHint")}</CardDescription>
            </CardHeader>
            <CardContent>
              {canInSomeScope(ctx.subject, "advisor:use") ? (
                <BestPracticePanel controlId={m.control.id} available={aiStatus(ctx).available} />
              ) : null}
            </CardContent>
          </Card>
        </aside>
      </div>
    </>
  );
}
