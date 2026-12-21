import { getTranslations } from "next-intl/server";
import { BrandLockup } from "./brand-lockup";
import { BrandMark } from "./brand-mark";

/**
 * Tiryaq's lockup (wordmark and mark), or the mark alone when `compact`. `onDark` for the navy
 * sidebar. The artwork is hidden from assistive technology; the product name is read instead.
 */
export async function Logo({ compact = false, onDark = false }: { compact?: boolean; onDark?: boolean }) {
  const t = await getTranslations("common");
  return (
    <span className="inline-flex items-center">
      {compact ? (
        <BrandMark onDark={onDark} className="h-9 w-auto shrink-0" />
      ) : (
        <BrandLockup onDark={onDark} className="h-11 w-auto shrink-0" />
      )}
      <span className="sr-only">{t("appName")}</span>
    </span>
  );
}
