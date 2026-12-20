import { config, hasPermission, NotFoundError } from "@murshid/core";
import { DOCUMENT_STATUS_LABELS, getDocument, KIND_LABELS } from "@murshid/core/templates";
import { Alert, Badge, PageHeader } from "@murshid/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getFormatter, getTranslations } from "next-intl/server";
import {
  publishDocumentAction,
  reviseDocumentAction,
  saveDocumentAction,
  submitDocumentAction,
  tailorDocumentAction,
} from "@/app/(app)/studio/actions";
import { ActionButton } from "@/components/action-button";
import { ApprovalSteps } from "@/components/approvals/steps";
import { ActionForm, type FieldSpec } from "@/components/itsm/action-form";
import { isId } from "@/components/itsm/labels";
import { BackLink, Facts, Panel, qs, Section } from "@/components/itsm/parts";
import { DOCUMENT_STATUS_VARIANT } from "@/components/reports/labels";
import { ExportLinks } from "@/components/reports/export-links";
import { BodyView } from "@/components/studio/body-view";
import { requirePage } from "@/lib/context";
import { currentLocale, textPicker } from "@/lib/i18n";

/** Change notes the service writes, shown in the reader's language. */
const KNOWN_NOTES: Record<string, string> = {
  "Created from the template": "created",
  "AI tailoring": "tailored",
  Edited: "edited",
  "Revision started": "revision",
};

const load = cache(async (id: string, version?: number) => {
  const page = await requirePage("template:read", { tenantWide: true });
  if (!isId(id)) notFound();
  try {
    return { ...page, doc: await getDocument(page.ctx, id, version) };
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
});

function versionParam(v: string | undefined): number | undefined {
  return v && /^\d{1,4}$/.test(v) ? Number(v) : undefined;
}

export async function generateMetadata({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ version?: string }> }): Promise<Metadata> {
  const { doc } = await load((await params).id, versionParam((await searchParams).version));
  const text = await textPicker();
  return { title: `${doc.ref} · ${text(doc.title)}` };
}

export default async function DocumentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ version?: string }> }) {
  const { id } = await params;
  const requested = versionParam((await searchParams).version);
  const { ctx, doc } = await load(id, requested);
  const t = await getTranslations("studio");
  const format = await getFormatter();
  const text = await textPicker();
  const locale = await currentLocale();
  const manage = hasPermission(ctx, "template:manage");
  const pdf = !!config().PDF_CHROMIUM_PATH;
  const shown = requested ?? doc.currentVersion;
  const isCurrent = shown === doc.currentVersion;
  const draft = doc.status === "draft";
  const labels = Object.fromEntries(doc.placeholders.map((p) => [p.name, text(p.label)]));
  const date = (d: Date) => format.dateTime(d, { dateStyle: "medium" });
  const note = (n: string | null) => (n ? (KNOWN_NOTES[n] ? t(`versions.note.${KNOWN_NOTES[n]}`) : n) : null);

  const fields: FieldSpec[] = [
    ...doc.placeholders.flatMap((p): FieldSpec[] => [
      {
        name: `ph:${p.name}:ar`,
        label: t("editor.valueAr", { label: text(p.label) }),
        type: "text",
        maxLength: 2000,
        defaultValue: doc.inputs.placeholders[p.name]?.ar ?? "",
        dir: "auto",
      },
      {
        name: `ph:${p.name}:en`,
        label: t("editor.valueEn", { label: text(p.label) }),
        type: "text",
        maxLength: 2000,
        defaultValue: doc.inputs.placeholders[p.name]?.en ?? "",
        dir: "auto",
      },
    ]),
    ...doc.body.sections.flatMap((s): FieldSpec[] => {
      const existing = doc.inputs.notes.filter((n) => n.sectionKey === s.key);
      return [
        {
          name: `note:${s.key}:ar`,
          label: t("editor.noteAr", { section: text(s.heading) }),
          type: "textarea",
          rows: 2,
          maxLength: 4000,
          defaultValue: existing.map((n) => n.text.ar).join("\n"),
          dir: "auto",
        },
        {
          name: `note:${s.key}:en`,
          label: t("editor.noteEn", { section: text(s.heading) }),
          type: "textarea",
          rows: 2,
          maxLength: 4000,
          defaultValue: existing.map((n) => n.text.en).join("\n"),
          dir: "auto",
        },
      ];
    }),
    { name: "changeNote", label: t("editor.changeNote"), type: "text", maxLength: 500, wide: true, dir: "auto" },
  ];

  return (
    <>
      <BackLink href="/studio" label={t("title")} />
      <PageHeader
        title={
          <>
            <bdi className="font-mono">{doc.ref}</bdi> · {text(doc.title)}
          </>
        }
        description={text(doc.templateTitle)}
        actions={<Badge variant={DOCUMENT_STATUS_VARIANT[doc.status]}>{text(DOCUMENT_STATUS_LABELS[doc.status])}</Badge>}
      />
      <Alert className="mb-4">{t("document.note")}</Alert>
      {draft && doc.missing.length ? (
        <Alert tone="warning" className="mb-4" role="status">
          {t("document.missing", { count: doc.missing.length, names: doc.missing.map((m) => labels[m] ?? m).join("، ") })}
        </Alert>
      ) : null}
      {!isCurrent ? (
        <Alert tone="info" className="mb-4" role="status">
          {t("document.viewingOld", { version: shown })}{" "}
          <Link href={`/studio/documents/${doc.id}`} className="text-accent underline">
            {t("document.viewCurrent")}
          </Link>
        </Alert>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-2">
          {manage && draft && isCurrent ? (
            <Section title={t("editor.title")}>
              <p className="mb-3 text-xs text-muted-foreground">{t("editor.hint")}</p>
              <div className="mb-4 flex flex-wrap gap-3">
                <ActionButton action={tailorDocumentAction.bind(null, doc.id)} variant="outline" pendingLabel={t("editor.tailoring")}>
                  {t("editor.tailor")}
                </ActionButton>
              </div>
              <Panel title={t("editor.fields")} open>
                <ActionForm action={saveDocumentAction.bind(null, doc.id)} fields={fields} columns={2} submitLabel={t("editor.save")} successMessage={t("editor.saved")} />
              </Panel>
            </Section>
          ) : null}
          <Section title={t("document.content", { version: shown })}>
            <BodyView body={doc.content} locale={locale} labels={labels} />
          </Section>
        </div>
        <div className="flex flex-col gap-6">
          {manage ? (
            <Section title={t("document.actions")}>
              <div className="flex flex-col gap-3">
                {draft ? (
                  <>
                    <ActionButton action={submitDocumentAction.bind(null, doc.id)} disabled={doc.missing.length > 0} confirmText={t("document.submitConfirm")}>
                      {t("document.submit")}
                    </ActionButton>
                    {doc.missing.length ? <p className="text-xs text-muted-foreground">{t("document.submitBlocked")}</p> : null}
                  </>
                ) : null}
                {doc.status === "approved" ? (
                  <ActionButton action={publishDocumentAction.bind(null, doc.id)} confirmText={t("document.publishConfirm")}>
                    {t("document.publish")}
                  </ActionButton>
                ) : null}
                {doc.status === "approved" || doc.status === "published" ? (
                  <ActionButton action={reviseDocumentAction.bind(null, doc.id)} variant="outline">
                    {t("document.revise")}
                  </ActionButton>
                ) : null}
                {doc.status === "in_review" ? <p className="text-sm text-muted-foreground">{t("document.inReview")}</p> : null}
              </div>
            </Section>
          ) : null}
          <Section title={t("document.download")}>
            <p className="mb-2 text-xs text-muted-foreground">
              {doc.approvedVersion ? t("document.downloadApproved", { version: doc.approvedVersion }) : t("document.downloadDraft")}
            </p>
            <ExportLinks label={doc.ref} base={`/api/v1/documents/${doc.id}/file`} pdf={pdf} formats={["docx", "pdf"]} />
          </Section>
          {doc.approval ? (
            <Section title={t("document.approval")}>
              <ApprovalSteps request={doc.approval} />
            </Section>
          ) : null}
          <Section title={t("document.details")}>
            <Facts
              className="sm:grid-cols-1"
              items={[
                [t("document.kind"), text(KIND_LABELS[doc.kind])],
                [
                  t("document.template"),
                  <Link key="tpl" href={`/studio/templates/${doc.templateId}`} className="text-accent hover:underline">
                    {t("document.templateVersion", { title: text(doc.templateTitle), version: doc.templateVersion })}
                  </Link>,
                ],
                [t("document.owner"), doc.ownerName ? <bdi>{doc.ownerName}</bdi> : "—"],
                [t("document.approvedVersion"), doc.approvedVersion ? t("versions.version", { version: doc.approvedVersion }) : "—"],
                [t("document.approvedAt"), doc.approvedAt ? date(doc.approvedAt) : "—"],
                [t("document.publishedAt"), doc.publishedAt ? date(doc.publishedAt) : "—"],
                [t("document.controls"), doc.controlRefs.length ? <bdi dir="ltr">{doc.controlRefs.join(", ")}</bdi> : "—"],
              ]}
            />
          </Section>
          <Section title={t("versions.title")}>
            <ol className="flex flex-col gap-3 text-sm">
              {doc.versions.map((v) => (
                <li key={v.version} className="flex flex-col gap-1 border-b border-border pb-3 last:border-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/studio/documents/${doc.id}${qs({ version: v.version === doc.currentVersion ? undefined : v.version })}`} className="font-medium text-accent hover:underline">
                      {t("versions.version", { version: v.version })}
                    </Link>
                    {v.version === doc.approvedVersion ? <Badge variant="success">{t("versions.approved")}</Badge> : null}
                    {v.version === shown ? <Badge variant="outline">{t("versions.shown")}</Badge> : null}
                    {v.ai ? <Badge variant="accent">{t("versions.ai")}</Badge> : null}
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {date(v.createdAt)}
                    {v.createdByName ? (
                      <>
                        {" · "}
                        <bdi>{v.createdByName}</bdi>
                      </>
                    ) : null}
                  </span>
                  {v.changeNote ? (
                    <span className="text-xs" dir="auto">
                      {note(v.changeNote)}
                    </span>
                  ) : null}
                  {v.changes.length ? (
                    <span className="text-xs text-muted-foreground">
                      {v.changes.map((c) => `${t(`versions.change.${c.change}`)}: ${text(c.heading)}`).join("، ")}
                    </span>
                  ) : null}
                  <span className="flex flex-wrap gap-2 text-xs">
                    {(["ar", "en"] as const).map((lang) => (
                      <a key={lang} href={`/api/v1/documents/${doc.id}/file?format=docx&lang=${lang}&version=${v.version}`} className="text-accent hover:underline" download>
                        {t("versions.download", { lang: t(`versions.lang.${lang}`) })}
                        <span className="sr-only"> {t("versions.version", { version: v.version })}</span>
                      </a>
                    ))}
                  </span>
                </li>
              ))}
            </ol>
          </Section>
        </div>
      </div>
    </>
  );
}
