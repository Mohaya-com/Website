import { Button, cn } from "@murshid/ui";
import { ArrowRight, BookOpen, CircleCheck, Clock, FileCheck2, Grid3x3, Inbox, Layers, ListChecks, Stamp, Target, TriangleAlert, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { getFormatter, getTranslations } from "next-intl/server";
import { NAV_ICONS } from "@/components/shell/nav-icons";
import type { DashboardModel } from "./model";
import { MarkGauge } from "@/components/shell/brand-scenes";
import { AccountCards } from "./parts";

type Tone = "light" | "gold" | "sky" | "coral";
const TONES: Record<Tone, string> = {
  light: "text-brand-cream",
  gold: "text-gold-500",
  sky: "text-navy-200",
  coral: "text-[#f2a08a]",
};
const COLUMNS = ["", "sm:grid-cols-1", "sm:grid-cols-2", "sm:grid-cols-3", "sm:grid-cols-2 xl:grid-cols-4"];

/** A navy figure box: label above, a large number below. */
function Figure({ label, value, icon: Icon, tone = "light" }: { label: string; value: string; icon: LucideIcon; tone?: Tone }) {
  return (
    <div className="surface-box relative rounded-3xl px-5 pt-5 pb-6 text-center">
      <span aria-hidden className="absolute start-4 top-4 grid size-8 place-items-center rounded-full bg-muted text-navy-300">
        <Icon className="size-4" />
      </span>
      <p className="mt-1 px-8 font-display text-sm font-medium text-muted-foreground">{label}</p>
      <p className={cn("ui-num mt-2 text-5xl leading-tight", TONES[tone])}>{value}</p>
    </div>
  );
}

/** A figure group: a light panel with a heading, a progress bar and navy boxes. */
function Group({
  title,
  note,
  icon: Icon,
  gold = false,
  progress,
  actions,
  figures,
  children,
}: {
  title: string;
  /** A short line under the heading. */
  note?: string;
  icon: LucideIcon;
  gold?: boolean;
  progress?: { share: number; label: ReactNode };
  actions?: ReactNode;
  figures: ReactNode[];
  children?: ReactNode;
}) {
  const bar = gold ? "bg-gold-600" : "bg-navy-900";
  return (
    <section className="rounded-card border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center gap-3 px-1.5 pt-2 pb-4">
        <span aria-hidden className="grid size-10 place-items-center rounded-full bg-navy-900 text-gold-500">
          <Icon className="size-5" />
        </span>
        <div className="min-w-0">
          <h2 className="font-display text-xl font-medium text-navy-900">{title}</h2>
          {note ? <p className="text-sm text-muted-foreground">{note}</p> : null}
        </div>
        <div className="ms-auto flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          {progress ? (
            <>
              <span aria-hidden className="h-1.5 w-32 overflow-hidden rounded-full bg-navy-900/10">
                <span
                  className={cn("block h-full rounded-full", bar)}
                  style={{ width: `${Math.round(Math.max(0, Math.min(1, progress.share)) * 100)}%` }}
                />
              </span>
              <span>{progress.label}</span>
            </>
          ) : null}
          {actions}
        </div>
      </div>
      <div className={cn("grid gap-3", COLUMNS[Math.min(figures.length, 4)])}>{figures}</div>
      {children}
    </section>
  );
}

/**
 * The classic dashboard: the greeting on the website's navy field, the mark as the compliance gauge, figure groups in
 * navy boxes, then pill shortcuts and the account cards.
 */
export async function ClassicDashboard({ m }: { m: DashboardModel }) {
  const t = await getTranslations("dashboard");
  const tp = await getTranslations("dashboardP3");
  const format = await getFormatter();
  const n = (value: number) => format.number(value);
  const level = (value: number | null) => (value == null ? "—" : format.number(value, { maximumFractionDigits: 1 }));
  const percent = (value: number | null) =>
    value == null ? "—" : format.number(value, { style: "percent", maximumFractionDigits: 0 });
  const open = (href: string, label?: string) => (
    <Button asChild size="sm" variant="outline">
      <Link href={href}>{label ?? t("open")}</Link>
    </Button>
  );

  const summary = [
    m.maturity && m.maturity.level != null
      ? t("heroMaturity", { framework: m.maturity.framework, level: level(m.maturity.level), target: level(m.maturity.target) })
      : null,
    m.exec ? t("heroTasks", { open: m.exec.open, overdue: m.exec.overdue }) : null,
    !m.exec && m.week ? tp("myWeekBody", { overdue: m.week.overdue, dueSoon: m.week.dueSoon, toReview: m.week.toReview }) : null,
  ].filter(Boolean);

  return (
    <div className="flex flex-col gap-6">
      <section className="field-dark relative isolate overflow-hidden rounded-[2rem] px-6 py-12 sm:px-10 md:py-16">
        <div className="flex flex-col gap-10 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl">
            <p className="flex items-center gap-3.5 text-sm text-navy-300 before:h-0.5 before:w-8.5 before:bg-brand-gold">{m.date}</p>
            <h1 className="mt-5 font-display text-4xl leading-[1.3] font-medium sm:text-5xl lg:text-6xl ltr:leading-[1.05] ltr:tracking-[-0.04em]">
              {t(m.greeting === "morning" ? "greetingMorning" : "greetingEvening")}
              <br />
              <span className="text-brand-gold">{m.firstName}</span>
            </h1>
            {summary.length ? (
              <p className="mt-4 max-w-xl text-base leading-8 text-navy-300">{summary.join(" ")}</p>
            ) : (
              <p className="mt-4 max-w-xl text-base leading-8 text-navy-300">{t("subtitle")}</p>
            )}
            <div className="mt-7 flex flex-wrap gap-3">
              {m.week ? (
                <Button asChild size="lg" variant="accent">
                  <Link href="/my-work">{tp("openMyWork")}</Link>
                </Button>
              ) : m.frameworks.canBrowse ? (
                <Button asChild size="lg" variant="accent">
                  <Link href="/frameworks">{t("browse")}</Link>
                </Button>
              ) : null}
              <Button asChild size="lg" variant="outline" className="hover:bg-white/10">
                <Link href="/approvals">{t("openApprovals")}</Link>
              </Button>
            </div>
          </div>
          {m.maturity ? (
            <div className="relative shrink-0 self-center text-center lg:me-10">
              <div aria-hidden className="absolute -inset-[55%] -z-10 bg-[url('/images/guilloche-dark.svg')] bg-contain bg-center bg-no-repeat" />
              <MarkGauge value={m.maturity.atTarget} label={percent(m.maturity.atTarget)} className="mx-auto size-56 lg:size-64" />
              <p className="mt-4 text-sm text-navy-300">{t("atTarget")}</p>
              <p className="ui-num mt-1 text-xl text-brand-cream">
                <bdi dir="ltr">
                  {level(m.maturity.level)} / {level(m.maturity.target)}
                </bdi>
              </p>
            </div>
          ) : null}
        </div>
      </section>

      {m.exec || m.week ? (
        <Group
          title={m.exec ? tp("exec") : t("tasksGroup")}
          note={m.exec ? tp("execBody") : undefined}
          icon={ListChecks}
          progress={m.exec && m.exec.onTime != null ? { share: m.exec.onTime, label: `${percent(m.exec.onTime)} · ${tp("onTime")}` } : undefined}
          actions={
            <>
              {m.exec?.canOpenTeam ? open("/team", tp("openTeam")) : null}
              {open(m.week ? "/my-work" : "/tasks")}
            </>
          }
          figures={
            m.exec
              ? [
                  <Figure key="open" label={tp("openTasks")} value={n(m.exec.open)} icon={Layers} />,
                  <Figure key="done" label={tp("doneWeek")} value={n(m.exec.doneWeek)} icon={CircleCheck} tone="gold" />,
                  <Figure key="overdue" label={tp("overdue")} value={n(m.exec.overdue)} icon={Clock} tone="coral" />,
                  <Figure key="over" label={tp("overloaded")} value={n(m.exec.overloaded)} icon={Users} tone="sky" />,
                ]
              : [
                  <Figure key="overdue" label={tp("overdue")} value={n(m.week!.overdue)} icon={Clock} tone="coral" />,
                  <Figure key="soon" label={t("dueSoon")} value={n(m.week!.dueSoon)} icon={Inbox} tone="sky" />,
                  <Figure key="review" label={t("toReview")} value={n(m.week!.toReview)} icon={CircleCheck} tone="gold" />,
                ]
          }
        >
          {m.week && m.week.items.length ? (
            <div className="mt-3 rounded-3xl bg-muted px-5 py-4">
              <h3 className="text-sm font-semibold text-navy-900">{tp("myWeek")}</h3>
              <ul className="mt-2 flex flex-col gap-1.5 text-sm">
                {m.week.items.map((task) => (
                  <li key={task.id}>
                    <Link href={`/tasks/${task.id}`} className="text-navy-900 underline-offset-4 hover:underline">
                      <span className="me-2 text-gold-800">
                        <bdi className="tabular-nums">{task.ref}</bdi>
                      </span>
                      {task.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </Group>
      ) : null}

      {m.maturity ? (
        <Group
          title={t("maturityCard")}
          icon={Grid3x3}
          gold
          progress={{
            share: m.maturity.total ? m.maturity.assessed / m.maturity.total : 0,
            label: t("assessed", { assessed: m.maturity.assessed, total: m.maturity.total }),
          }}
          actions={open("/maturity", t("openHeatmap"))}
          figures={[
            <Figure key="level" label={t("overall")} value={level(m.maturity.level)} icon={Grid3x3} tone="gold" />,
            <Figure key="target" label={t("target")} value={level(m.maturity.target)} icon={Target} tone="sky" />,
            <Figure key="at" label={t("atTarget")} value={percent(m.maturity.atTarget)} icon={CircleCheck} />,
          ]}
        >
          {m.exec && m.exec.frameworkLines.length ? (
            <ul className="mt-3 flex flex-col gap-1 rounded-3xl bg-muted px-5 py-4 text-sm text-navy-900">
              {m.exec.frameworkLines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : null}
        </Group>
      ) : null}

      <Group
        title={t("evidenceGroup")}
        note={t("approvalsWaiting", { count: m.approvals })}
        icon={FileCheck2}
        actions={open("/approvals", t("openApprovals"))}
        figures={[
          <Figure key="approvals" label={t("approvalsCard")} value={n(m.approvals)} icon={Stamp} tone="gold" />,
          ...(m.exec
            ? [
                <Figure key="evidence" label={tp("evidenceWaiting")} value={n(m.exec.evidenceWaiting)} icon={Inbox} tone="sky" />,
                <Figure key="esc" label={tp("escalations")} value={n(m.exec.escalations)} icon={TriangleAlert} tone="coral" />,
              ]
            : []),
        ]}
      />

      {m.frameworks.canBrowse ? (
        <Group
          title={t("frameworksCard")}
          note={t("frameworksLoaded", { count: m.frameworks.loaded })}
          icon={BookOpen}
          gold
          actions={open("/frameworks", t("browse"))}
          figures={[
            <Figure key="count" label={t("frameworksCard")} value={n(m.frameworks.count)} icon={BookOpen} />,
            <Figure key="controls" label={t("controls")} value={n(m.frameworks.controls)} icon={Layers} tone="gold" />,
            <Figure key="pending" label={t("pendingTitles")} value={n(m.frameworks.pending)} icon={Clock} tone="sky" />,
          ]}
        />
      ) : null}

      {m.shortcuts.length ? (
        <nav aria-label={t("shortcuts")}>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {m.shortcuts.map((s) => {
              const Icon = NAV_ICONS[s.icon];
              return (
                <li key={s.href}>
                  <Link
                    href={s.href}
                    className="flex items-center gap-3 rounded-full border border-border bg-surface p-2 pe-4 text-navy-900 transition-colors hover:border-gold-600"
                  >
                    <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-navy-900 text-gold-500">
                      <Icon className="size-5" />
                    </span>
                    <span className="min-w-0 flex-1 truncate font-display font-medium">{s.label}</span>
                    <ArrowRight aria-hidden className="size-4 shrink-0 text-gold-800 rtl:rotate-180" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      ) : null}

      <AccountCards m={m} />
    </div>
  );
}
