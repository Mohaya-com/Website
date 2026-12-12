import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import { useTranslation } from "react-i18next";
import { Download, RefreshCw, Share, X } from "lucide-react";
import { useRegisterSW } from "virtual:pwa-register/react";
import { Button } from "@/components/ui/button";
import { LogoMark } from "@/components/brand/logo";
import { useSession } from "@/features/auth/session";
import { isIos, isStandalone } from "@/features/notifications/push";

/** Shown when a new service worker is waiting. Nothing reloads until the user chooses to. */
export function UpdatePrompt() {
  const { t } = useTranslation();
  const { needRefresh: [needRefresh, setNeedRefresh], updateServiceWorker } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      // Check for a new version every hour while the app stays open (guards keep it open all shift).
      if (reg) window.setInterval(() => void reg.update(), 60 * 60 * 1000);
    },
  });
  if (!needRefresh) return null;
  return (
    <div role="status" className="fixed inset-x-3 bottom-20 z-50 mx-auto flex max-w-md items-center gap-3 rounded-lg border border-line bg-ivory p-3 shadow-lg md:bottom-4">
      <RefreshCw aria-hidden="true" className="size-5 shrink-0 text-primary" />
      <div className="min-w-0 flex-1">
        <p className="font-bold">{t("pwa.updateTitle")}</p>
        <p className="text-sm text-muted">{t("pwa.updateBody")}</p>
      </div>
      <Button size="sm" onClick={() => void updateServiceWorker(true)}>{t("pwa.reload")}</Button>
      <button type="button" onClick={() => setNeedRefresh(false)} aria-label={t("pwa.later")} className="grid size-11 place-items-center rounded-full hover:bg-mist">
        <X aria-hidden="true" className="size-4" />
      </button>
    </div>
  );
}

interface BeforeInstallPromptEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
const DISMISS_KEY = "mohaya.installDismissedAt";
const recentlyDismissed = () => Date.now() - Number(localStorage.getItem(DISMISS_KEY) ?? 0) < 14 * 86400_000;

/** Install card for signed-in users: native prompt on Android/desktop Chromium, steps on iPhone/iPad. */
export function InstallPrompt() {
  const { t } = useTranslation();
  const { state } = useSession();
  const { pathname } = useLocation();
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [hidden, setHidden] = useState(() => { try { return recentlyDismissed(); } catch { return true; } });

  useEffect(() => {
    if (isStandalone()) { setHidden(true); return; }
    setIos(isIos());
    const onPrompt = (e: Event) => { e.preventDefault(); setDeferred(e as BeforeInstallPromptEvent); };
    const onInstalled = () => setHidden(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, []);

  // Only on the home screens, so it never covers a task the user is in the middle of.
  const onHome = /^\/(resident|guard|admin)\/?$/.test(pathname);
  if (hidden || !onHome || state.status !== "signed-in" || (!deferred && !ios)) return null;
  const dismiss = () => { try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* ignore */ } setHidden(true); };

  return (
    <aside aria-labelledby="install-h" className="fixed inset-x-3 bottom-20 z-40 mx-auto max-w-md rounded-lg border border-line bg-ivory p-4 shadow-lg md:bottom-4">
      <div className="flex items-start gap-3">
        <LogoMark />
        <div className="min-w-0 flex-1">
          <h2 id="install-h" className="font-extrabold">{ios ? t("pwa.iosTitle") : t("pwa.installTitle")}</h2>
          {ios ? (
            <ol className="mt-1 grid list-inside list-decimal gap-1 text-sm text-ink/85">
              <li>{t("pwa.iosStep1")} <Share aria-hidden="true" className="inline size-4 align-text-bottom text-primary" /></li>
              <li>{t("pwa.iosStep2")}</li>
              <li>{t("pwa.iosStep3")}</li>
            </ol>
          ) : <p className="text-sm text-muted">{t("pwa.installBody")}</p>}
        </div>
        <button type="button" onClick={dismiss} aria-label={t("pwa.close")} className="-me-2 -mt-2 grid size-11 shrink-0 place-items-center rounded-full hover:bg-mist">
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>
      <div className="mt-3 flex gap-2">
        {ios ? <Button onClick={dismiss} className="flex-1">{t("pwa.gotIt")}</Button> : (
          <>
            <Button className="flex-1" onClick={async () => { await deferred!.prompt(); await deferred!.userChoice; setDeferred(null); dismiss(); }}>
              <Download aria-hidden="true" />{t("pwa.install")}
            </Button>
            <Button variant="quiet" onClick={dismiss}>{t("pwa.later")}</Button>
          </>
        )}
      </div>
    </aside>
  );
}
