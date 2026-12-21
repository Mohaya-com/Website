import { getTranslations } from "next-intl/server";
import { BrandMark } from "./brand-mark";

/** The mark and the product name. `onDark` for the navy sidebar. */
export async function Logo({ compact = false, onDark = false }: { compact?: boolean; onDark?: boolean }) {
  const t = await getTranslations("common");
  return (
    <span
      className={`inline-flex items-center gap-2 font-semibold ${onDark ? "text-white" : "text-navy-900"}`}
    >
      <BrandMark onDark={onDark} className="h-9 w-auto shrink-0" />
      {compact ? null : <span className="text-lg">{t("appName")}</span>}
    </span>
  );
}
