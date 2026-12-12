import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Fingerprint, Plus, ScanFace, Smartphone, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { useSession } from "@/features/auth/session";
import { useLanguage } from "@/hooks/use-language";
import { formatDate } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import {
  biometricAvailable, clearEnabledHere, dismissFor, dismissedFor, enableBiometric, listPasskeys, PasskeyError,
  removePasskey, takeOffer, type PasskeyItem,
} from "./api";

const errKey = (e: unknown) => (e instanceof PasskeyError ? e.message : "UNKNOWN");

function BioIcon({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cn("relative inline-grid place-items-center", className)}>
      <Fingerprint className="size-full" />
    </span>
  );
}

/** Login page: one-touch sign-in. `prominent` puts it first when this device already has a passkey. */
export function BiometricLoginButton({ onClick, busy, prominent }: { onClick: () => void; busy: boolean; prominent: boolean }) {
  const { t } = useTranslation();
  return (
    <Button type="button" size="lg" block variant={prominent ? "primary" : "secondary"} loading={busy} onClick={onClick} className="whitespace-normal text-center">
      <BioIcon className="size-5" />{t("passkey.signIn")}
    </Button>
  );
}

/** Bottom sheet offered once after a password sign-in on a device with Face ID / fingerprint. */
export function EnableBiometricPrompt({ forceOpen = false }: { forceOpen?: boolean }) {
  const { t } = useTranslation();
  const { state } = useSession();
  const [open, setOpen] = useState(forceOpen);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const userId = state.status === "signed-in" ? state.context.profile.id : null;

  useEffect(() => {
    if (forceOpen || !userId || !takeOffer() || dismissedFor(userId)) return;
    void biometricAvailable().then((ok) => ok && setOpen(true));
  }, [userId, forceOpen]);

  if (!open || !userId) return null;
  const close = () => setOpen(false);
  const later = () => { dismissFor(userId); close(); };

  async function enable() {
    setBusy(true);
    setError(null);
    try {
      await enableBiometric();
      setDone(true);
    } catch (e) {
      const k = errKey(e);
      if (k !== "CANCELLED") setError(k);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] grid place-items-end bg-ink/50 sm:place-items-center" onClick={later}>
      <div role="dialog" aria-modal="true" aria-labelledby="bio-h" onClick={(e) => e.stopPropagation()}
        className="pb-safe-5 w-full max-w-md rounded-t-lg bg-ivory p-5 sm:rounded-lg">
        <div className="flex justify-end">
          <button type="button" onClick={later} aria-label={t("common.close")} className="-m-2 grid size-11 place-items-center rounded-full"><X aria-hidden="true" className="size-5" /></button>
        </div>
        <div className="grid justify-items-center gap-3 text-center">
          <span className="flex gap-3 text-primary">
            <span className="grid size-16 place-items-center rounded-full bg-sage"><ScanFace aria-hidden="true" className="size-8" /></span>
            <span className="grid size-16 place-items-center rounded-full bg-sage"><Fingerprint aria-hidden="true" className="size-8" /></span>
          </span>
          <h2 id="bio-h" className="text-xl font-extrabold">{done ? t("passkey.enabledTitle") : t("passkey.offerTitle")}</h2>
          <p className="text-muted">{done ? t("passkey.enabledBody") : t("passkey.offerBody")}</p>
          {!done ? (
            <ul className="grid w-full gap-1.5 rounded-md bg-sage p-3 text-start text-sm">
              <li>• {t("passkey.point1")}</li>
              <li>• {t("passkey.point2")}</li>
              <li>• {t("passkey.point3")}</li>
            </ul>
          ) : null}
          {error ? <Alert tone="error" title={t(`passkey.errors.${error}`, { defaultValue: t("passkey.errors.UNKNOWN") })} /> : null}
          <div className="mt-1 grid w-full gap-2">
            {done ? (
              <Button size="lg" block onClick={close}>{t("passkey.ok")}</Button>
            ) : (
              <>
                <Button size="lg" block loading={busy} onClick={() => void enable()}><Fingerprint aria-hidden="true" />{t("passkey.enable")}</Button>
                <Button size="lg" block variant="quiet" onClick={later}>{t("passkey.notNow")}</Button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Settings card: the devices that can sign in with Face ID / fingerprint, add this device, remove one. */
export function BiometricCard({ className }: { className?: string }) {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  const [items, setItems] = useState<PasskeyItem[] | null>(null);
  const [supported, setSupported] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    try {
      setItems(await listPasskeys());
    } catch (e) {
      setItems([]);
      setError(errKey(e));
    }
  }
  useEffect(() => {
    void biometricAvailable().then(setSupported);
    void load();
  }, []);

  async function add() {
    setBusy("add"); setError(null);
    try { await enableBiometric(); await load(); }
    catch (e) { const k = errKey(e); if (k !== "CANCELLED") setError(k); }
    finally { setBusy(null); }
  }
  async function remove(id: string) {
    setBusy(id); setError(null);
    try {
      await removePasskey(id);
      const rest = (items ?? []).filter((p) => p.id !== id);
      setItems(rest);
      if (!rest.length) clearEnabledHere();
    } catch (e) { setError(errKey(e)); }
    finally { setBusy(null); }
  }

  return (
    <section aria-labelledby="bio-card-h" className={cn("rounded-lg border border-line bg-ivory p-4 min-[380px]:p-5", className)}>
      <h2 id="bio-card-h" className="flex items-center gap-2 text-lg font-extrabold">
        <Fingerprint aria-hidden="true" className="size-5 text-primary" />{t("passkey.cardTitle")}
      </h2>
      <p className="mt-1 text-sm text-muted">{t("passkey.cardBody")}</p>
      {error ? <Alert tone="error" className="mt-3" title={t(`passkey.errors.${error}`, { defaultValue: t("passkey.errors.UNKNOWN") })} /> : null}
      {items && items.length ? (
        <ul className="mt-3 grid gap-2">
          {items.map((p) => (
            <li key={p.id} className="flex items-center gap-3 rounded-md border border-line bg-paper p-3">
              <Smartphone aria-hidden="true" className="size-5 shrink-0 text-muted" />
              <span className="min-w-0 flex-1">
                <strong className="block truncate" dir="auto">{p.friendly_name || t("passkey.unnamed")}</strong>
                <span className="num block text-sm text-muted">{t("passkey.addedOn", { date: formatDate(p.created_at, lang) })}</span>
              </span>
              <Button size="sm" variant="quiet" className="text-error" loading={busy === p.id} onClick={() => void remove(p.id)} aria-label={t("passkey.removeNamed", { name: p.friendly_name || t("passkey.unnamed") })}>
                <Trash2 aria-hidden="true" />{t("passkey.remove")}
              </Button>
            </li>
          ))}
        </ul>
      ) : items ? (
        <p className="mt-3 rounded-md bg-mist p-3 text-sm">{t("passkey.none")}</p>
      ) : null}
      {supported === false ? (
        <p className="mt-3 text-sm text-muted">{t("passkey.unsupported")}</p>
      ) : (
        <Button variant="secondary" className="mt-3 w-full sm:w-auto" loading={busy === "add"} onClick={() => void add()} disabled={supported === null}>
          <Plus aria-hidden="true" />{t("passkey.addDevice")}
        </Button>
      )}
      <p className="mt-3 text-xs text-muted">{t("passkey.sharedWarning")}</p>
    </section>
  );
}
