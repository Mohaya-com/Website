import { hasPermission } from "@murshid/core";
import { itsmOptions, listReleases, RELEASE_FLOW } from "@murshid/core/itsm";
import { Badge, EmptyState, PageHeader } from "@murshid/ui";
import { Package } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { moveReleaseAction, saveReleaseAction } from "@/app/(app)/itsm/actions";
import { ActionForm, type FieldSpec } from "@/components/itsm/action-form";
import { CHANGE_STATUS_VARIANT, RELEASE_STATUS_VARIANT } from "@/components/itsm/labels";
import { formOptions } from "@/components/itsm/options";
import { Facts, Panel, Section } from "@/components/itsm/parts";
import { requirePage } from "@/lib/context";
import { currentLocale } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("itsm.release"))("title") };
}

export default async function ReleasesPage() {
  const { ctx } = await requirePage("itsm.change:read", { tenantWide: true });
  const t = await getTranslations("itsm.release");
  const tc = await getTranslations("itsm.common");
  const tch = await getTranslations("itsm.change");
  const format = await getFormatter();
  const manage = hasPermission(ctx, "itsm.change:manage");
  const [releases, options] = await Promise.all([listReleases(ctx), manage ? itsmOptions(ctx) : null]);
  const o = options ? formOptions(options, await currentLocale()) : null;
  const day = (d: string | null) => (d ? format.dateTime(new Date(`${d}T12:00:00Z`), { dateStyle: "medium" }) : "—");
  const fields = (r?: (typeof releases)[number]): FieldSpec[] => [
    { name: "name", label: t("name"), type: "text", required: true, minLength: 2, maxLength: 200, defaultValue: r?.name },
    { name: "version", label: t("version"), type: "text", required: true, maxLength: 40, dir: "ltr", defaultValue: r?.version },
    { name: "plannedDate", label: t("plannedDate"), type: "date", defaultValue: r?.plannedDate ?? undefined },
    { name: "ownerId", label: t("owner"), type: "select", emptyOption: tc("noneOption"), options: o?.people ?? [], defaultValue: r?.ownerId ?? "" },
    { name: "description", label: tc("description"), type: "textarea", rows: 3, defaultValue: r?.description ?? "" },
  ];
  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      {manage ? (
        <div className="mb-6">
          <Panel title={t("new")}>
            <ActionForm action={saveReleaseAction.bind(null, null)} fields={fields()} submitLabel={t("create")} successMessage={tc("saved")} resetOnSuccess variant="accent" columns={2} />
          </Panel>
        </div>
      ) : null}
      {releases.length === 0 ? (
        <EmptyState icon={<Package />} title={t("empty")} />
      ) : (
        <div className="flex flex-col gap-4">
          {releases.map((r) => {
            const next = RELEASE_FLOW[r.status];
            return (
              <Section
                key={r.id}
                title={`${r.ref} · ${r.name} ${r.version}`}
                actions={<Badge variant={RELEASE_STATUS_VARIANT[r.status]}>{t(`status.${r.status}`)}</Badge>}
              >
                <Facts
                  items={[
                    [t("plannedDate"), day(r.plannedDate)],
                    [t("deployedAt"), r.deployedAt ? format.dateTime(new Date(r.deployedAt), { dateStyle: "medium", timeStyle: "short" }) : "—"],
                    [t("owner"), r.ownerName ? <bdi>{r.ownerName}</bdi> : "—"],
                    [t("changeCount"), String(r.changes.length)],
                  ]}
                />
                {r.description ? (
                  <p className="mt-3 whitespace-pre-line text-sm" dir="auto">
                    {r.description}
                  </p>
                ) : null}
                <h3 className="mt-4 mb-1 text-sm font-medium">{t("changes")}</h3>
                {r.changes.length ? (
                  <ul className="flex flex-col gap-1 text-sm">
                    {r.changes.map((c) => (
                      <li key={c.id} className="flex flex-wrap items-center gap-2">
                        <Link href={`/itsm/changes/${c.id}`} className="text-accent hover:underline">
                          <span className="me-1">
                            <bdi className="tabular-nums">{c.ref}</bdi>
                          </span>
                          <bdi>{c.title}</bdi>
                        </Link>
                        <Badge variant={CHANGE_STATUS_VARIANT[c.status]}>{tch(`status.${c.status}`)}</Badge>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">{t("noChanges")}</p>
                )}
                {manage && next.length ? (
                  <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                    <Panel title={tc("move")}>
                      <ActionForm
                        action={moveReleaseAction.bind(null, r.id)}
                        submitLabel={tc("moveSubmit")}
                        fields={[
                          { name: "to", label: tc("moveTo"), type: "select", options: next.map((s) => ({ value: s, label: t(`status.${s}`) })) },
                          { name: "reason", label: tc("reason"), type: "textarea", rows: 2, hint: tc("reasonHint"), showWhen: { field: "to", values: ["cancelled", "planned"] } },
                        ]}
                      />
                      <p className="mt-2 text-xs text-muted-foreground">{t("deployHint")}</p>
                    </Panel>
                    <Panel title={tc("edit")}>
                      <ActionForm action={saveReleaseAction.bind(null, r.id)} fields={fields(r)} submitLabel={tc("save")} successMessage={tc("saved")} />
                    </Panel>
                  </div>
                ) : null}
              </Section>
            );
          })}
        </div>
      )}
    </>
  );
}
