import { NotFoundError } from "@murshid/core";
import { dependencyMap, getCi, itsmOptions, listCis } from "@murshid/core/itsm";
import { CI_RELATION_TYPES } from "@murshid/shared";
import { Badge, PageHeader } from "@murshid/ui";
import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { addRelationshipAction, removeRelationshipAction, saveCiAction } from "@/app/(app)/itsm/actions";
import { ActionButton } from "@/components/action-button";
import { ActionForm } from "@/components/itsm/action-form";
import { ciFieldSpecs } from "@/components/itsm/ci-fields";
import { DependencyMap } from "@/components/itsm/dependency-map";
import { CHANGE_STATUS_VARIANT, CRITICALITY_VARIANT, INCIDENT_STATUS_VARIANT, isId, PATCH_STATUS_VARIANT, PRIORITY_VARIANT } from "@/components/itsm/labels";
import { enumOptions, formOptions } from "@/components/itsm/options";
import { ActivityFeed, BackLink, ControlTags, Facts, Panel, Section } from "@/components/itsm/parts";
import { requirePage } from "@/lib/context";
import { currentLocale, textPicker } from "@/lib/i18n";

/** Cached per request: the metadata and the page share one read. */
const load = cache(async (id: string) => {
  const page = await requirePage("itsm.cmdb:read", { tenantWide: true });
  if (!isId(id)) notFound();
  try {
    return { ...page, ci: await getCi(page.ctx, id) };
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { ci } = await load((await params).id);
  return { title: ci.name };
}

export default async function CiPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx, ci } = await load((await params).id);
  const t = await getTranslations("itsm.cmdb");
  const tc = await getTranslations("itsm.common");
  const ti = await getTranslations("itsm.incident");
  const tch = await getTranslations("itsm.change");
  const tpa = await getTranslations("itsm.patch");
  const tp = await getTranslations("itsm.priority");
  const format = await getFormatter();
  const text = await textPicker();
  const manage = ci.can.manage;
  const [map, options, others] = await Promise.all([
    dependencyMap(ctx, ci.id, 3),
    manage ? itsmOptions(ctx) : null,
    manage ? listCis(ctx, { pageSize: 200 }) : { items: [], total: 0 },
  ]);
  const o = options ? formOptions(options, await currentLocale()) : null;
  const when = (iso: string | null) => (iso ? format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short" }) : "—");
  const relations = (list: typeof ci.outgoing, label: (type: string) => string) =>
    list.length ? (
      <ul className="flex flex-col gap-1.5 text-sm">
        {list.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground">{label(r.type)}</span>
            <Link href={`/itsm/cmdb/${r.ciId}`} className="text-accent hover:underline">
              <bdi>{r.ciName}</bdi>
            </Link>
            <span className="text-xs text-muted-foreground">({t(`class.${r.ciClass}`)})</span>
            {manage ? (
              <ActionButton action={removeRelationshipAction.bind(null, r.id)} variant="ghost" size="sm" confirmText={t("relations.removeConfirm")}>
                {t("relations.remove")}
                <span className="sr-only">
                  {" "}
                  {r.ciName}
                </span>
              </ActionButton>
            ) : null}
          </li>
        ))}
      </ul>
    ) : (
      <p className="text-sm text-muted-foreground">{t("relations.none")}</p>
    );

  return (
    <>
      <BackLink href="/itsm/cmdb" label={tc("back")} />
      <PageHeader
        title={<bdi>{ci.name}</bdi>}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">{t(`class.${ci.ciClass}`)}</Badge>
            <Badge variant={CRITICALITY_VARIANT[ci.criticality]}>{t(`criticality.${ci.criticality}`)}</Badge>
            <Badge variant={ci.status === "active" ? "success" : "muted"}>{t(`status.${ci.status}`)}</Badge>
            {ci.securityRelevant ? <Badge variant="warning">{t("securityRelevant")}</Badge> : null}
          </span>
        }
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <Section title={t("map.title")}>
            <DependencyMap centreId={ci.id} nodes={map.nodes} edges={map.edges} />
          </Section>

          <Section title={t("relations.title")}>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <h3 className="mb-2 text-sm font-medium">{t("relations.outgoing")}</h3>
                {relations(ci.outgoing, (type) => t(`relation.${type}`))}
              </div>
              <div>
                <h3 className="mb-2 text-sm font-medium">{t("relations.incoming")}</h3>
                {relations(ci.incoming, (type) => t(`relationInverse.${type}`))}
              </div>
            </div>
            {manage && others.items.length > 1 ? (
              <div className="mt-4">
                <Panel title={t("relations.add")}>
                  <ActionForm
                    action={addRelationshipAction.bind(null, ci.id)}
                    submitLabel={t("relations.addSubmit")}
                    columns={2}
                    fields={[
                      { name: "direction", label: t("relations.direction"), type: "select", options: [{ value: "outgoing", label: t("relations.thisTo") }, { value: "incoming", label: t("relations.otherTo") }] },
                      { name: "type", label: t("relations.type"), type: "select", options: enumOptions(CI_RELATION_TYPES, (k) => t(`relation.${k}`)) },
                      {
                        name: "otherId",
                        label: t("relations.other"),
                        type: "select",
                        required: true,
                        emptyOption: tc("choose"),
                        options: others.items.filter((c) => c.id !== ci.id).map((c) => ({ value: c.id, label: `${c.name} (${t(`class.${c.ciClass}`)})` })),
                        wide: true,
                      },
                    ]}
                  />
                </Panel>
              </div>
            ) : null}
          </Section>

          {ci.openIncidents.length || ci.changes.length || ci.pendingPatches.length ? (
            <Section title={t("records")}>
              <div className="flex flex-col gap-4 text-sm">
                {ci.openIncidents.length ? (
                  <div>
                    <h3 className="mb-1 font-medium">{t("openIncidents")}</h3>
                    <ul className="flex flex-col gap-1">
                      {ci.openIncidents.map((i) => (
                        <li key={i.id} className="flex flex-wrap items-center gap-2">
                          <Link href={`/itsm/incidents/${i.id}`} className="text-accent hover:underline">
                            <span className="me-1">
                              <bdi className="tabular-nums">{i.ref}</bdi>
                            </span>
                            <bdi>{i.title}</bdi>
                          </Link>
                          <Badge variant={PRIORITY_VARIANT[i.priority]}>{tp(String(i.priority))}</Badge>
                          <Badge variant={INCIDENT_STATUS_VARIANT[i.status]}>{ti(`status.${i.status}`)}</Badge>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {ci.changes.length ? (
                  <div>
                    <h3 className="mb-1 font-medium">{t("changes")}</h3>
                    <ul className="flex flex-col gap-1">
                      {ci.changes.map((c) => (
                        <li key={c.id} className="flex flex-wrap items-center gap-2">
                          <Link href={`/itsm/changes/${c.id}`} className="text-accent hover:underline">
                            <span className="me-1">
                              <bdi className="tabular-nums">{c.ref}</bdi>
                            </span>
                            <bdi>{c.title}</bdi>
                          </Link>
                          <Badge variant={CHANGE_STATUS_VARIANT[c.status]}>{tch(`status.${c.status}`)}</Badge>
                          <span className="text-xs text-muted-foreground">{when(c.plannedStart)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {ci.pendingPatches.length ? (
                  <div>
                    <h3 className="mb-1 font-medium">{t("pendingPatches")}</h3>
                    <ul className="flex flex-col gap-1">
                      {ci.pendingPatches.map((p) => (
                        <li key={p.id} className="flex flex-wrap items-center gap-2">
                          <Link href={`/itsm/patches/${p.id}`} className="text-accent hover:underline">
                            <span className="me-1">
                              <bdi className="tabular-nums">{p.ref}</bdi>
                            </span>
                            <bdi>{p.reference}</bdi>
                          </Link>
                          <Badge variant={CRITICALITY_VARIANT[p.severity]}>{tpa(`severity.${p.severity}`)}</Badge>
                          <Badge variant={PATCH_STATUS_VARIANT[p.status]}>{tpa(`status.${p.status}`)}</Badge>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            </Section>
          ) : null}

          {o ? (
            <Section title={tc("edit")}>
              <Panel title={t("editHint")}>
                <ActionForm
                  action={saveCiAction.bind(null, ci.id)}
                  fields={ciFieldSpecs({ t, tc, people: o.people, groups: o.groups, ci })}
                  submitLabel={tc("save")}
                  successMessage={tc("saved")}
                  columns={2}
                />
              </Panel>
            </Section>
          ) : null}

          <Section title={tc("history")}>
            <ActivityFeed items={ci.activity} />
          </Section>
        </div>

        <div className="flex flex-col gap-6">
          <Section title={tc("details")}>
            <Facts
              className="sm:grid-cols-1"
              items={[
                [t("environmentLabel"), t(`environment.${ci.environment}`)],
                [t("owner"), ci.ownerName ? <bdi>{ci.ownerName}</bdi> : <span className="text-destructive">{t("noOwner")}</span>],
                [t("supportGroup"), ci.supportGroupName ? text(ci.supportGroupName) : "—"],
                [t("source"), ci.sourceSystem ? <bdi>{ci.sourceSystem}</bdi> : t("manual")],
                [t("lastReconciled"), when(ci.lastReconciledAt)],
              ]}
            />
            {ci.description ? (
              <p className="mt-3 whitespace-pre-line text-sm" dir="auto">
                {ci.description}
              </p>
            ) : null}
          </Section>
          {Object.keys(ci.attributes).length ? (
            <Section title={t("attributes")}>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm" dir="ltr">
                {Object.entries(ci.attributes).map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="font-mono text-xs text-muted-foreground">{k}</dt>
                    <dd className="font-mono text-xs">{String(v)}</dd>
                  </div>
                ))}
              </dl>
            </Section>
          ) : null}
          <Section title={t("services")}>
            {ci.services.length ? (
              <ul className="flex flex-col gap-1 text-sm">
                {ci.services.map((s) => (
                  <li key={s.id} className="flex items-center gap-2">
                    <Link href={`/itsm/cmdb/${s.id}`} className="text-accent hover:underline">
                      <bdi>{s.name}</bdi>
                    </Link>
                    <Badge variant={CRITICALITY_VARIANT[s.criticality]}>{t(`criticality.${s.criticality}`)}</Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">{t("noServices")}</p>
            )}
          </Section>
          <Section title={tc("controls")}>
            <p className="mb-2 text-xs text-muted-foreground">{tc("controlsHint")}</p>
            <ControlTags tags={ci.tags} />
          </Section>
        </div>
      </div>
    </>
  );
}
