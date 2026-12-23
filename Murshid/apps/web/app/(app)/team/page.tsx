import { assignmentDecisions, teamHealth, type MemberHealth } from "@murshid/core/assignment";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, cn, EmptyState, PageHeader, Stat, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import { HeartPulse } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { decideAssignmentAction } from "@/app/(app)/tasks/actions";
import { ActionButton } from "@/components/action-button";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";
import { bdi } from "@/lib/rich";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("team"))("title") };
}

const FLAG_VARIANT = { overloaded: "destructive", burnout_risk: "warning", overdue: "warning", idle: "muted" } as const;

/** Rows the table shows before "show everyone": the most loaded first (load test, 6.5). */
const SHOWN = 50;

export default async function TeamPage({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const { ctx } = await requirePage("task:assign");
  const showAll = (await searchParams).all === "1";
  const t = await getTranslations("team");
  const format = await getFormatter();
  const text = await textPicker();
  const [health, overrides] = await Promise.all([teamHealth(ctx), assignmentDecisions(ctx, { overridesOnly: true, limit: 10 })]);
  const percent = (n: number) => format.number(n, { style: "percent", maximumFractionDigits: 0 });
  const sorted = [...health.members].sort((a, b) => b.load - a.load);
  const members = showAll ? sorted : sorted.slice(0, SHOWN);

  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle", { weeks: ctx.settings.assignment.horizonWeeks })} />
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(["overloaded", "burnout_risk", "overdue", "idle"] as const).map((f) => (
          <Stat key={f} label={t(`flag.${f}`)} value={health.counts[f]} />
        ))}
      </div>
      {members.length === 0 ? (
        <EmptyState icon={<HeartPulse />} title={t("empty")} />
      ) : (
        <Table scrollLabel={t("tableLabel")}>
          <THead>
            <tr>
              <TH>{t("member")}</TH>
              <TH>{t("load")}</TH>
              <TH>{t("openTasks")}</TH>
              <TH>{t("openHours")}</TH>
              <TH>{t("overdue")}</TH>
              <TH>{t("capacity")}</TH>
              <TH>{t("history")}</TH>
              <TH>{t("flags")}</TH>
            </tr>
          </THead>
          <TBody>
            {members.map((m) => (
              <TR key={m.membershipId}>
                <TD>
                  <span className="font-medium">{m.name}</span>
                  {m.department ? <span className="block text-xs text-muted-foreground">{text(m.department)}</span> : null}
                </TD>
                <TD className="min-w-36">
                  <LoadBar load={m.load} overloaded={health.thresholds.overloaded} label={t("loadValue", { percent: percent(m.load) })} />
                </TD>
                <TD className="tabular-nums">{m.openTasks}</TD>
                <TD className="tabular-nums">{format.number(m.openHours, { maximumFractionDigits: 0 })}</TD>
                <TD className={cn("tabular-nums", m.overdue > 0 && "font-medium text-destructive")}>{m.overdue}</TD>
                <TD className="whitespace-nowrap text-sm">{t("hoursPerWeek", { hours: m.capacityHoursPerWeek })}</TD>
                <TD>
                  <History member={m} label={t("historyLabel", { count: m.history.length })} percent={percent} />
                </TD>
                <TD>
                  <div className="flex flex-wrap gap-1">
                    {m.onLeave ? <Badge variant="outline">{t("onLeave")}</Badge> : null}
                    {m.flags.map((f) => (
                      <Badge key={f} variant={FLAG_VARIANT[f]}>
                        {t(`flag.${f}`)}
                      </Badge>
                    ))}
                  </div>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      {sorted.length > SHOWN ? (
        <p className="mt-3 text-sm text-muted-foreground" role="status">
          {showAll ? (
            <Link href="/team" className="text-accent hover:underline">
              {t("showTop", { count: SHOWN })}
            </Link>
          ) : (
            <>
              {t("showing", { shown: SHOWN, total: sorted.length })}{" "}
              <Link href="/team?all=1" className="text-accent hover:underline">
                {t("showAll")}
              </Link>
            </>
          )}
        </p>
      ) : null}

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("suggestions")}</CardTitle>
            <CardDescription>{t("suggestionsHint")}</CardDescription>
          </CardHeader>
          <CardContent>
            {health.suggestions.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("noSuggestions")}</p>
            ) : (
              <ul className="flex flex-col gap-3 text-sm">
                {health.suggestions.map((s) => (
                  <li key={s.task.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <Link href={`/tasks/${s.task.id}`} className="text-accent hover:underline">
                        <span className="me-1"><bdi className="tabular-nums">{s.task.ref}</bdi></span>
                      </Link>
                      {t("suggestion", {
                        task: text(s.task.title),
                        from: s.from.name,
                        before: percent(s.from.load),
                        to: s.to.name,
                        after: percent(s.to.loadAfter),
                      })}
                    </span>
                    <ActionButton
                      action={decideAssignmentAction.bind(null, s.task.id, "executor", s.to.id, t("rebalanceReason", { name: s.from.name }))}
                      size="sm"
                      variant="outline"
                    >
                      {t("reassign")}
                      <span className="sr-only"> {s.task.ref}</span>
                    </ActionButton>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t("decisions")}</CardTitle>
          </CardHeader>
          <CardContent>
            {overrides.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("noDecisions")}</p>
            ) : (
              <ul className="flex flex-col gap-3 text-sm">
                {overrides.map((d) => (
                  <li key={d.id}>
                    <Link href={`/tasks/${d.task.id}`} className="text-accent hover:underline">
                      {t("decision", { task: d.task.ref, chosen: d.chosen, recommended: d.recommended ?? "—" })}
                    </Link>
                    <span className="block text-xs text-muted-foreground" dir="auto">
                      {t.rich("decisionBy", {
                        bdi,
                        name: d.decidedBy,
                        date: format.dateTime(d.createdAt, { dateStyle: "medium" }),
                        reason: d.reason ?? "—",
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}

function LoadBar({ load, overloaded, label }: { load: number; overloaded: number; label: string }) {
  const width = Math.min(load / Math.max(overloaded * 1.5, 1), 1) * 100;
  const tone = load > overloaded ? "bg-destructive" : load > overloaded * 0.8 ? "bg-[#c26a1a]" : "bg-primary";
  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm tabular-nums">{label}</span>
      <div className="h-2 w-full rounded-full bg-muted" aria-hidden>
        <div className={cn("h-2 rounded-full", tone)} style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}

function History({ member, label, percent }: { member: MemberHealth; label: string; percent: (n: number) => string }) {
  if (!member.history.length) return <span className="text-muted-foreground">—</span>;
  const max = Math.max(1.5, ...member.history.map((h) => h.load));
  return (
    <div>
      <span className="sr-only">
        {label}: {member.history.map((h) => percent(h.load)).join("، ")}
      </span>
      <div className="flex h-8 items-end gap-0.5" aria-hidden>
        {member.history.map((h) => (
          <span
            key={h.weekStart}
            className={cn("w-2 rounded-sm", h.load > 1 ? "bg-destructive" : "bg-primary")}
            style={{ height: `${Math.max((h.load / max) * 100, 4)}%` }}
          />
        ))}
      </div>
    </div>
  );
}
