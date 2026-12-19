import { NotFoundError } from "@murshid/core";
import { getEvidence } from "@murshid/core/evidence";
import { taskRef } from "@murshid/shared";
import { Alert, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, PageHeader } from "@murshid/ui";
import { Download } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { runCoachAction, submitEvidenceAction } from "@/app/(app)/evidence/actions";
import { ActionButton } from "@/components/action-button";
import { EvidenceDraftForm } from "@/components/evidence/draft-form";
import { CHECK_SEVERITY_VARIANT, COACH_VERDICT_VARIANT, CRITERION_VARIANT } from "@/components/evidence/labels";
import { EvidenceReviewForm } from "@/components/evidence/review-form";
import { EvidenceUploadForm } from "@/components/evidence/upload-form";
import { EVIDENCE_STATUS_VARIANT } from "@/components/tasks/labels";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";
import { bdi } from "@/lib/rich";

async function load(id: string) {
  const page = await requirePage("evidence:read");
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  try {
    return { ...page, e: await getEvidence(page.ctx, id) };
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { e } = await load((await params).id);
  return { title: `${e.ref} · ${e.title}` };
}

export default async function EvidenceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { e } = await load((await params).id);
  const t = await getTranslations("evidence");
  const format = await getFormatter();
  const text = await textPicker();
  const day = (d: string | null) => (d ? format.dateTime(new Date(`${d}T00:00:00Z`), { dateStyle: "medium", timeZone: "UTC" }) : "—");
  const when = (d: Date | string) => format.dateTime(new Date(d), { dateStyle: "medium", timeStyle: "short" });
  const latest = e.versions.reduce((a, b) => (b.version > a.version ? b : a), e.versions[0] ?? { id: e.id, version: e.version });
  const size = (n: number | null) =>
    n === null ? "—" : n < 1024 ? `${format.number(n)} B` : n < 1024 * 1024 ? `${format.number(n / 1024, { maximumFractionDigits: 0 })} KB` : `${format.number(n / 1024 / 1024, { maximumFractionDigits: 1 })} MB`;
  const coach = e.coach;

  return (
    <>
      <nav aria-label={t("detail.back")} className="mb-2 text-sm">
        <Link href="/evidence" className="text-accent hover:underline">
          ← {t("detail.back")}
        </Link>
      </nav>
      <PageHeader
        title={
          <span>
            <span className="me-2"><bdi className="text-muted-foreground tabular-nums">{e.ref}</bdi></span>
            <bdi>{e.title}</bdi>
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge variant={EVIDENCE_STATUS_VARIANT[e.status]}>{t(`status.${e.status}`)}</Badge>
            <span>{t("version", { version: e.version })}</span>
            <span>{t(`kind.${e.kind}`)}</span>
          </span>
        }
        actions={
          <>
            {e.can.submit ? (
              <ActionButton action={submitEvidenceAction.bind(null, e.id)} variant="accent">
                {t("detail.submit")}
              </ActionButton>
            ) : null}
            {e.can.coach ? (
              <ActionButton action={runCoachAction.bind(null, e.id)} variant="outline">
                {t("detail.runCoach")}
              </ActionButton>
            ) : null}
          </>
        }
      />
      {e.superseded ? (
        <Alert tone="info" className="mb-4">
          {t("superseded")}{" "}
          <Link href={`/evidence/${latest.id}`} className="font-medium underline">
            {t("openLatest")}
          </Link>
        </Alert>
      ) : null}
      {e.can.submit ? <p className="mb-4 text-sm text-muted-foreground">{t("detail.submitHint")}</p> : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>{t("coach.title")}</CardTitle>
              <CardDescription>{t("coach.subtitle")}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 text-sm">
              {!coach ? (
                <p className="text-muted-foreground">{t("coach.notRun")}</p>
              ) : (
                <>
                  <div>
                    <h3 className="font-medium">{t("coach.checks")}</h3>
                    <ul className="mt-2 flex flex-col gap-1.5">
                      {coach.checks.map((c) => (
                        <li key={c.key} className="flex items-start gap-2">
                          <Badge variant={CHECK_SEVERITY_VARIANT[c.severity]} className="shrink-0">
                            {t(`coach.severity.${c.severity}`)}
                          </Badge>
                          <span>{text(c.text)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <h3 className="flex flex-wrap items-center gap-2 font-medium">
                      {t("coach.ai")}
                      {coach.ai ? <Badge variant={COACH_VERDICT_VARIANT[coach.ai.verdict]}>{t(`coach.verdict.${coach.ai.verdict}`)}</Badge> : null}
                    </h3>
                    {coach.ai ? (
                      <div className="mt-2 flex flex-col gap-3" dir="auto">
                        <ul className="flex flex-col gap-1.5">
                          {coach.ai.findings.map((f, i) => (
                            <li key={i} className="flex items-start gap-2">
                              <Badge variant={CHECK_SEVERITY_VARIANT[f.severity]} className="shrink-0">
                                {t(`coach.severity.${f.severity}`)}
                              </Badge>
                              <span>{text(f.text)}</span>
                            </li>
                          ))}
                        </ul>
                        {coach.ai.criteria.length ? (
                          <div>
                            <h4 className="font-medium">{t("coach.criteria")}</h4>
                            <ul className="mt-1 flex flex-col gap-1.5">
                              {coach.ai.criteria.map((c) => (
                                <li key={c.code} className="flex items-start gap-2">
                                  <Badge variant={CRITERION_VARIANT[c.status]} className="shrink-0">
                                    {t(`coach.criterion.${c.status}`)}
                                  </Badge>
                                  <span>
                                    <span className="me-1"><bdi className="font-medium">{c.code}</bdi></span>
                                    {text(c.note)}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                        {coach.ai.suggestions.length ? (
                          <div>
                            <h4 className="font-medium">{t("coach.suggestions")}</h4>
                            <ul className="mt-1 list-disc ps-5">
                              {coach.ai.suggestions.map((s, i) => (
                                <li key={i}>{text(s)}</li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                      </div>
                    ) : coach.aiSkipped ? (
                      <p className="mt-1 text-muted-foreground">
                        {t(`coach.skipped.${coach.aiSkipped}`, { message: coach.aiMessage ? text(coach.aiMessage) : "" })}
                      </p>
                    ) : null}
                  </div>
                  <p className="text-xs text-muted-foreground">{t("coach.ranAt", { date: when(coach.ranAt) })}</p>
                </>
              )}
            </CardContent>
          </Card>

          {e.can.review ? (
            <Card>
              <CardHeader>
                <CardTitle>{t("review.title")}</CardTitle>
              </CardHeader>
              <CardContent>
                <EvidenceReviewForm evidenceId={e.id} needsSodOverride={e.needsSodOverride} />
              </CardContent>
            </Card>
          ) : e.reviewBlock && e.status === "submitted" ? (
            <Alert tone="info">{t(`review.blocked.${e.reviewBlock}`)}</Alert>
          ) : null}

          {e.can.edit ? (
            <Card>
              <CardHeader>
                <CardTitle>{t("draft.title")}</CardTitle>
              </CardHeader>
              <CardContent>
                <EvidenceDraftForm
                  evidenceId={e.id}
                  initial={{ title: e.title, description: e.description, periodStart: e.periodStart, periodEnd: e.periodEnd, validUntil: e.validUntil }}
                />
              </CardContent>
            </Card>
          ) : null}

          {e.can.newVersion ? (
            <Card>
              <CardHeader>
                <CardTitle>{t("detail.newVersion")}</CardTitle>
                <CardDescription>{t("detail.newVersionHint", { ref: e.ref })}</CardDescription>
              </CardHeader>
              <CardContent>
                <EvidenceUploadForm previousId={e.id} defaultTitle={e.title} />
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>{t("detail.reviews")}</CardTitle>
            </CardHeader>
            <CardContent>
              {e.reviews.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("detail.noReviews")}</p>
              ) : (
                <ol className="flex flex-col gap-3 text-sm">
                  {e.reviews.map((r) => (
                    <li key={r.id} className="border-s-2 border-border ps-3">
                      <p className="font-medium">
                        {t("detail.reviewedBy", { verdict: t(`detail.verdict.${r.verdict}`), name: r.reviewer ?? "—", date: when(r.createdAt) })}
                      </p>
                      {r.reason ? (
                        <p className="mt-1 whitespace-pre-line" dir="auto">
                          {r.reason}
                        </p>
                      ) : null}
                      {r.sodOverrideReason ? (
                        <p className="mt-1 text-xs text-warning" dir="auto">
                          {t.rich("detail.sodOverride", { reason: r.sodOverrideReason, bdi })}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>{t("columns.title")}</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                {e.fileName ? (
                  <>
                    <dt className="text-muted-foreground">{t("detail.file")}</dt>
                    <dd className="break-all">
                      <bdi>{e.fileName}</bdi>
                    </dd>
                    <dt className="text-muted-foreground">{t("detail.size")}</dt>
                    <dd>{size(e.sizeBytes)}</dd>
                  </>
                ) : null}
                {e.sha256 ? (
                  <>
                    <dt className="text-muted-foreground">{t("detail.sha256")}</dt>
                    <dd className="break-all font-mono text-xs" dir="ltr">
                      {e.sha256}
                    </dd>
                  </>
                ) : null}
                {e.externalUrl ? (
                  <>
                    <dt className="text-muted-foreground">{t("detail.link")}</dt>
                    <dd className="break-all" dir="ltr">
                      <a href={e.externalUrl} rel="noopener noreferrer nofollow" target="_blank" className="text-accent hover:underline">
                        {e.externalUrl}
                      </a>
                    </dd>
                  </>
                ) : null}
                {e.externalRef ? (
                  <>
                    <dt className="text-muted-foreground">{t("detail.reference")}</dt>
                    <dd>
                      <bdi>{e.externalRef}</bdi>
                    </dd>
                  </>
                ) : null}
                <dt className="text-muted-foreground">{t("detail.period")}</dt>
                <dd>{e.periodStart || e.periodEnd ? t("detail.periodValue", { start: day(e.periodStart), end: day(e.periodEnd) }) : "—"}</dd>
                <dt className="text-muted-foreground">{t("detail.validUntil")}</dt>
                <dd>{e.validUntil ? day(e.validUntil) : t("detail.noExpiry")}</dd>
              </dl>
              {e.can.download && e.fileName ? (
                <Button asChild variant="outline" size="sm" className="mt-4">
                  <a href={`/api/v1/evidence/${e.id}/file`} download>
                    <Download aria-hidden className="size-4" />
                    {t("detail.download")}
                  </a>
                </Button>
              ) : null}
              <p className="mt-3 text-xs text-muted-foreground">
                {e.createdBy ? t("detail.createdBy", { name: e.createdBy, date: when(e.createdAt) }) : null}
                {e.submittedAt ? (
                  <>
                    <br />
                    {t("detail.submittedBy", { name: e.submittedBy ?? "—", date: when(e.submittedAt) })}
                  </>
                ) : null}
              </p>
              {e.description ? (
                <div className="mt-3 text-sm">
                  <h3 className="font-medium">{t("detail.description")}</h3>
                  <p className="mt-1 whitespace-pre-line" dir="auto">
                    {e.description}
                  </p>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("detail.linkedTasks")}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-sm">
              {e.links.length === 0 ? <p className="text-muted-foreground">—</p> : null}
              {e.links.map((l) => (
                <div key={`${l.taskId}-${l.requiredKey}`}>
                  <Link href={`/tasks/${l.taskId}`} className="text-accent hover:underline">
                    <span className="me-1"><bdi className="tabular-nums">{taskRef(l.taskNumber)}</bdi></span>
                    {text(l.taskTitle)}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {l.requirement ? t("detail.requirement", { item: text(l.requirement) }) : t("detail.supporting")}
                  </p>
                </div>
              ))}
              {e.controls.length ? (
                <div>
                  <h3 className="font-medium">{t("detail.controls")}</h3>
                  <ul className="mt-1 flex flex-wrap gap-2">
                    {e.controls.map((c) => (
                      <li key={c.id}>
                        <Link href={`/maturity/controls/${c.id}`} className="text-accent hover:underline">
                          <bdi>{c.code}</bdi>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {e.criteria.length ? (
                <div>
                  <h3 className="font-medium">{t("detail.criteria")}</h3>
                  <ul className="mt-1 flex flex-col gap-1">
                    {e.criteria.map((c) => (
                      <li key={c.id}>
                        <Badge variant="muted" className="me-1">
                          {t("detail.level", { level: c.level })}
                        </Badge>
                        {text(c.text)}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </CardContent>
          </Card>

          {e.versions.length > 1 ? (
            <Card>
              <CardHeader>
                <CardTitle>{t("detail.versions")}</CardTitle>
              </CardHeader>
              <CardContent>
                <ol className="flex flex-col gap-1 text-sm">
                  {e.versions.map((v) => (
                    <li key={v.id} className="flex flex-wrap items-center gap-2">
                      {v.id === e.id ? (
                        <span className="font-medium" aria-current="page">
                          {t("version", { version: v.version })}
                        </span>
                      ) : (
                        <Link href={`/evidence/${v.id}`} className="text-accent hover:underline">
                          {t("version", { version: v.version })}
                        </Link>
                      )}
                      <Badge variant={EVIDENCE_STATUS_VARIANT[v.status]}>{t(`status.${v.status}`)}</Badge>
                      <span className="text-xs text-muted-foreground">{when(v.createdAt)}</span>
                    </li>
                  ))}
                </ol>
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}
