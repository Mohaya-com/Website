import { hasPermission } from "@murshid/core";
import { listAssessments } from "@murshid/core/assessment";
import { getFrameworkTree, listFrameworks } from "@murshid/core/frameworks";
import { Badge, EmptyState, PageHeader, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import { ClipboardCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { ASSESSMENT_STATUS_VARIANT } from "@/components/assessments/labels";
import { NewAssessmentForm } from "@/components/assessments/new-assessment-form";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("assessments"))("title") };
}

export default async function AssessmentsPage() {
  const { ctx } = await requirePage("assessment:read");
  const t = await getTranslations("assessments");
  const tc = await getTranslations("common");
  const format = await getFormatter();
  const text = await textPicker();
  const assessments = await listAssessments(ctx);
  const canCreate = hasPermission(ctx, "assessment:manage") && hasPermission(ctx, "framework:read");
  const frameworks = canCreate
    ? await Promise.all(
        (await listFrameworks(ctx))
          .filter((f) => !f.isStub)
          .map(async (f) => {
            const tree = await getFrameworkTree(ctx, f.id);
            return {
              id: f.id,
              label: `${f.code} · ${text(f.name)}`,
              domains: tree.domains.map((d) => ({ code: d.code, label: text(d.title) || tc("untitled") })),
            };
          }),
      )
    : [];

  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <section aria-labelledby="assessment-list">
          <h2 id="assessment-list" className="sr-only">
            {t("title")}
          </h2>
          {assessments.length === 0 ? (
            <EmptyState icon={<ClipboardCheck />} title={t("none")} description={t("noneHint")} />
          ) : (
            <Table>
              <THead>
                <tr>
                  <TH>{t("assessment")}</TH>
                  <TH>{t("framework")}</TH>
                  <TH>{tc("status")}</TH>
                  <TH>{t("progress")}</TH>
                  <TH>{t("created")}</TH>
                </tr>
              </THead>
              <TBody>
                {assessments.map((a) => (
                  <TR key={a.id}>
                    <TD>
                      <Link href={`/assessments/${a.id}`} className="font-medium text-accent hover:underline">
                        {text(a.title)}
                      </Link>
                    </TD>
                    <TD>
                      <code className="text-xs">{a.frameworkCode}</code>
                    </TD>
                    <TD>
                      <Badge variant={ASSESSMENT_STATUS_VARIANT[a.status]}>{t(`status.${a.status}`)}</Badge>
                    </TD>
                    <TD className="tabular-nums">{t("confirmedOf", { confirmed: a.confirmed, total: a.controls })}</TD>
                    <TD>{format.dateTime(a.createdAt, { dateStyle: "medium" })}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </section>
        {canCreate && frameworks.length > 0 ? <NewAssessmentForm frameworks={frameworks} /> : null}
      </div>
    </>
  );
}
