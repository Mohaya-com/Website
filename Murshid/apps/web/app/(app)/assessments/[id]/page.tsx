import { NotFoundError } from "@murshid/core";
import { getAssessment } from "@murshid/core/assessment";
import { Badge, PageHeader, Stat, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { ASSESSMENT_STATUS_VARIANT, CONTROL_STATUS_VARIANT } from "@/components/assessments/labels";
import { LevelBadge } from "@/components/level-badge";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

async function load(id: string) {
  const { ctx } = await requirePage("assessment:read");
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  try {
    return await getAssessment(ctx, id);
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const a = await load((await params).id);
  return { title: (await textPicker())(a.summary.title) };
}

export default async function AssessmentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const a = await load(id);
  const t = await getTranslations("assessments");
  const tc = await getTranslations("common");
  const tm = await getTranslations("maturity");
  const format = await getFormatter();
  const text = await textPicker();
  const domains = [...new Map(a.controls.map((c) => [c.domainCode, c.domainTitle])).entries()];
  const lvl = (n: number | null) => (n == null ? tm("notAssessed") : tm("levelShort", { level: n }));

  return (
    <>
      <PageHeader
        title={text(a.summary.title)}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <code className="text-xs">{a.summary.frameworkCode}</code>
            <Badge variant={ASSESSMENT_STATUS_VARIANT[a.summary.status]}>{t(`status.${a.summary.status}`)}</Badge>
            <span>{format.dateTime(a.summary.createdAt, { dateStyle: "medium" })}</span>
          </span>
        }
      />
      <div className="mb-6 grid grid-cols-3 gap-4 rounded-lg border border-border bg-surface p-4 sm:max-w-xl">
        <Stat label={t("controls")} value={format.number(a.summary.controls)} />
        <Stat label={t("suggested")} value={format.number(a.summary.suggested)} />
        <Stat label={t("confirmed")} value={format.number(a.summary.confirmed)} />
      </div>
      <div className="flex flex-col gap-6">
        {domains.map(([code, title]) => (
          <section key={code} aria-labelledby={`d-${code}`}>
            <h2 id={`d-${code}`} className="mb-2 flex items-center gap-2 font-semibold text-navy-900">
              <code>{code}</code> {text(title) || tc("untitled")}
            </h2>
            <Table>
              <THead>
                <tr>
                  <TH>{t("control")}</TH>
                  <TH>{tc("status")}</TH>
                  <TH>{t("answers")}</TH>
                  <TH>{t("aiSuggestion")}</TH>
                  <TH>{t("confirmedLevel")}</TH>
                  <TH>{t("target")}</TH>
                </tr>
              </THead>
              <TBody>
                {a.controls
                  .filter((c) => c.domainCode === code)
                  .map((c) => (
                    <TR key={c.id}>
                      <TD>
                        <Link href={`/assessments/${id}/controls/${c.id}`} className="flex gap-2 text-accent hover:underline">
                          <code className="text-xs font-semibold">{c.code}</code>
                          <span>{text(c.title) || tc("untitled")}</span>
                        </Link>
                      </TD>
                      <TD>
                        <Badge variant={CONTROL_STATUS_VARIANT[c.status]}>{t(`controlStatus.${c.status}`)}</Badge>
                      </TD>
                      <TD className="tabular-nums">{c.questions ? `${c.answered}/${c.questions}` : "—"}</TD>
                      <TD>{c.aiSuggestedLevel != null ? <LevelBadge level={c.aiSuggestedLevel} label={lvl(c.aiSuggestedLevel)} /> : "—"}</TD>
                      <TD>
                        {c.status === "confirmed" ? <LevelBadge level={c.currentLevel} label={lvl(c.currentLevel)} /> : "—"}
                      </TD>
                      <TD className="tabular-nums">{c.targetLevel ?? "—"}</TD>
                    </TR>
                  ))}
              </TBody>
            </Table>
          </section>
        ))}
      </div>
    </>
  );
}
