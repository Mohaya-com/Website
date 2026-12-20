import { hasPermission } from "@murshid/core";
import { CATALOG_CATEGORIES, itsmOptions, listCatalog } from "@murshid/core/itsm";
import { Badge, EmptyState, PageHeader } from "@murshid/ui";
import { ShoppingBag } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { saveCatalogItemAction } from "@/app/(app)/itsm/actions";
import { ActionForm } from "@/components/itsm/action-form";
import { catalogItemFieldSpecs } from "@/components/itsm/catalog-fields";
import { formOptions } from "@/components/itsm/options";
import { Panel } from "@/components/itsm/parts";
import { requirePage } from "@/lib/context";
import { currentLocale, textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("itsm.catalog"))("title") };
}

export default async function CatalogPage() {
  const { ctx } = await requirePage("itsm.request:submit", { tenantWide: true });
  const t = await getTranslations("itsm.catalog");
  const tc = await getTranslations("itsm.common");
  const text = await textPicker();
  const admin = hasPermission(ctx, "itsm.catalog:manage");
  const [items, options] = await Promise.all([listCatalog(ctx, { includeInactive: admin }), admin ? itsmOptions(ctx) : null]);
  const o = options ? formOptions(options, await currentLocale()) : null;
  const byCategory = CATALOG_CATEGORIES.map((c) => ({ category: c, items: items.filter((i) => i.category === c) })).filter((g) => g.items.length);
  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      {o ? (
        <div className="mb-6">
          <Panel title={t("admin.new")}>
            <ActionForm
              action={saveCatalogItemAction.bind(null, null)}
              fields={catalogItemFieldSpecs({ t, tc, categories: CATALOG_CATEGORIES, groups: o.groups })}
              submitLabel={t("admin.create")}
              variant="accent"
              columns={2}
            />
          </Panel>
        </div>
      ) : null}
      {items.length === 0 ? (
        <EmptyState icon={<ShoppingBag />} title={t("empty")} />
      ) : (
        <div className="flex flex-col gap-8">
          {byCategory.map((g) => (
            <section key={g.category} aria-labelledby={`cat-${g.category}`}>
              <h2 id={`cat-${g.category}`} className="mb-3 text-lg font-semibold">
                {t(`category.${g.category}`)}
              </h2>
              <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {g.items.map((i) => (
                  <li key={i.id} className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Link href={`/itsm/catalog/${i.id}`} className="font-medium text-accent hover:underline">
                        {text(i.name)}
                      </Link>
                      {!i.isActive ? <Badge variant="muted">{t("inactive")}</Badge> : null}
                    </div>
                    <p className="text-sm text-muted-foreground">{text(i.description)}</p>
                    <div className="mt-auto flex flex-wrap gap-2 text-xs text-muted-foreground">
                      {i.expectedDays ? <span>{t("expectedDays", { days: i.expectedDays })}</span> : null}
                      {i.approvalSteps.length ? <Badge variant="outline">{t("needsApproval")}</Badge> : null}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
