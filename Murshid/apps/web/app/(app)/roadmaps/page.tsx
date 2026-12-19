import { hasPermission } from "@murshid/core";
import { aiStatus } from "@murshid/core/ai";
import { listFrameworks } from "@murshid/core/frameworks";
import { listGoals } from "@murshid/core/planning";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, PageHeader } from "@murshid/ui";
import { Route } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { AiStatusNote } from "@/components/ai/ai-status-note";
import { GenerateRoadmapForm } from "@/components/roadmaps/generate-form";
import { GoalForm } from "@/components/roadmaps/goal-form";
import { ROADMAP_STATUS_VARIANT } from "@/components/roadmaps/labels";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("roadmaps"))("title") };
}

export default async function RoadmapsPage() {
  const { ctx } = await requirePage("roadmap:read");
  const t = await getTranslations("roadmaps");
  const format = await getFormatter();
  const text = await textPicker();
  const goals = await listGoals(ctx);
  const manage = hasPermission(ctx, "roadmap:manage");
  const frameworks =
    manage && hasPermission(ctx, "framework:read")
      ? (await listFrameworks(ctx)).filter((f) => !f.isStub).map((f) => ({ id: f.id, label: `${f.code} · ${text(f.name)}` }))
      : [];
  const now = new Date();
  const nextMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
  const ai = aiStatus(ctx).available;

  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      {manage ? (
        <div className="mb-4">
          <AiStatusNote ctx={ctx} />
        </div>
      ) : null}
      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <div className="flex flex-col gap-4">
          {goals.length === 0 ? <EmptyState icon={<Route />} title={t("noGoals")} description={t("noGoalsHint")} /> : null}
          {goals.map((g) => (
            <Card key={g.id} aria-labelledby={`goal-${g.id}`}>
              <CardHeader>
                <CardTitle id={`goal-${g.id}`}>{text(g.statement)}</CardTitle>
                <CardDescription>
                  {t("goalMeta", {
                    level: g.targetLevel,
                    deadline: format.dateTime(g.deadline, { dateStyle: "medium", timeZone: "UTC" }),
                    frameworks: g.frameworks.map((f) => f.code).join(" + "),
                  })}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {g.roadmaps.length ? (
                  <ul className="flex flex-col gap-1 text-sm">
                    {g.roadmaps.map((r) => (
                      <li key={r.id} className="flex flex-wrap items-center gap-2">
                        <Link href={`/roadmaps/${r.id}`} className="font-medium text-accent hover:underline">
                          {t("version", { version: r.version })}
                        </Link>
                        <Badge variant={ROADMAP_STATUS_VARIANT[r.status as keyof typeof ROADMAP_STATUS_VARIANT]}>
                          {t(`status.${r.status}`)}
                        </Badge>
                        <span className="text-xs text-muted-foreground">
                          {format.dateTime(r.approvedAt ?? r.createdAt, { dateStyle: "medium" })}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">{t("noRoadmaps")}</p>
                )}
                {manage ? <GenerateRoadmapForm goalId={g.id} defaultStart={nextMonth} disabled={!ai} /> : null}
              </CardContent>
            </Card>
          ))}
        </div>
        {manage && frameworks.length ? <GoalForm frameworks={frameworks} /> : null}
      </div>
    </>
  );
}
