import { hasPermission } from "@murshid/core";
import { approvalInboxCount } from "@murshid/core/approvals";
import { maturityHeatmap } from "@murshid/core/assessment";
import { executiveSummary, myDigest } from "@murshid/core/digest";
import { listFrameworks } from "@murshid/core/frameworks";
import { scopeLabels } from "@murshid/core/identity";
import { canInSomeScope, pickText, SYSTEM_ROLES } from "@murshid/shared";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  PageHeader,
  Stat,
} from "@murshid/ui";
import { BookOpen, Briefcase, Grid3x3, Inbox, ScrollText, ShieldCheck, Stamp } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { pageContext } from "@/lib/context";
import { currentLocale, textPicker } from "@/lib/i18n";
import { LevelBadge } from "@/components/level-badge";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("dashboard"))("title") };
}

export default async function DashboardPage() {
  const { ctx, session } = await pageContext();
  const t = await getTranslations("dashboard");
  const tr = await getTranslations("admin.users");
  const format = await getFormatter();
  const locale = await currentLocale();
  const frameworks = hasPermission(ctx, "framework:read") ? await listFrameworks(ctx) : [];
  const loaded = frameworks.filter((f) => !f.isStub);
  const controls = loaded.reduce((n, f) => n + f.controlCount, 0);
  const pending = loaded.reduce((n, f) => n + f.pendingTitles, 0);
  const scopes = await scopeLabels(ctx, ctx.subject.assignments);
  const text = await textPicker();
  const primary = loaded[0];
  const maturity = primary && hasPermission(ctx, "assessment:read") ? await maturityHeatmap(ctx, primary.id) : null;
  const waiting = await approvalInboxCount(ctx);
  const tp = await getTranslations("dashboardP3");
  const [week, exec] = await Promise.all([
    canInSomeScope(ctx.subject, "task:read") && ctx.membershipId ? myDigest(ctx) : Promise.resolve(null),
    hasPermission(ctx, "report:read") ? executiveSummary(ctx) : Promise.resolve(null),
  ]);
  const percent = (n: number | null) => (n == null ? "—" : format.number(n, { style: "percent", maximumFractionDigits: 0 }));
  const signed = (n: number) => format.number(n, { maximumFractionDigits: 1, signDisplay: "exceptZero" });
  const level = (value: number | null) => (value == null ? "—" : format.number(value, { maximumFractionDigits: 1 }));

  return (
    <>
      <PageHeader title={t("welcome", { name: session.user.name })} description={t("subtitle")} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <BookOpen aria-hidden className="size-4 text-teal-700" />
              {t("frameworksCard")}
            </CardTitle>
            <CardDescription>{t("frameworksLoaded", { count: loaded.length })}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <Stat label={t("frameworksCard")} value={format.number(frameworks.length)} />
              <Stat label={t("controls")} value={format.number(controls)} />
              <Stat label={t("pendingTitles")} value={format.number(pending)} />
            </div>
            {hasPermission(ctx, "framework:read") ? (
              <div>
                <Button asChild variant="accent">
                  <Link href="/frameworks">{t("browse")}</Link>
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Stamp aria-hidden className="size-4 text-teal-700" />
              {t("approvalsCard")}
            </CardTitle>
            <CardDescription>{t("approvalsWaiting", { count: waiting })}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild variant={waiting ? "accent" : "outline"}>
              <Link href="/approvals">{t("openApprovals")}</Link>
            </Button>
          </CardContent>
        </Card>
        {week ? (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Inbox aria-hidden className="size-4 text-teal-700" />
                {tp("myWeek")}
              </CardTitle>
              <CardDescription>
                {tp("myWeekBody", { overdue: week.overdue.length, dueSoon: week.dueSoon.length, toReview: week.toReview.length })}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {week.overdue.length || week.dueSoon.length ? (
                <ul className="flex flex-col gap-1 text-sm">
                  {[...week.overdue, ...week.dueSoon].slice(0, 4).map((task) => (
                    <li key={task.id}>
                      <Link href={`/tasks/${task.id}`} className="text-accent hover:underline">
                        <span className="me-1"><bdi className="tabular-nums">{task.ref}</bdi></span>
                        {text(task.title)}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : null}
              <div>
                <Button asChild variant={week.overdue.length ? "accent" : "outline"}>
                  <Link href="/my-work">{tp("openMyWork")}</Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : null}
        {exec ? (
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Briefcase aria-hidden className="size-4 text-teal-700" />
                {tp("exec")}
              </CardTitle>
              <CardDescription>{tp("execBody")}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <Stat label={tp("openTasks")} value={format.number(exec.tasks.open)} />
                <Stat label={tp("overdue")} value={format.number(exec.tasks.overdue)} />
                <Stat label={tp("doneWeek")} value={format.number(exec.tasks.doneLastWeek)} />
                <Stat label={tp("onTime")} value={percent(exec.tasks.onTimeRate)} />
                <Stat label={tp("evidenceWaiting")} value={format.number(exec.evidence.awaitingReview)} />
                <Stat label={tp("escalations")} value={format.number(exec.escalations.open)} />
                <Stat label={tp("overloaded")} value={format.number(exec.overloaded)} />
              </div>
              {exec.frameworks.length ? (
                <ul className="flex flex-col gap-1 text-sm">
                  {exec.frameworks.map((f) => (
                    <li key={f.id}>
                      {f.change
                        ? tp("levelChange", { framework: text(f.name), level: level(f.level), target: level(f.target), change: signed(f.change) })
                        : tp("levelNoChange", { framework: text(f.name), level: level(f.level), target: level(f.target) })}
                    </li>
                  ))}
                </ul>
              ) : null}
              {canInSomeScope(ctx.subject, "task:assign") ? (
                <div>
                  <Button asChild variant="outline">
                    <Link href="/team">{tp("openTeam")}</Link>
                  </Button>
                </div>
              ) : null}
            </CardContent>
          </Card>
        ) : null}
        {maturity ? (
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Grid3x3 aria-hidden className="size-4 text-teal-700" />
                {t("maturityCard")}
              </CardTitle>
              <CardDescription>
                {t("maturityBody", { framework: text(maturity.framework.name) })}{" "}
                {t("assessed", { assessed: maturity.overall.assessed, total: maturity.overall.total })}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                <Stat label={t("overall")} value={level(maturity.overall.level)} />
                <Stat label={t("target")} value={level(maturity.overall.target)} />
                <Stat
                  label={t("atTarget")}
                  value={maturity.overall.atTarget == null ? "—" : format.number(maturity.overall.atTarget, { style: "percent" })}
                />
              </div>
              <ul className="grid gap-2 text-sm sm:grid-cols-2">
                {maturity.domains.map((d) => (
                  <li key={d.id} className="flex items-center gap-2">
                    <LevelBadge level={d.aggregate.level == null ? null : Math.floor(d.aggregate.level)} label={level(d.aggregate.level)} />
                    <span>
                      <bdi className="tabular-nums">{d.code}</bdi> {text(d.title)}
                    </span>
                  </li>
                ))}
              </ul>
              <div>
                <Button asChild variant="outline">
                  <Link href="/maturity">{t("openHeatmap")}</Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : null}
        <Card>
          <CardHeader>
            <CardTitle>{t("yourRoles")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-wrap gap-2">
              {ctx.subject.assignments.map((a, i) => {
                const name =
                  a.roleKey in SYSTEM_ROLES
                    ? pickText(SYSTEM_ROLES[a.roleKey as keyof typeof SYSTEM_ROLES].name, locale)
                    : a.roleKey;
                return (
                  <li key={`${a.roleKey}-${i}`}>
                    <Badge variant={a.scopeType === "tenant" ? "default" : "accent"} className="whitespace-normal text-start">
                      {name}
                      {a.scopeType !== "tenant"
                        ? ` · ${t("scopedTo", { scope: a.scopeId && scopes[a.scopeId] ? pickText(scopes[a.scopeId], locale) : a.scopeType })}`
                        : ""}
                    </Badge>
                  </li>
                );
              })}
              {ctx.subject.assignments.length === 0 ? (
                <li className="text-sm text-muted-foreground">{tr("roles")}: —</li>
              ) : null}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck aria-hidden className="size-4 text-teal-700" />
              {t("security")}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span>{session.user.twoFactorEnabled ? t("mfaOn") : t("mfaOff")}</span>
              {session.user.twoFactorEnabled ? (
                <Badge variant="success">✓</Badge>
              ) : (
                <Button asChild size="sm" variant="outline">
                  <Link href="/mfa/setup">{t("setUpMfa")}</Link>
                </Button>
              )}
            </div>
            <div className="flex items-center justify-between gap-2 text-muted-foreground">
              <span>{t("lastSignIn")}</span>
              <span>{format.dateTime(session.createdAt, { dateStyle: "medium", timeStyle: "short" })}</span>
            </div>
          </CardContent>
        </Card>
        {hasPermission(ctx, "audit:read") ? (
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ScrollText aria-hidden className="size-4 text-teal-700" />
                {t("auditCard")}
              </CardTitle>
              <CardDescription>{t("auditBody")}</CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild variant="outline">
                <Link href="/admin/audit">{t("openAudit")}</Link>
              </Button>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </>
  );
}
