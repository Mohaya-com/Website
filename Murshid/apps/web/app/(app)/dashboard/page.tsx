import { hasPermission } from "@murshid/core";
import { approvalInboxCount } from "@murshid/core/approvals";
import { maturityHeatmap } from "@murshid/core/assessment";
import { executiveSummary, myDigest } from "@murshid/core/digest";
import { listFrameworks } from "@murshid/core/frameworks";
import { scopeLabels } from "@murshid/core/identity";
import { canInSomeScope, localParts, pickText, SYSTEM_ROLES } from "@murshid/shared";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { ClassicDashboard } from "@/components/dashboard/classic";
import type { DashboardModel } from "@/components/dashboard/model";
import { MotionDashboard } from "@/components/dashboard/motion";
import { MAIN_NAV, MOTION_TABS, visibleNav } from "@/components/shell/nav";
import { pageContext } from "@/lib/context";
import { currentLocale, textPicker } from "@/lib/i18n";
import { shouldOpenSetup } from "@/lib/setup";
import { currentTheme } from "@/lib/theme";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("dashboard"))("title") };
}

export default async function DashboardPage() {
  const { ctx, session } = await pageContext();
  // A Tenant Admin whose tenant isn't set up starts in the setup wizard (ADR 0031).
  if (await shouldOpenSetup(ctx)) redirect("/setup");
  const t = await getTranslations("dashboard");
  const tp = await getTranslations("dashboardP3");
  const tn = await getTranslations("nav");
  const format = await getFormatter();
  const locale = await currentLocale();
  const theme = await currentTheme();
  const text = await textPicker();

  const frameworks = hasPermission(ctx, "framework:read") ? await listFrameworks(ctx) : [];
  const loaded = frameworks.filter((f) => !f.isStub);
  const primary = loaded[0];
  const [maturity, waiting, scopes, week, exec] = await Promise.all([
    primary && hasPermission(ctx, "assessment:read") ? maturityHeatmap(ctx, primary.id) : Promise.resolve(null),
    approvalInboxCount(ctx),
    scopeLabels(ctx, ctx.subject.assignments),
    canInSomeScope(ctx.subject, "task:read") && ctx.membershipId ? myDigest(ctx) : Promise.resolve(null),
    hasPermission(ctx, "report:read") ? executiveSummary(ctx) : Promise.resolve(null),
  ]);
  const level = (value: number | null) => (value == null ? "—" : format.number(value, { maximumFractionDigits: 1 }));
  const signed = (n: number) => format.number(n, { maximumFractionDigits: 1, signDisplay: "exceptZero" });

  const perms = new Set(ctx.subject.assignments.flatMap((a) => a.permissions));
  const visible = visibleNav(MAIN_NAV, perms).filter((i) => !i.soon && i.href !== "/dashboard");
  const order = [...MOTION_TABS, ...visible.map((i) => i.href)];
  const shortcuts = [...visible]
    .sort((a, b) => order.indexOf(a.href) - order.indexOf(b.href))
    .slice(0, 6)
    .map((i) => ({ href: i.href, label: tn(i.labelKey), icon: i.icon }));

  const now = new Date();
  const model: DashboardModel = {
    name: session.user.name,
    firstName: session.user.name.trim().split(/\s+/)[0] ?? session.user.name,
    greeting: localParts(now, "Asia/Riyadh").hour < 12 ? "morning" : "evening",
    date: format.dateTime(now, { dateStyle: "full" }),
    frameworks: {
      count: frameworks.length,
      loaded: loaded.length,
      controls: loaded.reduce((n, f) => n + f.controlCount, 0),
      pending: loaded.reduce((n, f) => n + f.pendingTitles, 0),
      canBrowse: hasPermission(ctx, "framework:read"),
    },
    approvals: waiting,
    week: week
      ? {
          overdue: week.overdue.length,
          dueSoon: week.dueSoon.length,
          toReview: week.toReview.length,
          items: [...week.overdue, ...week.dueSoon].slice(0, 5).map((task) => ({
            id: task.id,
            ref: task.ref,
            title: text(task.title),
            dueDate: task.dueDate,
            overdue: (task.daysOverdue ?? 0) > 0,
          })),
        }
      : null,
    exec: exec
      ? {
          open: exec.tasks.open,
          overdue: exec.tasks.overdue,
          doneWeek: exec.tasks.doneLastWeek,
          onTime: exec.tasks.onTimeRate,
          evidenceWaiting: exec.evidence.awaitingReview,
          escalations: exec.escalations.open,
          overloaded: exec.overloaded,
          frameworkLines: exec.frameworks.map((f) =>
            f.change
              ? tp("levelChange", { framework: text(f.name), level: level(f.level), target: level(f.target), change: signed(f.change) })
              : tp("levelNoChange", { framework: text(f.name), level: level(f.level), target: level(f.target) }),
          ),
          canOpenTeam: canInSomeScope(ctx.subject, "task:assign"),
        }
      : null,
    maturity: maturity
      ? {
          framework: text(maturity.framework.name),
          level: maturity.overall.level,
          target: maturity.overall.target,
          atTarget: maturity.overall.atTarget,
          assessed: maturity.overall.assessed,
          total: maturity.overall.total,
          domains: maturity.domains.map((d) => ({
            id: d.id,
            code: d.code,
            title: text(d.title),
            level: d.aggregate.level,
            target: d.aggregate.target,
          })),
        }
      : null,
    roles: ctx.subject.assignments.map((a, i) => {
      const name =
        a.roleKey in SYSTEM_ROLES ? pickText(SYSTEM_ROLES[a.roleKey as keyof typeof SYSTEM_ROLES].name, locale) : a.roleKey;
      const scoped = a.scopeType !== "tenant";
      return {
        key: `${a.roleKey}-${i}`,
        scoped,
        label: scoped
          ? `${name} · ${t("scopedTo", { scope: a.scopeId && scopes[a.scopeId] ? pickText(scopes[a.scopeId], locale) : a.scopeType })}`
          : name,
      };
    }),
    mfa: Boolean(session.user.twoFactorEnabled),
    sessionStarted: format.dateTime(session.createdAt, { dateStyle: "medium", timeStyle: "short" }),
    canAudit: hasPermission(ctx, "audit:read"),
    shortcuts,
  };

  return theme === "motion" ? <MotionDashboard m={model} /> : <ClassicDashboard m={model} />;
}
