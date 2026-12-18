import { getTranslations } from "next-intl/server";

export async function Logo({ compact = false }: { compact?: boolean }) {
  const t = await getTranslations("common");
  return (
    <span className="inline-flex items-center gap-2 font-semibold text-navy-900">
      <svg aria-hidden viewBox="0 0 32 32" className="size-7">
        <rect width="32" height="32" rx="8" className="fill-navy-900" />
        <path
          d="M8 22V10l8 7 8-7v12"
          fill="none"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="stroke-teal-200"
        />
      </svg>
      {compact ? null : <span className="text-lg">{t("appName")}</span>}
    </span>
  );
}
