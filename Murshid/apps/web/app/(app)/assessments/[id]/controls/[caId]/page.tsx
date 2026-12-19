import { NotFoundError } from "@murshid/core";
import { aiStatus } from "@murshid/core/ai";
import { getControlAssessment } from "@murshid/core/assessment";
import { Alert, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, PageHeader } from "@murshid/ui";
import { MessageSquareText } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import {
  dismissSuggestionAction,
  generateQuestionsAction,
  suggestLevelAction,
  uploadSupportingAction,
} from "@/app/(app)/assessments/actions";
import { ActionButton } from "@/components/action-button";
import { BestPracticePanel } from "@/components/advisor/best-practice";
import { AiStatusNote } from "@/components/ai/ai-status-note";
import { ConfirmForm } from "@/components/assessments/confirm-form";
import { CONTROL_STATUS_VARIANT, UPLOAD_ACCEPT } from "@/components/assessments/labels";
import { QuestionsForm } from "@/components/assessments/questions-form";
import { UploadForm } from "@/components/assessments/upload-form";
import { LevelBadge } from "@/components/level-badge";
import { TextStatusBadge } from "@/components/text-status";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

async function load(caId: string) {
  const page = await requirePage("assessment:read");
  if (!/^[0-9a-f-]{36}$/i.test(caId)) notFound();
  try {
    return { ...page, detail: await getControlAssessment(page.ctx, caId) };
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ caId: string }> }): Promise<Metadata> {
  const { detail } = await load((await params).caId);
  return { title: `${detail.control.code} · ${(await textPicker())(detail.control.title)}` };
}

export default async function ControlWizardPage({ params }: { params: Promise<{ id: string; caId: string }> }) {
  const { id, caId } = await params;
  const { ctx, detail } = await load(caId);
  const t = await getTranslations("assessments");
  const tc = await getTranslations("common");
  const tm = await getTranslations("maturity");
  const ta = await getTranslations("advisor");
  const format = await getFormatter();
  const text = await textPicker();
  const ai = aiStatus(ctx).available;
  const levelName = (n: number) => text(detail.levels.find((l) => l.level === n)?.name) || tm("levelShort", { level: n });
  const answered = detail.questions.filter((q) => q.answer && q.answer !== "unknown").length;
  const controlKey = `${detail.frameworkCode}:${detail.control.code}`;

  return (
    <>
      <nav aria-label={tc("back")} className="mb-2 text-sm">
        <Link href={`/assessments/${id}`} className="text-accent hover:underline">
          ← {t("backToAssessment")}
        </Link>
      </nav>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            <code>{detail.control.code}</code>
            <span>{text(detail.control.title) || tc("untitled")}</span>
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-2">
            <code className="text-xs">{detail.frameworkCode}</code>
            <span>
              {detail.control.domainCode} {text(detail.control.domainTitle)}
            </span>
            <Badge variant={CONTROL_STATUS_VARIANT[detail.status]}>{t(`controlStatus.${detail.status}`)}</Badge>
            {detail.ownerName ? <span>{t("owner", { name: detail.ownerName })}</span> : null}
          </span>
        }
        actions={
          <Button asChild variant="outline">
            <Link href={`/advisor?control=${detail.control.id}`}>
              <MessageSquareText aria-hidden />
              {ta("askAboutControl")}
            </Link>
          </Button>
        }
      />
      <div className="mb-4">
        <AiStatusNote ctx={ctx} />
      </div>
      {detail.status === "confirmed" && detail.currentLevel != null ? (
        <Alert tone="success" className="mb-4">
          {t("confirmedBanner", {
            level: levelName(detail.currentLevel),
            name: detail.confirmedBy ?? "—",
            date: detail.confirmedAt ? format.dateTime(detail.confirmedAt, { dateStyle: "medium" }) : "",
          })}
        </Alert>
      ) : null}
      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>{t("step1")}</CardTitle>
              <CardDescription>{t("step1Hint")}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {detail.questions.length === 0 ? (
                detail.canManage ? (
                  <ActionButton action={generateQuestionsAction.bind(null, caId)} variant="accent" pendingLabel={ta("thinking")} disabled={!ai}>
                    {t("generateQuestions")}
                  </ActionButton>
                ) : (
                  <p className="text-sm text-muted-foreground">{t("noQuestions")}</p>
                )
              ) : (
                <>
                  <QuestionsForm controlAssessmentId={caId} questions={detail.questions} editable={detail.canManage} />
                  {detail.canManage ? (
                    <ActionButton action={generateQuestionsAction.bind(null, caId)} variant="ghost" size="sm" pendingLabel={ta("thinking")} disabled={!ai}>
                      {t("regenerateQuestions")}
                    </ActionButton>
                  ) : null}
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("step2")}</CardTitle>
              <CardDescription>{t("step2Hint")}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {detail.uploads.length ? (
                <ul className="flex flex-col gap-1 text-sm">
                  {detail.uploads.map((u) => (
                    <li key={u.id} className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{u.title}</span>
                      <Badge variant={u.status === "ready" ? "success" : u.status === "failed" ? "destructive" : "muted"}>
                        {t(`docStatus.${u.status}`)}
                      </Badge>
                      <span className="text-xs text-muted-foreground">{t("passages", { count: u.chunkCount })}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">{t("noUploads")}</p>
              )}
              {detail.canManage ? (
                <UploadForm action={uploadSupportingAction.bind(null, controlKey)} accept={UPLOAD_ACCEPT} idPrefix="support" />
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("step3")}</CardTitle>
              <CardDescription>{t("step3Hint")}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 text-sm">
              {detail.ai.level == null ? (
                detail.canManage ? (
                  <ActionButton action={suggestLevelAction.bind(null, caId)} variant="accent" pendingLabel={ta("thinking")} disabled={!ai || answered === 0}>
                    {t("suggestLevel")}
                  </ActionButton>
                ) : (
                  <p className="text-muted-foreground">{t("noSuggestion")}</p>
                )
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <LevelBadge level={detail.ai.level} label={levelName(detail.ai.level)} />
                    {detail.ai.confidence ? <Badge variant="outline">{t("confidence", { value: t(`conf.${detail.ai.confidence}`) })}</Badge> : null}
                    <Badge variant="muted">{t("aiDraft")}</Badge>
                  </div>
                  {detail.ai.rationale ? <p>{text(detail.ai.rationale)}</p> : null}
                  {detail.criteria.some((c) => c.aiResult) ? (
                    <ul className="flex flex-col gap-1">
                      {detail.criteria
                        .filter((c) => c.aiResult)
                        .map((c) => (
                          <li key={c.id} className="flex flex-wrap items-center gap-2">
                            <Badge variant={c.aiResult === "met" ? "success" : c.aiResult === "partial" ? "warning" : "destructive"}>
                              {t(`result.${c.aiResult!}`)}
                            </Badge>
                            <code className="text-xs">{c.code}</code>
                            <span>{text(c.text)}</span>
                            <TextStatusBadge status={c.textStatus as "official" | "working" | "pending"} />
                          </li>
                        ))}
                    </ul>
                  ) : null}
                  {detail.ai.gaps.length ? (
                    <div>
                      <h3 className="mb-1 font-semibold">{t("gaps")}</h3>
                      <ul className="list-disc ps-5">
                        {detail.ai.gaps.map((g, i) => (
                          <li key={i}>{text(g)}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {detail.ai.sources.length ? (
                    <p className="text-xs text-muted-foreground">
                      {t("basedOn")}: {detail.ai.sources.map((s) => `${s.title}${s.sectionPath ? ` › ${s.sectionPath}` : ""}`).join(" · ")}
                    </p>
                  ) : null}
                  {detail.canManage && detail.status !== "confirmed" ? (
                    <div className="flex flex-wrap gap-2">
                      <ActionButton action={suggestLevelAction.bind(null, caId)} variant="outline" size="sm" pendingLabel={ta("thinking")} disabled={!ai}>
                        {t("resuggest")}
                      </ActionButton>
                      <ActionButton action={dismissSuggestionAction.bind(null, caId)} variant="ghost" size="sm">
                        {t("dismiss")}
                      </ActionButton>
                    </div>
                  ) : null}
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("step4")}</CardTitle>
              <CardDescription>{t("step4Hint")}</CardDescription>
            </CardHeader>
            <CardContent>
              {detail.canConfirm ? <ConfirmForm detail={detail} /> : <p className="text-sm text-muted-foreground">{t("cannotConfirm")}</p>}
            </CardContent>
          </Card>
        </div>
        <aside className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>{ta("bestPractice")}</CardTitle>
              <CardDescription>{ta("bestPracticeHint")}</CardDescription>
            </CardHeader>
            <CardContent>
              <BestPracticePanel controlId={detail.control.id} available={ai} />
            </CardContent>
          </Card>
        </aside>
      </div>
    </>
  );
}
