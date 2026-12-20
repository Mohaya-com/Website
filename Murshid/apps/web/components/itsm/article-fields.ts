import type { ArticleDetail } from "@murshid/core/itsm";
import type { FieldSpec } from "./action-form";

type T = (key: string) => string;

export function articleFieldSpecs(t: T, tc: T, a?: ArticleDetail): FieldSpec[] {
  return [
    { name: "title", label: tc("title"), type: "text", required: true, minLength: 3, maxLength: 300, defaultValue: a?.title, wide: true },
    { name: "language", label: t("language"), type: "select", options: [{ value: "ar", label: t("lang.ar") }, { value: "en", label: t("lang.en") }], defaultValue: a?.language ?? "ar" },
    { name: "category", label: tc("category"), type: "text", maxLength: 60, defaultValue: a?.category ?? "" },
    { name: "status", label: tc("status"), type: "select", options: ["draft", "published", "retired"].map((s) => ({ value: s, label: t(`status.${s}`) })), defaultValue: a?.status ?? "draft" },
    { name: "reviewDate", label: t("reviewDate"), type: "date", hint: t("reviewHint"), defaultValue: a?.reviewDate ?? undefined },
    { name: "body", label: t("body"), type: "textarea", required: true, rows: 12, maxLength: 50000, defaultValue: a?.body, hint: t("bodyHint") },
  ];
}
