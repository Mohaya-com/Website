import { getTranslations } from "next-intl/server";

/**
 * Download links for one report: each format in Arabic and English. Plain links, so the browser
 * downloads the file; the API audits every export.
 */
export async function ExportLinks({ label, base, pdf, formats = ["xlsx", "pdf"] }: { label: string; base: string; pdf: boolean; formats?: string[] }) {
  const t = await getTranslations("reports.exports");
  const sep = base.includes("?") ? "&" : "?";
  const shown = formats.filter((f) => f !== "pdf" || pdf);
  return (
    <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
      <span className="shrink-0 whitespace-nowrap text-sm font-medium">{label}</span>
      <ul className="flex min-w-0 flex-wrap gap-2">
        {shown.flatMap((format) =>
          (["ar", "en"] as const).map((lang) => (
            <li key={`${format}-${lang}`}>
              <a
                href={`${base}${sep}format=${format}&lang=${lang}`}
                className="inline-flex items-center rounded-md border border-border px-2.5 py-1 text-xs hover:bg-navy-50"
                download
              >
                {t("link", { format: format.toUpperCase(), lang: t(`lang.${lang}`) })}
                <span className="sr-only"> {label}</span>
              </a>
            </li>
          )),
        )}
      </ul>
    </div>
  );
}
