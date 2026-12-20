import type { ChangeDetail, CiListItem, ReleaseView } from "@murshid/core/itsm";
import { RISK_QUESTIONS } from "@murshid/shared";
import { toLocalInput } from "@/lib/form";
import type { FieldOption, FieldSpec } from "./action-form";

type T = (key: string, values?: Record<string, string | number>) => string;

/** The fields a change is created or edited with; `current` fills them in for an edit. */
export function changeFieldSpecs(opts: {
  t: T;
  tc: T;
  tci: T;
  categories: readonly string[];
  groups: FieldOption[];
  people: FieldOption[];
  services: FieldOption[];
  members: Record<string, string[]>;
  releases: ReleaseView[];
  cis: CiListItem[];
  timeZone: string;
  current?: ChangeDetail;
}): FieldSpec[] {
  const { t, tc, tci, current: c, timeZone } = opts;
  // On a new change the risk questions follow the type select; standard changes take the template's risk.
  const assess = c ? undefined : { field: "type", values: ["normal", "emergency"] };
  const fields: FieldSpec[] = [
    { name: "title", label: tc("title"), type: "text", required: true, minLength: 3, maxLength: 300, wide: true, defaultValue: c?.title },
    { name: "category", label: tc("category"), type: "select", options: opts.categories.map((k) => ({ value: k, label: t(`category.${k}`) })), defaultValue: c?.category },
    { name: "serviceId", label: tc("service"), type: "select", emptyOption: tc("noneOption"), options: opts.services, defaultValue: c?.service?.id ?? "" },
    { name: "description", label: tc("description"), type: "textarea", rows: 3, defaultValue: c?.description ?? "" },
    { name: "justification", label: t("form.justification"), type: "textarea", rows: 3, defaultValue: c?.justification ?? "" },
    { name: "impactAssessment", label: t("form.impact"), type: "textarea", rows: 3, defaultValue: c?.impactAssessment ?? "" },
  ];
  if (!c || c.type !== "standard")
    fields.push(
      ...RISK_QUESTIONS.map(
        (q): FieldSpec => ({
          name: `risk_${q.key}`,
          label: t(`riskQuestion.${q.key}.label`),
          type: "select",
          emptyOption: tc("choose"),
          options: Object.keys(q.answers).map((a) => ({ value: a, label: t(`riskQuestion.${q.key}.${a}`) })),
          defaultValue: c?.riskAnswers[q.key] ?? "",
          showWhen: assess,
        }),
      ),
    );
  fields.push(
    { name: "implementationPlan", label: t("form.implementationPlan"), type: "textarea", rows: 4, defaultValue: c?.implementationPlan ?? "" },
    { name: "testPlan", label: t("form.testPlan"), type: "textarea", rows: 3, defaultValue: c?.testPlan ?? "" },
    { name: "rollbackPlan", label: t("form.rollbackPlan"), type: "textarea", rows: 3, hint: t("form.rollbackHint"), defaultValue: c?.rollbackPlan ?? "" },
    { name: "plannedStart", label: t("plannedStart"), type: "datetime-local", hint: t("form.timeZoneHint", { zone: timeZone }), defaultValue: toLocalInput(c?.plannedStart, timeZone) },
    { name: "plannedEnd", label: t("plannedEnd"), type: "datetime-local", defaultValue: toLocalInput(c?.plannedEnd, timeZone) },
    { name: "groupId", label: t("form.group"), type: "select", emptyOption: tc("noneOption"), options: opts.groups, defaultValue: c?.group?.id ?? "" },
    {
      name: "implementerId",
      label: t("implementer"),
      type: "select",
      emptyOption: tc("noneOption"),
      options: opts.people,
      filterBy: { field: "groupId", map: opts.members },
      defaultValue: c?.implementer?.id ?? "",
    },
    {
      name: "releaseId",
      label: t("release"),
      type: "select",
      emptyOption: tc("noneOption"),
      options: opts.releases
        .filter((r) => r.status === "planned" || r.status === "in_progress" || r.id === c?.release?.id)
        .map((r) => ({ value: r.id, label: `${r.ref} · ${r.name} ${r.version}` })),
      defaultValue: c?.release?.id ?? "",
    },
  );
  const cis = opts.cis.filter((x) => x.status !== "retired" || c?.cis.some((y) => y.id === x.id));
  if (cis.length)
    fields.push({
      name: "ciIds",
      label: t("form.cis"),
      type: "multiselect",
      options: cis.map((x) => ({ value: x.id, label: `${x.name} (${tci(`class.${x.ciClass}`)})` })),
      hint: t("form.cisHint"),
      defaultValue: c?.cis.map((x) => x.id).join(","),
    });
  return fields;
}
