import { Button, cn } from "@murshid/ui";
import { ArrowRight, BookOpen, CircleCheck, Clock, FileCheck2, Grid3x3, Inbox, Layers, ListChecks, Stamp, Target, TriangleAlert, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { getFormatter, getTranslations } from "next-intl/server";
import { NAV_ICONS } from "@/components/shell/nav-icons";
import type { DashboardModel } from "./model";
import { AccountCards, Ring } from "./parts";

type Tone = "light" | "gold" | "sky" | "coral";
const TONES: Record<Tone, string> = {
  light: "text-[#f4f1e8]",
  gold: "text-gold-500",
  sky: "text-[#a9c1ee]",
  coral: "text-[#f2a08a]",
};
const COLUMNS = ["", "sm:grid-cols-1", "sm:grid-cols-2", "sm:grid-cols-3", "sm:grid-cols-2 xl:grid-cols-4"];

/** A navy figure box: label above, a large serif number below. */
function Figure({ label, value, icon: Icon, tone = "light" }: { label: string; value: string; icon: LucideIcon; tone?: Tone }) {
  return (
    <div className="surface-box relative rounded-3xl px-5 pt-5 pb-6 text-center">
      <span aria-hidden className="absolute start-4 top-4 grid size-8 place-items-center rounded-full bg-[#1e3870] text-[#a9b6cf]">
        <Icon className="size-4" />
      </span>
      <p className="mt-1 px-8 text-sm font-semibold text-muted-foreground">{label}</p>
      <p className={cn("ui-num mt-2 text-5xl leading-tight", TONES[tone])}>{value}</p>
    </div>
  );
}

/** A figure group: a grey panel with a coloured top edge, a heading, a progress bar and navy boxes. */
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
  const edge = gold ? "from-gold-700 to-[#e9c98a]" : "from-navy-900 to-[#6f86b5]";
  return (
    <section className="relative overflow-hidden rounded-card border border-white/80 bg-[linear-gradient(180deg,rgb(225_229_237/0.92),rgb(205_212_224/0.88))] p-4 shadow-card">
      <span aria-hidden className={cn("absolute inset-x-0 top-0 h-1.5 bg-linear-to-r", edge)} />
      <div className="flex flex-wrap items-center gap-3 px-1.5 pt-2 pb-4">
        <span aria-hidden className="grid size-10 place-items-center rounded-full bg-navy-900 text-gold-500">
          <Icon className="size-5" />
        </span>
        <div className="min-w-0">
          <h2 className="font-display text-2xl text-navy-900">{title}</h2>
          {note ? <p className="text-sm text-navy-800">{note}</p> : null}
        </div>
        <div className="ms-auto flex flex-wrap items-center gap-3 text-sm text-navy-800">
          {progress ? (
            <>
              <span aria-hidden className="h-1.5 w-32 overflow-hidden rounded-full bg-navy-900/10">
                <span
                  className={cn("block h-full rounded-full bg-linear-to-r", edge)}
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
 * The classic dashboard: a photo hero with the greeting and the compliance ring, figure groups in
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
      <section className="relative isolate overflow-hidden rounded-[2.25rem] bg-navy-900 bg-[url('/images/hero-riyadh.webp')] bg-cover bg-center px-6 pt-16 pb-12 shadow-[0_30px_60px_-30px_rgb(11_31_75/0.6)] sm:px-10 md:pt-24 md:pb-14">
        <div
          aria-hidden
          className="absolute inset-0 -z-10 from-[rgb(7_20_52/0.96)] via-[rgb(11_31_75/0.86)] to-[rgb(11_31_75/0.5)] ltr:bg-linear-to-r rtl:bg-linear-to-l"
        />
        <div className="flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <p className="flex items-center gap-3 text-sm text-[#c9d3e6] before:h-px before:w-8 before:bg-current">{m.date}</p>
            <h1 className="mt-5 font-display text-5xl leading-[1.25] text-[#f4f1e8] sm:text-6xl lg:text-7xl">
              {t(m.greeting === "morning" ? "greetingMorning" : "greetingEvening")}
              <br />
              <span className="text-gold-500">{m.firstName}</span>
            </h1>
            {summary.length ? (
              <p className="mt-4 max-w-xl text-base leading-8 text-[#dce2ec]">{summary.join(" ")}</p>
            ) : (
              <p className="mt-4 max-w-xl text-base leading-8 text-[#dce2ec]">{t("subtitle")}</p>
            )}
            <div className="mt-7 flex flex-wrap gap-3">
              {m.week ? (
                <Button asChild size="lg" className="bg-[#e9ecf2] text-navy-900 hover:bg-white">
                  <Link href="/my-work">{tp("openMyWork")}</Link>
                </Button>
              ) : m.frameworks.canBrowse ? (
                <Button asChild size="lg" className="bg-[#e9ecf2] text-navy-900 hover:bg-white">
                  <Link href="/frameworks">{t("browse")}</Link>
                </Button>
              ) : null}
              <Button asChild size="lg" variant="ghost" className="border border-white/40 text-white hover:bg-white/10">
                <Link href="/approvals">{t("openApprovals")}</Link>
              </Button>
            </div>
          </div>
          {m.maturity ? (
            <div className="w-52 shrink-0 self-start rounded-[1.75rem] border border-white/25 bg-white/10 px-4 py-6 text-center backdrop-blur-md lg:self-auto">
              <div className="flex justify-center">
                <Ring
                  value={m.maturity.atTarget}
                  color="#e9b44c"
                  track="rgb(255 255 255 / 0.16)"
                  label={percent(m.maturity.atTarget)}
                  labelClassName="fill-[#f4f1e8] font-num text-[2.5rem]"
                />
              </div>
              <p className="mt-3 text-sm text-[#c9d3e6]">{t("atTarget")}</p>
              <p className="ui-num mt-1 text-2xl text-[#f4f1e8]">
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
            <div className="mt-3 rounded-3xl bg-white/70 px-5 py-4">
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
            <ul className="mt-3 flex flex-col gap-1 rounded-3xl bg-white/70 px-5 py-4 text-sm text-navy-900">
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
                    className="flex items-center gap-3 rounded-full border border-navy-900/10 bg-white p-2 pe-4 text-navy-900 shadow-[0_10px_24px_-18px_rgb(11_31_75/0.5)] transition-colors hover:border-gold-700"
                  >
                    <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-navy-900 text-gold-500">
                      <Icon className="size-5" />
                    </span>
                    <span className="min-w-0 flex-1 truncate font-semibold">{s.label}</span>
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
