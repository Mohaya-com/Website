import { Badge, Button, cn } from "@murshid/ui";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { getFormatter, getTranslations } from "next-intl/server";
import { LEVEL_MAX, type DashboardModel } from "./model";
import { AccountCards } from "./parts";

/** "(01)" and a section name on one side, a note on the other, over a hairline. */
function SectionMeta({ index, title, note }: { index: number; title: string; note?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3 text-sm text-muted-foreground">
      <h2 className="flex items-center gap-3 font-display font-medium text-navy-900">
        <span className="ui-num text-xs text-muted-foreground">
          <bdi dir="ltr">({String(index).padStart(2, "0")})</bdi>
        </span>
        {title}
      </h2>
      {note ? <span>{note}</span> : null}
    </div>
  );
}

/** A number card for section (02). */
function NumberCard({ index, title, sub, value }: { index: number; title: string; sub?: string; value: string }) {
  return (
    <div className="flex min-h-60 flex-col rounded-card border border-border bg-surface p-6">
      <span className="ui-num text-end text-xs text-muted-foreground">
        <bdi dir="ltr">0{index}</bdi>
      </span>
      <h3 className="mt-1 font-display text-xl font-medium text-navy-900">{title}</h3>
      {sub ? <p className="mt-1 text-sm text-muted-foreground">{sub}</p> : null}
      <p className="ui-num mt-auto pt-6 text-end text-6xl leading-none text-navy-900">{value}</p>
    </div>
  );
}

/**
 * The motion dashboard: five numbered sections, from a large greeting with today's position to an
 * index of where to go next.
 */
export async function MotionDashboard({ m }: { m: DashboardModel }) {
  const t = await getTranslations("dashboard");
  const tp = await getTranslations("dashboardP3");
  const format = await getFormatter();
  const n = (value: number) => format.number(value);
  const level = (value: number | null) => (value == null ? "—" : format.number(value, { maximumFractionDigits: 1 }));
  const percent = (value: number | null) =>
    value == null ? "—" : format.number(value, { style: "percent", maximumFractionDigits: 0 });

  const numbers: Array<{ title: string; sub?: string; value: string }> = m.exec
    ? [
        { title: tp("openTasks"), sub: m.exec.onTime != null ? `${percent(m.exec.onTime)} · ${tp("onTime")}` : undefined, value: n(m.exec.open) },
        { title: tp("overdue"), value: n(m.exec.overdue) },
        { title: tp("evidenceWaiting"), value: n(m.exec.evidenceWaiting) },
        { title: t("approvalsCard"), sub: t("approvalsWaiting", { count: m.approvals }), value: n(m.approvals) },
      ]
    : [
        ...(m.week
          ? [
              { title: tp("overdue"), value: n(m.week.overdue) },
              { title: t("dueSoon"), value: n(m.week.dueSoon) },
              { title: t("toReview"), value: n(m.week.toReview) },
            ]
          : [
              { title: t("frameworksCard"), value: n(m.frameworks.count) },
              { title: t("controls"), value: n(m.frameworks.controls) },
              { title: t("pendingTitles"), value: n(m.frameworks.pending) },
            ]),
        { title: t("approvalsCard"), sub: t("approvalsWaiting", { count: m.approvals }), value: n(m.approvals) },
      ];

  let section = 0;
  const next = () => ++section;

  return (
    <div className="flex flex-col gap-20">
      <section className="flex flex-col">
        <SectionMeta
          index={next()}
          title={t("sectionLive")}
          note={
            <span className="inline-flex items-center gap-2">
              <span aria-hidden className="size-2 rounded-full bg-gold-600 shadow-[0_0_0_4px_var(--color-gold-100)]" />
              {m.date}
            </span>
          }
        />
        <h1 className="mt-10 font-display text-5xl leading-[1.25] font-medium text-navy-900 sm:text-6xl lg:text-7xl ltr:leading-[1.02] ltr:tracking-[-0.04em]">
          {t(m.greeting === "morning" ? "greetingMorning" : "greetingEvening")}
          <span className="block text-gold-700">{m.firstName}</span>
        </h1>
        <div className="mt-12 flex flex-col gap-8 lg:flex-row lg:items-center lg:gap-12">
          {m.maturity ? (
            <div>
              <p className="mb-3 text-sm text-muted-foreground">{t("maturityBody", { framework: m.maturity.framework })}</p>
              <p className="ui-num text-6xl leading-none text-navy-900">
                <bdi dir="ltr">
                  {level(m.maturity.level)}/{level(m.maturity.target)}
                </bdi>
              </p>
            </div>
          ) : null}
          <div className="max-w-md">
            <p className="text-base leading-8 text-muted-foreground">
              {m.exec
                ? t("heroTasks", { open: m.exec.open, overdue: m.exec.overdue })
                : m.week
                  ? tp("myWeekBody", { overdue: m.week.overdue, dueSoon: m.week.dueSoon, toReview: m.week.toReview })
                  : t("subtitle")}
            </p>
            <div className="mt-4 flex flex-wrap gap-2.5">
              {m.week ? (
                <Button asChild size="lg">
                  <Link href="/my-work">{tp("openMyWork")}</Link>
                </Button>
              ) : null}
              <Button asChild size="lg" variant="outline">
                <Link href="/approvals">{t("openApprovals")}</Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-[2rem] bg-muted px-5 py-8 sm:px-8 md:px-10 md:py-10">
        <SectionMeta index={next()} title={m.exec ? tp("exec") : t("sectionNumbers")} note={m.exec ? tp("execBody") : undefined} />
        <div className="mt-7 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {numbers.map((card, i) => (
            <NumberCard key={card.title} index={i + 1} {...card} />
          ))}
        </div>
      </section>

      {m.maturity && m.maturity.domains.length ? (
        <section>
          <SectionMeta
            index={next()}
            title={t("sectionDomains")}
            note={t("assessed", { assessed: m.maturity.assessed, total: m.maturity.total })}
          />
          <p className="mt-6 max-w-2xl text-sm text-muted-foreground">{t("sectionDomainsNote", { framework: m.maturity.framework })}</p>
          <ul className="mt-6 flex flex-col">
            {m.maturity.domains.map((d) => {
              const at = (value: number) => `${(Math.max(0, Math.min(LEVEL_MAX, value)) / LEVEL_MAX) * 100}%`;
              return (
                <li key={d.id} className="grid items-center gap-2 border-b border-border py-4 md:grid-cols-[minmax(0,18rem)_1fr] md:gap-8">
                  <span className="min-w-0 text-sm text-navy-900">
                    <span className="me-2 text-gold-800">
                      <bdi className="ui-num">{d.code}</bdi>
                    </span>
                    {d.title}
                  </span>
                  <span className="relative block h-8">
                    <span className="sr-only">{t("domainLevel", { level: level(d.level), target: level(d.target) })}</span>
                    <span aria-hidden className="absolute inset-x-0 top-1/2 h-px bg-border" />
                    {Array.from({ length: LEVEL_MAX + 1 }, (_, i) => (
                      <span
                        key={i}
                        aria-hidden
                        className="absolute top-1/2 h-2 w-px -translate-y-1/2 bg-input"
                        style={{ insetInlineStart: at(i) }}
                      />
                    ))}
                    {d.target != null ? (
                      <span
                        aria-hidden
                        className="absolute top-1/2 h-5 w-0.5 -translate-y-1/2 rounded-full bg-navy-900"
                        style={{ insetInlineStart: at(d.target) }}
                      />
                    ) : null}
                    {d.level != null ? (
                      <span
                        aria-hidden
                        className="absolute top-1/2 size-4 -translate-y-1/2 rounded-full bg-gold-600 ring-4 ring-gold-100 ltr:-translate-x-1/2 rtl:translate-x-1/2"
                        style={{ insetInlineStart: at(d.level) }}
                      />
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-2">
              <span aria-hidden className="size-3 rounded-full bg-gold-600" />
              {t("legendLevel")}
            </span>
            <span className="inline-flex items-center gap-2">
              <span aria-hidden className="h-4 w-0.5 rounded-full bg-navy-900" />
              {t("target")}
            </span>
            <Link href="/maturity" className="ms-auto font-medium text-navy-900 underline underline-offset-4">
              {t("openHeatmap")}
            </Link>
          </div>
        </section>
      ) : null}

      {m.week ? (
        <section>
          <SectionMeta index={next()} title={t("sectionDue")} note={tp("myWeekBody", { overdue: m.week.overdue, dueSoon: m.week.dueSoon, toReview: m.week.toReview })} />
          {m.week.items.length ? (
            <ul className="mt-2 flex flex-col">
              {m.week.items.map((task) => (
                <li key={task.id}>
                  <Link
                    href={`/tasks/${task.id}`}
                    className="group flex flex-wrap items-center gap-x-6 gap-y-1 border-b border-border py-5"
                  >
                    <span className="ui-num w-24 shrink-0 text-sm text-muted-foreground">
                      <bdi>{task.ref}</bdi>
                    </span>
                    <span className="min-w-0 flex-1 font-display text-lg font-medium text-navy-900 group-hover:text-gold-800">{task.title}</span>
                    {task.overdue ? <Badge variant="destructive">{tp("overdue")}</Badge> : null}
                    {task.dueDate ? (
                      <span className="text-sm text-muted-foreground">
                        {format.dateTime(new Date(`${task.dueDate}T12:00:00Z`), { dateStyle: "medium" })}
                      </span>
                    ) : null}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-6 text-sm text-muted-foreground">{t("nothingDue")}</p>
          )}
        </section>
      ) : null}

      {m.shortcuts.length ? (
        <section>
          <SectionMeta index={next()} title={t("sectionNext")} />
          <nav aria-label={t("shortcuts")}>
            <ol className="flex flex-col">
              {m.shortcuts.map((s, i) => (
                <li key={s.href}>
                  <Link
                    href={s.href}
                    className="group flex items-center gap-6 border-b border-border py-6 text-navy-900 transition-colors hover:text-gold-800"
                  >
                    <span className="ui-num w-10 shrink-0 text-sm text-muted-foreground">
                      <bdi dir="ltr">{String(i + 1).padStart(2, "0")}</bdi>
                    </span>
                    <span className="min-w-0 flex-1 truncate py-1 font-display text-2xl leading-[1.4] font-medium sm:text-4xl">{s.label}</span>
                    <ArrowRight
                      aria-hidden
                      className={cn("size-8 shrink-0 transition-transform rtl:rotate-180", "group-hover:translate-x-1 rtl:group-hover:-translate-x-1")}
                    />
                  </Link>
                </li>
              ))}
            </ol>
          </nav>
        </section>
      ) : null}

      <AccountCards m={m} />
    </div>
  );
}
