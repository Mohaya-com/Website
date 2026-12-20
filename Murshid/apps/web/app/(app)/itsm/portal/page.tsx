import { itsmOptions, listIncidents, listRequests } from "@murshid/core/itsm";
import { INCIDENT_CATEGORIES } from "@murshid/shared";
import { Badge, PageHeader } from "@murshid/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { reportIncidentAction } from "@/app/(app)/itsm/actions";
import { ActionForm } from "@/components/itsm/action-form";
import { INCIDENT_STATUS_VARIANT, REQUEST_STATUS_VARIANT } from "@/components/itsm/labels";
import { enumOptions } from "@/components/itsm/options";
import { Section } from "@/components/itsm/parts";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("itsm.portal"))("title") };
}

export default async function PortalPage() {
  const { ctx } = await requirePage("itsm.request:submit", { tenantWide: true });
  const t = await getTranslations("itsm.portal");
  const ti = await getTranslations("itsm.incident");
  const tr = await getTranslations("itsm.request");
  const tl = await getTranslations("itsm.level");
  const format = await getFormatter();
  const text = await textPicker();
  const [options, incidents, requests] = await Promise.all([
    itsmOptions(ctx),
    listIncidents(ctx, { status: "all", pageSize: 10 }),
    listRequests(ctx, { mine: true, pageSize: 10 }),
  ]);
  const when = (iso: string) => format.dateTime(new Date(iso), { dateStyle: "medium" });
  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Section title={t("report.title")}>
          <p className="mb-3 text-sm text-muted-foreground">{t("report.hint")}</p>
          <ActionForm
            action={reportIncidentAction}
            submitLabel={t("report.submit")}
            variant="accent"
            fields={[
              { name: "title", label: t("report.what"), type: "text", required: true, minLength: 3, maxLength: 300 },
              { name: "description", label: t("report.details"), type: "textarea", required: true, maxLength: 8000, hint: t("report.detailsHint") },
              { name: "category", label: ti("form.category"), type: "select", options: enumOptions(INCIDENT_CATEGORIES, (k) => ti(`category.${k}`)), defaultValue: "service" },
              { name: "urgency", label: t("report.urgency"), type: "select", options: enumOptions([1, 2, 3], (k) => tl(k)), defaultValue: "3", hint: t("report.urgencyHint") },
              { name: "serviceId", label: ti("form.service"), type: "select", emptyOption: t("report.unknownService"), options: options.services.map((s) => ({ value: s.id, label: s.name })) },
            ]}
          />
        </Section>
        <div className="flex flex-col gap-6">
          <Section title={t("request.title")}>
            <p className="mb-3 text-sm text-muted-foreground">{t("request.hint")}</p>
            <Link href="/itsm/catalog" className="text-accent hover:underline">
              {t("request.open")}
            </Link>
          </Section>
          <Section title={t("myIncidents")}>
            {incidents.items.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("noIncidents")}</p>
            ) : (
              <ul className="flex flex-col gap-2 text-sm">
                {incidents.items.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center gap-2">
                    <Link href={`/itsm/incidents/${i.id}`} className="text-accent hover:underline">
                      <span className="me-1">
                        <bdi className="tabular-nums">{i.ref}</bdi>
                      </span>
                      <bdi>{i.title}</bdi>
                    </Link>
                    <Badge variant={INCIDENT_STATUS_VARIANT[i.status]}>{ti(`status.${i.status}`)}</Badge>
                    <span className="text-xs text-muted-foreground">{when(i.openedAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title={t("myRequests")}>
            {requests.items.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("noRequests")}</p>
            ) : (
              <ul className="flex flex-col gap-2 text-sm">
                {requests.items.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-2">
                    <Link href={`/itsm/requests/${r.id}`} className="text-accent hover:underline">
                      <span className="me-1">
                        <bdi className="tabular-nums">{r.ref}</bdi>
                      </span>
                      {text(r.itemName)}
                    </Link>
                    <Badge variant={REQUEST_STATUS_VARIANT[r.status]}>{tr(`status.${r.status}`)}</Badge>
                    <span className="text-xs text-muted-foreground">{when(r.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      </div>
    </>
  );
}
