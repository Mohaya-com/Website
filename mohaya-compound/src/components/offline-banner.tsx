import { WifiOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useOnline } from "@/hooks/use-online";

export function OfflineBanner() {
  const online = useOnline();
  const { t } = useTranslation();
  if (online) return null;
  return (
    <div role="alert" className="pt-safe sticky top-0 z-50 flex items-center justify-center gap-2 bg-warning px-4 py-2 text-center text-sm font-bold text-white">
      <WifiOff aria-hidden="true" className="size-4 shrink-0" />
      {t("common.offline")}
    </div>
  );
}
