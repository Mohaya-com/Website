import { listEvidence } from "@murshid/core/evidence";
import { taskRef } from "@murshid/shared";
import { Badge, cn, EmptyState, PageHeader, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import { FileCheck2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { COACH_VERDICT_VARIANT, EVIDENCE_QUEUES, type EvidenceQueue } from "@/components/evidence/labels";
import { EVIDENCE_STATUS_VARIANT } from "@/components/tasks/labels";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("evidence"))("title") };
}

export default async function EvidencePage({ searchParams }: { searchParams: Promise<{ queue?: string }> }) {
  const { ctx } = await requirePage("evidence:read");
  const sp = await searchParams;
  const queue: EvidenceQueue = EVIDENCE_QUEUES.includes(sp.queue as EvidenceQueue) ? (sp.queue as EvidenceQueue) : "all";
  const t = await getTranslations("evidence");
  const format = await getFormatter();
  const text = await textPicker();
  const rows = await listEvidence(ctx, { queue });
  const day = (d: string | null) => (d ? format.dateTime(new Date(`${d}T00:00:00Z`), { dateStyle: "medium", timeZone: "UTC" }) : "—");

  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <nav aria-label={t("queueLabel")} className="mb-4 flex flex-wrap gap-1">
        {EVIDENCE_QUEUES.map((q) => (
          <Link
            key={q}
            href={q === "all" ? "/evidence" : `/evidence?queue=${q}`}
            aria-current={q === queue ? "page" : undefined}
            className={cn(
              "rounded-full border px-3 py-1 text-sm",
              q === queue ? "border-gold-800 bg-gold-50 text-gold-900" : "border-border text-muted-foreground hover:text-navy-900",
            )}
          >
            {t(`queue.${q}`)}
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <EmptyState icon={<FileCheck2 />} title={t("empty")} />
      ) : (
        <Table scrollLabel={t("tableLabel")}>
          <THead>
            <tr>
              <TH>{t("columns.ref")}</TH>
              <TH>{t("columns.title")}</TH>
              <TH>{t("columns.status")}</TH>
              <TH>{t("columns.controls")}</TH>
              <TH>{t("columns.tasks")}</TH>
              <TH>{t("columns.submittedBy")}</TH>
              <TH>{t("columns.validUntil")}</TH>
              <TH>{t("columns.coach")}</TH>
            </tr>
          </THead>
          <TBody>
            {rows.map((row) => (
              <TR key={row.id}>
                <TD className="whitespace-nowrap tabular-nums">
                  <bdi>{row.ref}</bdi>
                  {row.version > 1 ? <span className="ms-1 text-xs text-muted-foreground">v{row.version}</span> : null}
                </TD>
                <TD>
                  <Link href={`/evidence/${row.id}`} className="text-accent hover:underline">
                    <bdi>{row.title}</bdi>
                  </Link>
                  <span className="ms-2 text-xs text-muted-foreground">{t(`kind.${row.kind}`)}</span>
                </TD>
                <TD>
                  <Badge variant={EVIDENCE_STATUS_VARIANT[row.status]}>{t(`status.${row.status}`)}</Badge>
                </TD>
                <TD className="text-sm">
                  <bdi>{row.controls.map((c) => c.code).join("، ") || "—"}</bdi>
                </TD>
                <TD className="text-sm">
                  {row.tasks.length
                    ? row.tasks.map((task, i) => (
                        <span key={task.id}>
                          {i ? "، " : ""}
                          <Link href={`/tasks/${task.id}`} className="text-accent hover:underline">
                            <bdi>{taskRef(task.number)}</bdi>
                            <span className="sr-only"> {text(task.title)}</span>
                          </Link>
                        </span>
                      ))
                    : "—"}
                </TD>
                <TD className="text-sm">{row.submittedBy ?? "—"}</TD>
                <TD className="whitespace-nowrap text-sm">{day(row.validUntil)}</TD>
                <TD>
                  {row.coachVerdict ? (
                    <Badge variant={COACH_VERDICT_VARIANT[row.coachVerdict]}>{t(`coach.verdict.${row.coachVerdict}`)}</Badge>
                  ) : (
                    "—"
                  )}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </>
  );
}
