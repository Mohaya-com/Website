import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

/** Loading skeleton / error with retry / content. */
export function QueryState({ loading, error, onRetry, children, skeleton }: {
  loading: boolean; error?: unknown; onRetry: () => void; children: ReactNode; skeleton?: ReactNode;
}) {
  const { t } = useTranslation();
  if (error) {
    return (
      <Alert tone="error" title={t("auth.errors.NETWORK")} actions={<Button size="sm" variant="secondary" onClick={onRetry}>{t("common.retry")}</Button>} />
    );
  }
  if (loading) {
    return (
      <div role="status" aria-label={t("common.loading")}>
        {skeleton ?? <div className="h-40 animate-pulse rounded-lg bg-mist" />}
      </div>
    );
  }
  return <>{children}</>;
}
