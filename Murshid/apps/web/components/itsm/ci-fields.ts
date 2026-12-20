import type { CiDetail } from "@murshid/core/itsm";
import { CI_CLASSES, CI_ENVIRONMENTS, CI_STATUSES, CRITICALITIES } from "@murshid/shared";
import type { FieldOption, FieldSpec } from "./action-form";

type T = (key: string) => string;

/** The configuration item editor; attributes are "key = value" lines. */
export function ciFieldSpecs(opts: { t: T; tc: T; people: FieldOption[]; groups: FieldOption[]; ci?: CiDetail }): FieldSpec[] {
  const { t, tc, ci } = opts;
  return [
    { name: "name", label: t("name"), type: "text", required: true, minLength: 2, maxLength: 120, defaultValue: ci?.name },
    { name: "ciClass", label: t("classLabel"), type: "select", options: CI_CLASSES.map((c) => ({ value: c, label: t(`class.${c}`) })), defaultValue: ci?.ciClass ?? "server" },
    { name: "environment", label: t("environmentLabel"), type: "select", options: CI_ENVIRONMENTS.map((c) => ({ value: c, label: t(`environment.${c}`) })), defaultValue: ci?.environment ?? "production" },
    { name: "criticality", label: t("criticalityLabel"), type: "select", options: CRITICALITIES.map((c) => ({ value: c, label: t(`criticality.${c}`) })), defaultValue: ci?.criticality ?? "medium" },
    { name: "status", label: tc("status"), type: "select", options: CI_STATUSES.map((c) => ({ value: c, label: t(`status.${c}`) })), defaultValue: ci?.status ?? "active" },
    { name: "ownerId", label: t("owner"), type: "select", emptyOption: tc("noneOption"), options: opts.people, defaultValue: ci?.ownerId ?? "" },
    { name: "supportGroupId", label: t("supportGroup"), type: "select", emptyOption: tc("noneOption"), options: opts.groups, defaultValue: ci?.supportGroupId ?? "" },
    { name: "securityRelevant", label: t("securityRelevant"), type: "checkbox", hint: t("securityRelevantHint"), defaultValue: ci?.securityRelevant ? "true" : "" },
    { name: "description", label: tc("description"), type: "textarea", rows: 3, defaultValue: ci?.description ?? "" },
    {
      name: "attributes",
      label: t("attributes"),
      type: "textarea",
      rows: 4,
      dir: "ltr",
      hint: t("attributesHint"),
      defaultValue: ci ? Object.entries(ci.attributes).map(([k, v]) => `${k} = ${String(v)}`).join("\n") : "",
    },
  ];
}
