import { hasPermission, NotFoundError } from "@murshid/core";
import { getTemplate, KIND_LABELS } from "@murshid/core/templates";
import { Alert, Badge, PageHeader } from "@murshid/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getFormatter, getTranslations } from "next-intl/server";
import { createDocumentAction } from "@/app/(app)/studio/actions";
import { ActionForm } from "@/components/itsm/action-form";
import { isId } from "@/components/itsm/labels";
import { BackLink, Facts, Section } from "@/components/itsm/parts";
import { BodyView } from "@/components/studio/body-view";
import { requirePage } from "@/lib/context";
import { currentLocale, textPicker } from "@/lib/i18n";

const load = cache(async (id: string) => {
  const page = await requirePage("template:read", { tenantWide: true });
  if (!isId(id)) notFound();
  try {
    return { ...page, template: await getTemplate(page.ctx, id) };
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { template } = await load((await params).id);
  const text = await textPicker();
  return { title: text(template.title) };
}

export default async function TemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx, template: tp } = await load((await params).id);
  const t = await getTranslations("studio");
  const format = await getFormatter();
  const text = await textPicker();
  const locale = await currentLocale();
  const labels = Object.fromEntries(tp.placeholders.map((p) => [p.name, text(p.label)]));

  return (
    <>
      <BackLink href="/studio" label={t("title")} />
      <PageHeader title={text(tp.title)} description={text(tp.description)} actions={<Badge variant="muted">{text(KIND_LABELS[tp.kind])}</Badge>} />
      <Alert className="mb-4">{t("template.note")}</Alert>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <Section title={t("template.body")}>
            <BodyView body={tp.body} locale={locale} labels={labels} />
          </Section>
        </div>
        <div className="flex flex-col gap-6">
          {hasPermission(ctx, "template:manage") ? (
            <Section title={t("template.create")}>
              <p className="mb-3 text-xs text-muted-foreground">{t("template.createHint")}</p>
              <ActionForm
                action={createDocumentAction.bind(null, tp.id)}
                submitLabel={t("template.createSubmit")}
                fields={[
                  { name: "titleAr", label: t("template.titleAr"), type: "text", maxLength: 300, placeholder: tp.title.ar, dir: "auto" },
                  { name: "titleEn", label: t("template.titleEn"), type: "text", maxLength: 300, placeholder: tp.title.en, dir: "auto" },
                ]}
              />
            </Section>
          ) : null}
          <Section title={t("template.details")}>
            <Facts
              className="sm:grid-cols-1"
              items={[
                [t("template.version"), tp.currentVersion],
                [t("template.controls"), tp.controlRefs.length ? <bdi dir="ltr">{tp.controlRefs.join(", ")}</bdi> : "—"],
                [t("template.documents"), tp.documentCount],
              ]}
            />
          </Section>
          <Section title={t("template.placeholders")}>
            <ul className="flex flex-col gap-1 text-sm">
              {tp.placeholders.map((p) => (
                <li key={p.name}>
                  {text(p.label)} <code className="text-xs text-muted-foreground" dir="ltr">{`{{${p.name}}}`}</code>
                </li>
              ))}
            </ul>
          </Section>
          <Section title={t("versions.title")}>
            <ol className="flex flex-col gap-3 text-sm">
              {tp.versions.map((v) => (
                <li key={v.version} className="flex flex-col gap-0.5">
                  <span className="font-medium">
                    {t("versions.version", { version: v.version })} · {format.dateTime(v.createdAt, { dateStyle: "medium" })}
                  </span>
                  {v.changeNote ? <span className="text-xs text-muted-foreground">{v.changeNote}</span> : null}
                  {v.changes.length ? (
                    <span className="text-xs">
                      {v.changes.map((c) => `${t(`versions.change.${c.change}`)}: ${text(c.heading)}`).join("، ")}
                    </span>
                  ) : null}
                </li>
              ))}
            </ol>
          </Section>
        </div>
      </div>
    </>
  );
}
