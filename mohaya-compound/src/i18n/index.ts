import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import ar from "./locales/ar";
import en from "./locales/en";
import type { AppLanguage } from "@/lib/datetime";

export const LANGUAGE_STORAGE_KEY = "mohaya.lang";
export const SUPPORTED_LANGUAGES: AppLanguage[] = ["ar", "en"];
export const DEFAULT_LANGUAGE: AppLanguage = "ar";

export function directionOf(lang: AppLanguage): "rtl" | "ltr" {
  return lang === "ar" ? "rtl" : "ltr";
}

function readStoredLanguage(): AppLanguage {
  try {
    const v = globalThis.localStorage?.getItem(LANGUAGE_STORAGE_KEY);
    return v === "en" || v === "ar" ? v : DEFAULT_LANGUAGE;
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

/** Applies lang/dir to <html> so the whole document, including portals, flips. */
export function applyDocumentLanguage(lang: AppLanguage) {
  if (typeof document === "undefined") return;
  document.documentElement.lang = lang;
  document.documentElement.dir = directionOf(lang);
}

void i18n.use(initReactI18next).init({
  resources: { ar: { translation: ar }, en: { translation: en } },
  lng: readStoredLanguage(),
  fallbackLng: DEFAULT_LANGUAGE,
  supportedLngs: SUPPORTED_LANGUAGES,
  interpolation: { escapeValue: false },
  returnNull: false,
});

applyDocumentLanguage(i18n.language as AppLanguage);

i18n.on("languageChanged", (lng) => {
  const lang = (lng === "en" ? "en" : "ar") as AppLanguage;
  applyDocumentLanguage(lang);
  try {
    globalThis.localStorage?.setItem(LANGUAGE_STORAGE_KEY, lang);
  } catch {
    /* storage unavailable (private mode) — language still switches for this session */
  }
});

export default i18n;
