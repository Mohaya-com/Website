import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Camera, CameraOff, CheckCircle2, CircleAlert, Clock, DoorOpen, Send, ShieldCheck, UserPlus } from "lucide-react";
import { AppShell } from "@/layouts/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { useSession } from "@/features/auth/session";
import { useAsync } from "@/hooks/use-async";
import { useLanguage } from "@/hooks/use-language";
import { formatDateTime, formatTime } from "@/lib/datetime";
import { toLatinDigits } from "@/lib/digits";
import { cn } from "@/lib/utils";
import {
  admitGateRequest, checkInWithPass, extractToken, fetchGateRequests, requestGateApproval, validatePass,
  VisitorError, type GateRequest, type ValidatedPass,
} from "@/features/visitors/api";
import { VillaContactCard } from "@/features/visitors/villa-contact";

type View = "scan" | "result" | "done" | "request";

function Scanner({ onToken }: { onToken: (token: string) => void }) {
  const { t } = useTranslation();
  const video = useRef<HTMLVideoElement>(null);
  const controls = useRef<{ stop: () => void } | null>(null);
  const [on, setOn] = useState(false);
  const [error, setError] = useState(false);

  async function start() {
    setError(false);
    try {
      const { BrowserQRCodeReader } = await import("@zxing/browser");
      const reader = new BrowserQRCodeReader(undefined, { delayBetweenScanAttempts: 150 });
      setOn(true);
      controls.current = await reader.decodeFromConstraints(
        { video: { facingMode: "environment" } }, video.current!,
        (result) => {
          const token = result ? extractToken(result.getText()) : null;
          if (token) {
            controls.current?.stop();
            setOn(false);
            if ("vibrate" in navigator) navigator.vibrate(60);
            onToken(token);
          }
        });
    } catch {
      setOn(false);
      setError(true);
    }
  }
  function stop() {
    controls.current?.stop();
    setOn(false);
  }
  // Start scanning as soon as the screen opens; the button stays for retry after an error or stop.
  useEffect(() => {
    void start();
    return () => controls.current?.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="grid gap-3">
      <div className={cn("relative grid aspect-square w-full max-w-[420px] place-items-center justify-self-center overflow-hidden rounded-lg bg-forest", !on && "aspect-[4/3]")}>
        <video ref={video} muted playsInline className={cn("absolute inset-0 size-full object-cover", !on && "hidden")} />
        {on ? (
          <span aria-hidden="true" className="relative size-3/5 rounded-lg border-4 border-white/80 shadow-[0_0_0_9999px_rgba(16,47,41,0.35)]" />
        ) : (
          <Button size="xl" variant="light" onClick={start} className="relative">
            <Camera aria-hidden="true" />{t("visitorEntry.cameraStart")}
          </Button>
        )}
      </div>
      <p className="text-center text-sm text-muted">{t("visitorEntry.cameraHint")}</p>
      {on ? <Button variant="quiet" onClick={stop}><CameraOff aria-hidden="true" />{t("visitorEntry.cameraStop")}</Button> : null}
      {error ? <Alert tone="warning" title={t("visitorEntry.cameraError")} /> : null}
    </div>
  );
}

function RequestRow({ r, onAdmit }: { r: GateRequest; onAdmit: () => Promise<void> }) {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  const [busy, setBusy] = useState(false);
  return (
    <li className="flex flex-wrap items-center gap-3 rounded-md border border-line bg-ivory p-3 sm:flex-nowrap">
      <div className="min-w-0 flex-1 basis-40">
        <strong className="block truncate">{r.visitor_name}</strong>
        <span className="num text-xs text-muted">{t("resident.villaLabel", { villa: r.villa_number })} • {formatTime(r.created_at, lang)}</span>
      </div>
      {r.status === "active" ? (
        <>
          <Badge tone="success">{t("visitorEntry.approvedReady")}</Badge>
          <Button size="md" loading={busy} onClick={async () => { setBusy(true); try { await onAdmit(); } finally { setBusy(false); } }}>
            <DoorOpen aria-hidden="true" className="rtl:-scale-x-100" />{t("visitorEntry.admit")}
          </Button>
        </>
      ) : r.status === "declined" ? (
        <Badge tone="error">{t("visitorEntry.declinedLabel")}</Badge>
      ) : (
        <Badge tone="warning"><Clock aria-hidden="true" className="size-3" />{t("visitorEntry.waiting")}</Badge>
      )}
    </li>
  );
}

export default function VisitorEntryPage() {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  const { membership } = useSession();
  const compoundId = membership?.compound_id ?? "";
  const [view, setView] = useState<View>("scan");
  const [manual, setManual] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [check, setCheck] = useState<ValidatedPass | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ name: string; villa: string } | null>(null);
  const requestId = useRef(crypto.randomUUID());

  const requests = useAsync(() => fetchGateRequests(compoundId), [compoundId]);
  useEffect(() => {
    const h = setInterval(() => void requests.reload(), 10_000);
    return () => clearInterval(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compoundId]);

  async function validate(tok: string) {
    setToken(tok);
    setBusy(true);
    setError(null);
    try {
      setCheck(await validatePass(compoundId, tok));
      setView("result");
    } catch {
      setError(t("auth.errors.NETWORK"));
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      const r = await checkInWithPass(compoundId, token, requestId.current);
      setDone({ name: r.visitor_name, villa: r.villa_number });
      setView("done");
    } catch (e) {
      const code = e instanceof VisitorError ? e.message : "UNKNOWN";
      setError(t(`visitorEntry.errors.${code}`, { defaultValue: t("visitorEntry.errors.UNKNOWN") }));
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setView("scan");
    setManual("");
    setToken(null);
    setCheck(null);
    setError(null);
    setDone(null);
    requestId.current = crypto.randomUUID();
  }

  // walk-in approval request
  const [reqVilla, setReqVilla] = useState("");
  const [reqName, setReqName] = useState("");
  const [reqError, setReqError] = useState<string | null>(null);
  async function sendRequest(e: React.FormEvent) {
    e.preventDefault();
    if (reqName.trim().length < 2 || !reqVilla.trim()) return setReqError(t("common.required"));
    setBusy(true);
    setReqError(null);
    try {
      await requestGateApproval(compoundId, toLatinDigits(reqVilla).trim(), reqName.trim());
      setReqVilla("");
      setReqName("");
      setView("scan");
      void requests.reload();
    } catch (err) {
      const code = err instanceof VisitorError ? err.message : "UNKNOWN";
      setReqError(t(`visitorEntry.errors.${code}`, { defaultValue: t("visitorEntry.errors.UNKNOWN") }));
    } finally {
      setBusy(false);
    }
  }

  const inv = check?.invitation;
  const ok = check?.result === "valid";
  const open = (requests.data ?? []).filter((r) => r.status !== "used");

  return (
    <AppShell role="SECURITY_GUARD" title={t("visitorEntry.title")}>
      <div className="mx-auto grid w-full max-w-[640px] grid-cols-1 gap-5">
        {view === "scan" ? (
          <section aria-labelledby="scan-h" className="grid min-w-0 gap-4">
            <h2 id="scan-h" className="text-xl font-extrabold">{t("visitorEntry.scanTitle")}</h2>
            <Scanner onToken={validate} />
            <form
              className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end"
              onSubmit={(e) => { e.preventDefault(); const tok = extractToken(manual); if (tok) void validate(tok); else setError(t("visitorEntry.result.not_found")); }}
            >
              <Field label={t("visitorEntry.manualLabel")}>
                {({ id }) => <Input id={id} value={manual} onChange={(e) => setManual(e.target.value)} dir="ltr" autoComplete="off" className="text-start" />}
              </Field>
              <Button type="submit" size="lg" variant="secondary" loading={busy}>{t("visitorEntry.check")}</Button>
            </form>
            {error ? <Alert tone="error" title={error} /> : null}
            <Button size="lg" variant="light" onClick={() => setView("request")}><UserPlus aria-hidden="true" />{t("visitorEntry.noInvite")}</Button>
          </section>
        ) : null}

        {view === "result" && check ? (
          <section aria-live="polite" className={cn("grid gap-4 rounded-lg border p-5", ok ? "border-[#a9d6c6] bg-[#eef8f4]" : "border-[#ecc7c3] bg-error-soft/60")}>
            <div className="flex items-center gap-3">
              {ok ? <ShieldCheck aria-hidden="true" className="size-10 text-success" /> : <CircleAlert aria-hidden="true" className="size-10 text-error" />}
              <h2 className="text-2xl font-extrabold">{t(`visitorEntry.result.${check.result}`)}</h2>
            </div>
            {inv ? (
              <dl className="grid gap-1">
                <dt className="sr-only">{t("pass.visitor")}</dt><dd className="text-xl font-bold">{inv.visitor_name}</dd>
                <dt className="sr-only">{t("pass.villa")}</dt><dd className="num text-lg">{t("resident.villaLabel", { villa: inv.villa_number })}</dd>
                <dt className="sr-only">{t("pass.when")}</dt>
                <dd className="num text-sm text-muted">
                  {check.result === "not_yet" ? t("visitorEntry.validFrom", { time: formatDateTime(inv.valid_from, lang) }) : t("visitorEntry.validUntil", { time: formatDateTime(inv.valid_until, lang) })}
                </dd>
              </dl>
            ) : null}
            {ok ? <p className="rounded-sm bg-ivory px-3 py-2 text-sm">{t("visitorEntry.verifyNote")}</p> : null}
            {error ? <Alert tone="error" title={error} /> : null}
            <div className="grid gap-2 sm:grid-cols-2">
              {ok ? <Button size="xl" onClick={confirm} loading={busy} className="sm:col-span-2"><DoorOpen aria-hidden="true" className="rtl:-scale-x-100" />{t("visitorEntry.confirm")}</Button> : null}
              <Button size="lg" variant={ok ? "quiet" : "primary"} onClick={reset} className="sm:col-span-2">{t("visitorEntry.scanAnother")}</Button>
            </div>
          </section>
        ) : null}

        {view === "done" && done ? (
          <section aria-live="polite" className="grid justify-items-center gap-3 rounded-lg border border-line bg-ivory p-6 text-center">
            <CheckCircle2 aria-hidden="true" className="size-16 text-success" strokeWidth={1.5} />
            <h2 className="text-xl font-extrabold">{t("visitorEntry.checkedIn", { name: done.name, villa: done.villa })}</h2>
            <p className="text-sm text-muted">{t("delivery.notified")}</p>
            <Button size="lg" onClick={reset} className="w-full">{t("visitorEntry.scanAnother")}</Button>
          </section>
        ) : null}

        {view === "request" ? (
          <form onSubmit={sendRequest} noValidate className="grid gap-4 rounded-lg border border-line bg-ivory p-4 sm:p-6">
            <div>
              <h2 className="text-xl font-extrabold">{t("visitorEntry.requestTitle")}</h2>
              <p className="text-sm text-muted">{t("visitorEntry.requestBody")}</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
              <Field label={t("visitorEntry.villa")} required>
                {({ id }) => <Input id={id} value={reqVilla} onChange={(e) => setReqVilla(e.target.value)} inputMode="numeric" autoComplete="off" className="num text-center text-xl font-bold" />}
              </Field>
              <Field label={t("visitorEntry.visitorName")} required>
                {({ id }) => <Input id={id} value={reqName} onChange={(e) => setReqName(e.target.value)} autoComplete="off" />}
              </Field>
            </div>
            <div aria-live="polite"><VillaContactCard compoundId={compoundId} villa={toLatinDigits(reqVilla).trim().toUpperCase()} /></div>
            {reqError ? <Alert tone="error" title={reqError} /> : null}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="lg" loading={busy} className="flex-1"><Send aria-hidden="true" className="rtl:-scale-x-100" />{t("visitorEntry.send")}</Button>
              <Button type="button" size="lg" variant="quiet" onClick={() => setView("scan")}>{t("delivery.back")}</Button>
            </div>
          </form>
        ) : null}

        {open.length > 0 ? (
          <section aria-labelledby="wait-h" className="grid gap-2">
            <h2 id="wait-h" className="text-sm font-bold text-muted">{t("visitorEntry.waitingTitle")}</h2>
            <ul className="grid gap-2">
              {open.map((r) => (
                <RequestRow key={r.id} r={r} onAdmit={async () => {
                  const res = await admitGateRequest(compoundId, r.id, crypto.randomUUID());
                  setDone({ name: res.visitor_name, villa: res.villa_number });
                  setView("done");
                  void requests.reload();
                }} />
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </AppShell>
  );
}
