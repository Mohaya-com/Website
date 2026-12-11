import { useTranslation } from "react-i18next";
import { useLanguage } from "@/hooks/use-language";
import { cn } from "@/lib/utils";

export function LanguageSwitch({ className }: { className?: string }) {
  const { t } = useTranslation();
  const { lang, toggle } = useLanguage();
  const target = lang === "ar" ? "en" : "ar";
  return (
    <button
      type="button"
      onClick={toggle}
      lang={target}
      className={cn("min-touch rounded-full border border-line bg-transparent px-3.5 text-ink hover:bg-mist", className)}
    >
      {t("common.switchToShort")}
      <span className="sr-only"> — {t("common.language")}: {t("common.switchTo")}</span>
    </button>
  );
}
