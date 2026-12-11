import { useTranslation } from "react-i18next";

export function PageLoader() {
  const { t } = useTranslation();
  return (
    <div role="status" aria-live="polite" className="grid min-h-dvh place-items-center">
      <span className="inline-flex items-center gap-3 text-muted">
        <span aria-hidden="true" className="size-5 animate-spin rounded-full border-2 border-primary border-e-transparent" />
        {t("common.loading")}
      </span>
    </div>
  );
}
