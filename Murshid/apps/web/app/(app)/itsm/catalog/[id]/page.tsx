import { hasPermission, NotFoundError } from "@murshid/core";
import { CATALOG_CATEGORIES, getCatalogItem, itsmOptions } from "@murshid/core/itsm";
import { Badge, PageHeader } from "@murshid/ui";
import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { saveCatalogItemAction, submitRequestAction } from "@/app/(app)/itsm/actions";
import { ActionForm } from "@/components/itsm/action-form";
import { catalogItemFieldSpecs, requestFieldSpecs } from "@/components/itsm/catalog-fields";
import { isId } from "@/components/itsm/labels";
import { formOptions } from "@/components/itsm/options";
import { BackLink, Facts, Panel, Section } from "@/components/itsm/parts";
import { requirePage } from "@/lib/context";
import { currentLocale, textPicker } from "@/lib/i18n";

/** Cached per request: the metadata and the page share one read. */
const load = cache(async (id: string) => {
  const page = await requirePage("itsm.request:submit", { tenantWide: true });
  if (!isId(id)) notFound();
  try {
    return { ...page, item: await getCatalogItem(page.ctx, id) };
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { item } = await load((await params).id);
  return { title: (await textPicker())(item.name) };
}

export default async function CatalogItemPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx, item } = await load((await params).id);
  const t = await getTranslations("itsm.catalog");
  const tc = await getTranslations("itsm.common");
  const text = await textPicker();
  const locale = await currentLocale();
  const admin = hasPermission(ctx, "itsm.catalog:manage");
  const o = formOptions(await itsmOptions(ctx), locale);
  return (
    <>
      <BackLink href="/itsm/catalog" label={tc("back")} />
      <PageHeader
        title={text(item.name)}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">{t(`category.${item.category}`)}</Badge>
            {!item.isActive ? <Badge variant="muted">{t("inactive")}</Badge> : null}
          </span>
        }
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <Section title={t("request")}>
            <p className="mb-4 text-sm">{text(item.description)}</p>
            {item.isActive ? (
              <ActionForm
                action={submitRequestAction.bind(null, item.id)}
                submitLabel={t("submit")}
                variant="accent"
                fields={[
                  ...requestFieldSpecs(item.form, locale, tc("choose")),
                  { name: "forId", label: t("forSomeoneElse"), type: "select", emptyOption: t("forMe"), options: o.people.filter((p) => p.value !== ctx.membershipId), hint: t("forHint") },
                ]}
              />
            ) : (
              <p className="text-sm text-muted-foreground">{t("inactiveHint")}</p>
            )}
          </Section>
          {admin ? (
            <Section title={t("admin.edit")}>
              <Panel title={t("admin.editHint")}>
                <ActionForm
                  action={saveCatalogItemAction.bind(null, item.id)}
                  fields={catalogItemFieldSpecs({ t, tc, categories: CATALOG_CATEGORIES, groups: o.groups, item })}
                  submitLabel={tc("save")}
                  successMessage={tc("saved")}
                  columns={2}
                />
              </Panel>
            </Section>
          ) : null}
        </div>
        <Section title={tc("details")}>
          <Facts
            className="sm:grid-cols-1"
            items={[
              [t("admin.group"), item.fulfilmentGroupName ? text(item.fulfilmentGroupName) : "—"],
              [t("expectedLabel"), item.expectedDays ? t("expectedDays", { days: item.expectedDays }) : "—"],
              [t("approval"), item.approvalSteps.length ? item.approvalSteps.map((s) => text(s.name)).join("، ") : t("noApproval")],
            ]}
          />
        </Section>
      </div>
    </>
  );
}
