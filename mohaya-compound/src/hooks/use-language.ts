import { useTranslation } from "react-i18next";
import { directionOf } from "@/i18n";
import type { AppLanguage } from "@/lib/datetime";

export function useLanguage() {
  const { i18n } = useTranslation();
  const lang: AppLanguage = i18n.language === "en" ? "en" : "ar";
  return {
    lang,
    dir: directionOf(lang),
    isRtl: lang === "ar",
    toggle: () => i18n.changeLanguage(lang === "ar" ? "en" : "ar"),
    setLanguage: (l: AppLanguage) => i18n.changeLanguage(l),
  };
}
