import type { CatalogItemView } from "@murshid/core/itsm";
import { pickText, type CatalogField, type Locale } from "@murshid/shared";
import type { FieldOption, FieldSpec } from "./action-form";

type T = (key: string) => string;

/** The request form a catalog item defines, as ActionForm fields named "a_<key>". */
export function requestFieldSpecs(form: readonly CatalogField[], locale: Locale, choose: string): FieldSpec[] {
  return form.map((f): FieldSpec => {
    const base = { name: `a_${f.key}`, label: pickText(f.label, locale), hint: f.help ? pickText(f.help, locale) : undefined, required: f.required };
    switch (f.type) {
      case "textarea":
        return { ...base, type: "textarea", rows: 4, maxLength: f.maxLength };
      case "number":
        return { ...base, type: "number", min: f.min, max: f.max, dir: "ltr" };
      case "date":
        return { ...base, type: "date" };
      case "select":
        return { ...base, type: "select", emptyOption: choose, options: (f.options ?? []).map((o) => ({ value: o.value, label: pickText(o.label, locale) })) };
      case "checkbox":
        return { ...base, type: "checkbox", required: false };
      default:
        return { ...base, type: "text", maxLength: f.maxLength };
    }
  });
}

/** The catalog item editor (managers). */
export function catalogItemFieldSpecs(opts: { t: T; tc: T; categories: readonly string[]; groups: FieldOption[]; item?: CatalogItemView }): FieldSpec[] {
  const { t, tc, item } = opts;
  return [
    { name: "code", label: t("admin.code"), type: "text", required: true, maxLength: 30, dir: "ltr", hint: t("admin.codeHint"), defaultValue: item?.code },
    { name: "category", label: tc("category"), type: "select", options: opts.categories.map((c) => ({ value: c, label: t(`category.${c}`) })), defaultValue: item?.category },
    { name: "nameAr", label: t("admin.nameAr"), type: "text", required: true, maxLength: 200, defaultValue: item?.name.ar },
    { name: "nameEn", label: t("admin.nameEn"), type: "text", required: true, maxLength: 200, dir: "ltr", defaultValue: item?.name.en },
    { name: "descriptionAr", label: t("admin.descriptionAr"), type: "textarea", required: true, rows: 2, defaultValue: item?.description.ar },
    { name: "descriptionEn", label: t("admin.descriptionEn"), type: "textarea", required: true, rows: 2, dir: "ltr", defaultValue: item?.description.en },
    { name: "fulfilmentGroupId", label: t("admin.group"), type: "select", emptyOption: tc("noneOption"), options: opts.groups, defaultValue: item?.fulfilmentGroupId ?? "" },
    { name: "expectedDays", label: t("admin.expectedDays"), type: "number", min: 1, max: 90, defaultValue: item?.expectedDays ? String(item.expectedDays) : "" },
    { name: "position", label: t("admin.position"), type: "number", min: 0, max: 999, defaultValue: String(item?.position ?? 0) },
    { name: "needsApproval", label: t("admin.needsApproval"), type: "checkbox", hint: t("admin.needsApprovalHint"), defaultValue: item?.approvalSteps.length ? "true" : "" },
    { name: "isActive", label: t("admin.isActive"), type: "checkbox", defaultValue: item ? String(item.isActive) : "true" },
    {
      name: "form",
      label: t("admin.form"),
      type: "textarea",
      rows: 10,
      dir: "ltr",
      hint: t("admin.formHint"),
      defaultValue: JSON.stringify(item?.form ?? [], null, 2),
      wide: true,
    },
  ];
}
