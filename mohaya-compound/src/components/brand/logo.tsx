import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className={cn("size-11 shrink-0", className)}>
      <rect width="48" height="48" rx="11" fill="#183c34" />
      <path
        d="M9 34V20l9 7 6-7 6 7 9-7v14M9 34h30M24 16V8M24 11c-4-4-8-3-10 0 5-1 8 1 10 4 2-3 5-5 10-4-2-3-6-4-10 0"
        fill="none"
        stroke="#e6d3ac"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Brand({ className, inverted }: { className?: string; inverted?: boolean }) {
  const { t } = useTranslation();
  return (
    <span className={cn("flex items-center gap-3 leading-snug", className)}>
      <LogoMark className="max-[400px]:size-9" />
      <span>
        <strong className={cn("block text-[19px] font-extrabold max-[400px]:text-base", inverted && "text-ivory")}>
          {t("brand.name")}
        </strong>
        <small className={cn("block font-[Arial,sans-serif] text-[10px] uppercase tracking-[1.4px]", inverted ? "text-sand" : "text-muted")}>
          {t("brand.latin")}
        </small>
      </span>
    </span>
  );
}
