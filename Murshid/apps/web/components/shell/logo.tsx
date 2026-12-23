import { getTranslations } from "next-intl/server";
import { currentLocale } from "@/lib/i18n";
import { BrandLockup, BrandMark } from "./brand-mark";

/**
 * QuPetra's logo as the website shows it: the mark and the wordmark in the page's language, or the
 * mark alone (`compact`). `onDark` on navy. The artwork is hidden from assistive technology; the
 * product name is read instead.
 */
export async function Logo({ compact = false, large = false, onDark = false }: { compact?: boolean; large?: boolean; onDark?: boolean }) {
  const t = await getTranslations("common");
  const locale = await currentLocale();
  return (
    <span className="inline-flex items-center">
      {compact ? <BrandMark onDark={onDark} className="size-9 shrink-0" /> : <BrandLockup locale={locale} onDark={onDark} large={large} />}
      <span className="sr-only">{t("appName")}</span>
    </span>
  );
}
