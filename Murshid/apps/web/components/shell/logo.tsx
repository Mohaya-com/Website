import { getTranslations } from "next-intl/server";
import { BrandLockup, BrandLockupStacked } from "./brand-lockup";
import { BrandMark } from "./brand-mark";

/**
 * QUPETra's lockup: side by side (the default, for bars and the sidebar), stacked as supplied
 * (`stacked`, the sign-in panel) or the mark alone (`compact`). `onDark` on navy. The artwork is
 * hidden from assistive technology; the product name is read instead.
 */
export async function Logo({
  compact = false,
  stacked = false,
  onDark = false,
}: {
  compact?: boolean;
  stacked?: boolean;
  onDark?: boolean;
}) {
  const t = await getTranslations("common");
  return (
    <span className="inline-flex items-center">
      {compact ? (
        <BrandMark onDark={onDark} className="h-9 w-auto shrink-0" />
      ) : stacked ? (
        <BrandLockupStacked onDark={onDark} className="h-28 w-auto shrink-0" />
      ) : (
        <BrandLockup onDark={onDark} className="h-11 w-auto shrink-0" />
      )}
      <span className="sr-only">{t("appName")}</span>
    </span>
  );
}
