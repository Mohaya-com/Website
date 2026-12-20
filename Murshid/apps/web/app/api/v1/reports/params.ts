import { ValidationError } from "@murshid/core";

/** Shared query readers for the report downloads. */
export function exportFormat(params: URLSearchParams): "xlsx" | "pdf" {
  const v = params.get("format") ?? "xlsx";
  if (v !== "xlsx" && v !== "pdf") throw new ValidationError("Use format xlsx or pdf", { field: "format" });
  return v;
}

export function exportLang(params: URLSearchParams): "ar" | "en" {
  return params.get("lang") === "en" ? "en" : "ar";
}
