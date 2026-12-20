import { hasPermission } from "@murshid/core";
import { getBenchmark, type BenchmarkRow } from "@murshid/core/benchmarking";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  Label,
  PageHeader,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@murshid/ui";
import { Scale } from "lucide-react";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { ParticipationForm } from "@/components/benchmark/participation-form";
import { RangeBar } from "@/components/benchmark/range-bar";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("benchmark"))("title") };
}

const UUID = /^[0-9a-f-]{36}$/i;
const POSITION_VARIANT = { below_p25: "warning", p25_median: "muted", median_p75: "accent", above_p75: "success" } as const;

export default async function BenchmarkPage({ searchParams }: { searchParams: Promise<{ framework?: string; cohort?: string }> }) {
  const { ctx } = await requirePage("benchmark:read", { tenantWide: true });
  const sp = await searchParams;
  const t = await getTranslations("benchmark");
  const format = await getFormatter();
  const text = await textPicker();
  const first = await getBenchmark(ctx, { cohort: sp.cohort === "segment" ? "segment" : "all" });
  const chosen = sp.framework && UUID.test(sp.framework) ? first.frameworks.find((f) => f.id === sp.framework) : undefined;
  const view = chosen && chosen.id !== first.framework?.id ? await getBenchmark(ctx, { frameworkId: chosen.id, cohort: sp.cohort === "segment" ? "segment" : "all" }) : first;
  const { participation } = view;
  const canManage = hasPermission(ctx, "benchmark:manage");
  const lvl = (n: number | null | undefined) => (n == null ? "—" : format.number(n, { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
  const date = (d: Date) => format.dateTime(d, { dateStyle: "long" });
  const anyCohort = view.rows.some((r) => r.cohort);
  const rowTitle = (r: BenchmarkRow) => (r.scope === "framework" ? t("overall") : text(r.title) || r.code);

  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("howTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex list-disc flex-col gap-1.5 ps-5 text-sm">
              <li>{t("how1")}</li>
              <li>{t("how2", { min: view.minPeers })}</li>
              <li>{t("how3")}</li>
              <li>{t("how4")}</li>
              <li>{t("how5")}</li>
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="min-w-0">{t("participation")}</CardTitle>
              <Badge className="shrink-0" variant={participation.participating ? "success" : "muted"}>
                {participation.participating ? t("participating") : t("notParticipating")}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {participation.participating && participation.optedInAt ? (
              <p className="text-sm text-muted-foreground">
                {t("since", { date: date(participation.optedInAt) })} · {t(`segments.${participation.segment}`)}
              </p>
            ) : null}
            <p className="text-sm">{t("peers", { count: view.peerCount })}</p>
            {canManage ? (
              <ParticipationForm participating={participation.participating} segment={participation.segment} />
            ) : (
              <p className="text-sm text-muted-foreground">{t("askAdmin")}</p>
            )}
          </CardContent>
        </Card>
      </div>

      {!view.framework ? (
        <EmptyState icon={<Scale />} title={t("noFramework")} />
      ) : (
        <section className="flex flex-col gap-4">
          <form method="get" className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-surface p-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="b-framework">{t("framework")}</Label>
              <Select id="b-framework" name="framework" defaultValue={view.framework.id} className="min-w-56">
                {view.frameworks.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.code} · {text(f.name)}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="b-cohort">{t("cohort")}</Label>
              <Select id="b-cohort" name="cohort" defaultValue={view.cohort === "all" ? "all" : "segment"}>
                <option value="all">{t("cohorts.all")}</option>
                {participation.segment !== "all" ? <option value="segment">{t("cohorts.segment", { band: t(`segments.${participation.segment}`) })}</option> : null}
              </Select>
            </div>
            <Button type="submit" variant="outline">
              {t("show")}
            </Button>
          </form>

          {!participation.participating ? (
            <Alert tone="info">{t("joinToSee")}</Alert>
          ) : !anyCohort ? (
            <Alert tone="info">{t("tooFew", { count: view.peerCount, min: view.minPeers })}</Alert>
          ) : null}

          <Table scrollLabel={t("comparison")}>
            <THead>
              <TR>
                <TH>{t("domain")}</TH>
                <TH>{t("yourLevel")}</TH>
                <TH>{t("range")}</TH>
                <TH>{t("p25")}</TH>
                <TH>{t("median")}</TH>
                <TH>{t("p75")}</TH>
                <TH>{t("position")}</TH>
              </TR>
            </THead>
            <TBody>
              {view.rows.map((r) => (
                <TR key={`${r.scope}:${r.id}`} className={r.scope === "framework" ? "font-medium" : undefined}>
                  <TD>
                    <span className="flex min-w-0 flex-col">
                      <span>{rowTitle(r)}</span>
                      {r.scope === "domain" ? (
                        <span className="text-xs text-muted-foreground" dir="ltr">
                          {r.code}
                        </span>
                      ) : null}
                    </span>
                  </TD>
                  <TD className="tabular-nums">{r.level == null ? t("noLevel") : lvl(r.level)}</TD>
                  <TD>{r.cohort ? <RangeBar level={r.level} {...r.cohort} /> : <span className="text-xs text-muted-foreground">{participation.participating ? t("notEnough", { min: view.minPeers }) : "—"}</span>}</TD>
                  <TD className="tabular-nums">{lvl(r.cohort?.p25)}</TD>
                  <TD className="tabular-nums">{lvl(r.cohort?.median)}</TD>
                  <TD className="tabular-nums">{lvl(r.cohort?.p75)}</TD>
                  <TD>{r.position ? <Badge variant={POSITION_VARIANT[r.position]}>{t(`positions.${r.position}`)}</Badge> : "—"}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <p className="text-xs text-muted-foreground">
            {t("legend")}
            {view.levelAt ? ` ${t("levelAt", { date: date(view.levelAt) })}` : ""}
          </p>
        </section>
      )}
    </>
  );
}
