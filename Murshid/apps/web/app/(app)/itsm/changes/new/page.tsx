import { hasPermission } from "@murshid/core";
import { CHANGE_CATEGORIES, itsmOptions, listCis, listReleases, listTemplates } from "@murshid/core/itsm";
import { CHANGE_TYPES } from "@murshid/shared";
import { PageHeader } from "@murshid/ui";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { createChangeAction } from "@/app/(app)/itsm/actions";
import { ActionForm, type FieldSpec } from "@/components/itsm/action-form";
import { changeFieldSpecs } from "@/components/itsm/change-fields";
import { enumOptions, formOptions } from "@/components/itsm/options";
import { BackLink, Section } from "@/components/itsm/parts";
import { requirePage } from "@/lib/context";
import { currentLocale, textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("itsm.change"))("form.title") };
}

export default async function NewChangePage() {
  const { ctx } = await requirePage("itsm.change:manage", { tenantWide: true });
  const t = await getTranslations("itsm.change");
  const tc = await getTranslations("itsm.common");
  const tci = await getTranslations("itsm.cmdb");
  const text = await textPicker();
  const [options, templates, releases, cis] = await Promise.all([
    itsmOptions(ctx),
    listTemplates(ctx),
    listReleases(ctx),
    hasPermission(ctx, "itsm.cmdb:read") ? listCis(ctx, { pageSize: 200 }) : { items: [], total: 0 },
  ]);
  const o = formOptions(options, await currentLocale());
  const fields: FieldSpec[] = [
    { name: "type", label: t("type.label"), type: "select", options: enumOptions(CHANGE_TYPES, (k) => t(`type.${k}`)), defaultValue: "normal", hint: t("form.typeHint") },
    {
      name: "templateId",
      label: t("form.template"),
      type: "select",
      emptyOption: tc("choose"),
      options: templates.filter((x) => x.isActive).map((x) => ({ value: x.id, label: `${x.code} · ${text(x.name)}` })),
      showWhen: { field: "type", values: ["standard"] },
      hint: t("form.templateHint"),
    },
    ...changeFieldSpecs({ t, tc, tci, categories: CHANGE_CATEGORIES, ...o, releases, cis: cis.items, timeZone: ctx.settings.timeZone }),
  ];
  return (
    <>
      <BackLink href="/itsm/changes" label={tc("back")} />
      <PageHeader title={t("form.title")} description={t("form.subtitle")} />
      <Section title={tc("details")}>
        <ActionForm action={createChangeAction} fields={fields} submitLabel={t("form.submit")} variant="accent" columns={2} />
      </Section>
    </>
  );
}
