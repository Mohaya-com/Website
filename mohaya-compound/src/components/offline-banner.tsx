import { useEffect, useRef, useState } from "react";
import { ClipboardList, WifiOff, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useOnline } from "@/hooks/use-online";

const STEPS = ["s1", "s2", "s3", "s4", "s5"] as const;

export function ManualProcedure({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[60] grid place-items-end bg-ink/40 sm:place-items-center" onClick={onClose}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="proc-h" onClick={(e) => e.stopPropagation()}
        className="pb-safe-5 w-full max-w-lg rounded-t-lg bg-ivory p-5 outline-none sm:rounded-lg">
        <div className="flex items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-md bg-warning-soft text-warning"><ClipboardList aria-hidden="true" className="size-5" /></span>
          <h2 id="proc-h" className="flex-1 text-lg font-extrabold">{t("pwa.procedureTitle")}</h2>
          <button type="button" onClick={onClose} aria-label={t("pwa.close")} className="-me-2 -mt-2 grid size-11 place-items-center rounded-full hover:bg-mist">
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>
        <p className="mt-3 text-sm leading-relaxed">{t("pwa.procedureIntro")}</p>
        <ol className="mt-3 grid gap-2">
          {STEPS.map((s, i) => (
            <li key={s} className="flex gap-3 rounded-md bg-paper p-3 text-sm leading-relaxed">
              <span className="num grid size-6 shrink-0 place-items-center rounded-full bg-primary text-xs font-bold text-white">{i + 1}</span>
              <span>{t(`pwa.procedureSteps.${s}`)}</span>
            </li>
          ))}
        </ol>
        <Button className="mt-4 w-full" onClick={onClose}>{t("pwa.close")}</Button>
      </div>
    </div>
  );
}

export function OfflineBanner() {
  const online = useOnline();
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  if (online) return null;
  return (
    <>
      <div role="alert" className="pt-safe sticky top-0 z-50 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-warning px-4 py-2 text-center text-sm font-bold text-white">
        <span className="inline-flex items-center gap-2"><WifiOff aria-hidden="true" className="size-4 shrink-0" />{t("common.offline")}</span>
        <button type="button" onClick={() => setOpen(true)} className="min-h-11 rounded-full bg-white/20 px-3 underline-offset-2 hover:bg-white/30">
          {t("pwa.procedure")}
        </button>
      </div>
      {open ? <ManualProcedure onClose={() => setOpen(false)} /> : null}
    </>
  );
}
