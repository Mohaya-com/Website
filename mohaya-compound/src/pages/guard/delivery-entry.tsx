import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { ArrowRight, BellRing, CheckCircle2, Home, IdCard, Package, ScanLine, Search, UserPlus } from "lucide-react";
import { VillaContactCard } from "@/features/visitors/villa-contact";
import { fetchVillaContact } from "@/features/visitors/api";
import { AppShell } from "@/layouts/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { useSession } from "@/features/auth/session";
import { useAsync } from "@/hooks/use-async";
import { useLanguage } from "@/hooks/use-language";
import { formatDate, formatTime } from "@/lib/datetime";
import { normalizeSaudiMobile, toLatinDigits } from "@/lib/digits";
import { cn } from "@/lib/utils";
import { IdScanSheet } from "@/features/ocr/id-scan-sheet";
import {
  checkInDelivery, DeliveryError, fetchIdentityCaptureEnabled, fetchVillaDirectory, lookupWorkerByIdentity,
  registerDeliveryWorker, searchDeliveryWorkers, type CheckInResult, type WorkerMatch,
} from "@/features/deliveries/api";

type Step = "worker" | "new" | "villa" | "done";

function StepsBar({ step }: { step: Step }) {
  const { t } = useTranslation();
  const idx = step === "worker" || step === "new" ? 0 : step === "villa" ? 1 : 2;
  const labels = [t("delivery.steps.worker"), t("delivery.steps.villa"), t("delivery.steps.done")];
  return (
    <ol aria-label={t("delivery.steps.label")} className="grid grid-cols-3 gap-2">
      {labels.map((l, i) => (
        <li key={l} aria-current={i === idx ? "step" : undefined} className="grid gap-1.5">
          <span className={cn("h-1.5 rounded-full", i <= idx ? "bg-secondary" : "bg-line")} />
          <span className={cn("text-xs", i === idx ? "font-bold text-ink" : "text-muted")}>{l}</span>
        </li>
      ))}
    </ol>
  );
}

function isExpired(date: string | null) {
  return Boolean(date && date < new Date().toISOString().slice(0, 10));
}

function WorkerCard({ w, onSelect }: { w: WorkerMatch; onSelect: () => void }) {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        disabled={w.inside}
        className="flex w-full items-center gap-3 rounded-md border border-line bg-ivory p-3 text-start transition-colors hover:border-[#9eaa91] disabled:cursor-not-allowed disabled:opacity-60 min-h-[72px]"
      >
        <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-full bg-sage text-lg font-bold text-primary">
          {w.full_name.trim().charAt(0)}
        </span>
        <span className="min-w-0 flex-1">
          <strong className="block truncate">{w.full_name}</strong>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
            {w.id_last4 ? <span className="num">{t("delivery.idMasked", { last4: w.id_last4 })}</span> : null}
            <span>{w.last_visit_at && w.last_villa ? t("delivery.lastVisit", { when: formatDate(w.last_visit_at, lang), villa: w.last_villa }) : t("delivery.firstVisit")}</span>
          </span>
          <span className="mt-1 flex flex-wrap gap-1.5">
            {w.inside ? <Badge tone="warning">{t("delivery.insideNow")}</Badge> : null}
            {isExpired(w.id_expiry) ? <Badge tone="error">{t("delivery.expired")}</Badge> : null}
          </span>
        </span>
        {!w.inside ? <ArrowRight aria-hidden="true" className="size-5 shrink-0 text-muted rtl:-scale-x-100" /> : null}
      </button>
    </li>
  );
}

export default function DeliveryEntryPage() {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  const { membership } = useSession();
  const compoundId = membership?.compound_id ?? "";

  const [step, setStep] = useState<Step>("worker");
  const [query, setQuery] = useState("");
  const [worker, setWorker] = useState<WorkerMatch | null>(null);
  const [result, setResult] = useState<CheckInResult | null>(null);
  // true = WhatsApp chat with the owner was opened automatically; false = the browser blocked it.
  const [waAuto, setWaAuto] = useState<boolean | null>(null);

  const captureQ = useAsync(() => fetchIdentityCaptureEnabled(compoundId), [compoundId]);
  const captureEnabled = captureQ.data === true;

  // ----- step 1: find worker -----
  const latinQuery = toLatinDigits(query).trim();
  const isIdQuery = /^\d{10}$/.test(latinQuery);
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const h = setTimeout(() => setDebounced(isIdQuery ? "" : latinQuery), 250);
    return () => clearTimeout(h);
  }, [latinQuery, isIdQuery]);
  const listQ = useAsync(() => searchDeliveryWorkers(compoundId, debounced), [compoundId, debounced]);
  const [idMatch, setIdMatch] = useState<{ q: string; worker: WorkerMatch | null } | null>(null);

  // A full 10-digit ID is looked up automatically (no button press needed).
  useEffect(() => {
    if (!isIdQuery || !compoundId) return;
    let alive = true;
    const q = latinQuery;
    const h = setTimeout(() => {
      lookupWorkerByIdentity(compoundId, q)
        .then((w) => { if (alive) setIdMatch({ q, worker: w }); })
        .catch(() => { if (alive) setIdMatch({ q, worker: null }); });
    }, 300);
    return () => { alive = false; clearTimeout(h); };
  }, [isIdQuery, latinQuery, compoundId]);

  function choose(w: WorkerMatch) {
    setKnown(null);
    setWorker(w);
    setStep("villa");
  }

  // ----- new worker -----
  const [newName, setNewName] = useState("");
  const [newId, setNewId] = useState("");
  const [newExpiry, setNewExpiry] = useState("");
  const [newMobile, setNewMobile] = useState("");
  const [newErrors, setNewErrors] = useState<{ name?: string; id?: string; mobile?: string; server?: string }>({});
  const [newBusy, setNewBusy] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  // Scan opened automatically on arrival: a read card goes to lookup, a cancelled scan goes to manual entry.
  const [scanAuto, setScanAuto] = useState(false);
  const autoOpened = useRef(false);
  const [known, setKnown] = useState<WorkerMatch | null>(null);
  const [scanBusy, setScanBusy] = useState(false);

  useEffect(() => {
    if (captureEnabled && step === "worker" && !autoOpened.current) {
      autoOpened.current = true;
      setScanAuto(true);
      setScanOpen(true);
    }
  }, [captureEnabled, step]);

  /** Returns the existing worker for this ID, or null. Lookup errors fall back to "not found". */
  async function findExisting(nationalId: string): Promise<WorkerMatch | null> {
    try {
      return await lookupWorkerByIdentity(compoundId, nationalId);
    } catch {
      return null;
    }
  }

  async function applyScan(d: { name: string; idNumber: string; expiry: string }) {
    setScanOpen(false);
    if (d.name) setNewName(d.name);
    setNewId(d.idNumber);
    setNewExpiry(d.expiry);
    if (!scanAuto && step === "new") {
      setScanBusy(true);
      const w = d.idNumber ? await findExisting(d.idNumber) : null;
      setScanBusy(false);
      if (w) setKnown(w);
      return;
    }
    setScanAuto(false);
    setScanBusy(true);
    const w = d.idNumber ? await findExisting(d.idNumber) : null;
    setScanBusy(false);
    if (w) setKnown(w);
    else setStep("new");
  }

  function scanCancelled() {
    setScanOpen(false);
    if (scanAuto) {
      setScanAuto(false);
      setStep("new");
    }
  }

  // Typing a full ID in the new-worker form checks the database and shows the existing record.
  const newIdLatin = toLatinDigits(newId).replace(/\s/g, "");
  const [newIdChecking, setNewIdChecking] = useState(false);
  useEffect(() => {
    if (step !== "new" || !/^\d{10}$/.test(newIdLatin) || !compoundId) return;
    let alive = true;
    setNewIdChecking(true);
    const h = setTimeout(() => {
      findExisting(newIdLatin)
        .then((w) => { if (alive && w) setKnown(w); })
        .finally(() => { if (alive) setNewIdChecking(false); });
    }, 300);
    return () => { alive = false; clearTimeout(h); setNewIdChecking(false); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, newIdLatin, compoundId]);

  async function submitNew(e: React.FormEvent) {
    e.preventDefault();
    const errs: typeof newErrors = {};
    const id = captureEnabled ? toLatinDigits(newId).replace(/\s/g, "") : "";
    // With identity capture on, the ID number is the one required field and the name is optional.
    if (captureEnabled) {
      if (!id) errs.id = t("delivery.errors.nationalIdRequired");
      else if (!/^\d{10}$/.test(id)) errs.id = t("delivery.errors.nationalIdInvalid");
    }
    if (newName.trim().length < 3) errs.name = t("delivery.errors.nameTooShort");
    const mobile = newMobile.trim() ? normalizeSaudiMobile(newMobile) : null;
    if (newMobile.trim() && !mobile) errs.mobile = t("delivery.errors.mobileInvalid");
    setNewErrors(errs);
    if (errs.name || errs.id || errs.mobile) return;
    setNewBusy(true);
    if (id) {
      const existing = await findExisting(id);
      if (existing) {
        setNewBusy(false);
        setKnown(existing);
        return;
      }
    }
    try {
      const w = await registerDeliveryWorker(compoundId, { fullName: newName.trim(), nationalId: id || undefined, idExpiry: newExpiry || undefined, mobile: mobile ?? undefined });
      choose(w);
    } catch (err) {
      const code = err instanceof DeliveryError ? err.message : "UNKNOWN";
      setNewErrors({ server: t(`delivery.errors.${code}`, { defaultValue: t("delivery.errors.UNKNOWN") }) });
    } finally {
      setNewBusy(false);
    }
  }

  // ----- step 2: villa -----
  const villasQ = useAsync(() => fetchVillaDirectory(compoundId), [compoundId]);
  const [villa, setVilla] = useState("");
  const villaInput = useRef<HTMLInputElement>(null);
  const villaNorm = toLatinDigits(villa).trim().toUpperCase();
  const villaInfo = useMemo(() => villasQ.data?.find((v) => v.number === villaNorm), [villasQ.data, villaNorm]);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [checkBusy, setCheckBusy] = useState(false);
  const requestId = useRef<string>(crypto.randomUUID());

  useEffect(() => {
    if (step === "villa") villaInput.current?.focus();
  }, [step]);

  function waMessage(res: CheckInResult, name: string) {
    return t("delivery.whatsappMessage", {
      villa: res.villa_number,
      name,
      time: formatTime(res.checked_in_at, lang),
      url: `${window.location.origin}/resident/deliveries`,
    });
  }

  async function submitCheckIn(e: React.FormEvent) {
    e.preventDefault();
    if (!worker || !villaInfo) return;
    setCheckBusy(true);
    setCheckError(null);
    try {
      const [res, contact] = await Promise.all([
        checkInDelivery(compoundId, worker.id, villaNorm, requestId.current),
        fetchVillaContact(compoundId, villaNorm).catch(() => null),
      ]);
      setResult(res);
      setStep("done");
      // Open WhatsApp with the owner straight away (free wa.me link; the guard presses send).
      // This runs right after the guard's tap; if the browser still blocks it, the buttons on the done screen remain.
      const owner = contact?.residents.find((r) => r.is_primary && r.mobile && /^\+9665\d{8}$/.test(r.mobile))
        ?? contact?.residents.find((r) => r.mobile && /^\+9665\d{8}$/.test(r.mobile));
      if (owner?.mobile) {
        const text = waMessage(res, worker.full_name);
        // No "noopener" feature here: it makes window.open return null, and we need null to detect a blocked popup.
        const w = window.open(`https://wa.me/${owner.mobile.slice(1)}?text=${encodeURIComponent(text)}`, "_blank");
        if (w) w.opener = null;
        setWaAuto(Boolean(w));
      } else {
        setWaAuto(null);
      }
    } catch (err) {
      const code = err instanceof DeliveryError ? err.message : "UNKNOWN";
      setCheckError(t(`delivery.errors.${code}`, { defaultValue: t("delivery.errors.UNKNOWN") }));
    } finally {
      setCheckBusy(false);
    }
  }

  function reset() {
    setStep("worker");
    setQuery("");
    setWorker(null);
    setVilla("");
    setResult(null);
    setWaAuto(null);
    setIdMatch(null);
    setNewName("");
    setNewId("");
    setNewExpiry("");
    setNewErrors({});
    requestId.current = crypto.randomUUID();
    void listQ.reload();
  }

  const workers = listQ.data ?? [];

  return (
    <AppShell role="SECURITY_GUARD" title={t("delivery.title")}>
      <div className="mx-auto grid w-full max-w-[640px] grid-cols-1 gap-5">
        <StepsBar step={step} />

        {scanBusy ? <div role="status" aria-label={t("common.loading")} className="h-[72px] animate-pulse rounded-md bg-mist" /> : null}

        {known ? (
          <section aria-labelledby="known-h" aria-live="polite" className="grid gap-3 rounded-lg border border-line bg-ivory p-4 sm:p-6">
            <Alert tone="info" title={t("delivery.alreadyRegistered")} />
            <h2 id="known-h" className="sr-only">{t("delivery.alreadyRegistered")}</h2>
            <ul className="grid gap-2"><WorkerCard w={known} onSelect={() => choose(known)} /></ul>
            <div className="flex flex-wrap gap-2">
              <Button size="lg" className="flex-1" disabled={known.inside} onClick={() => choose(known)}>{t("delivery.continue")}</Button>
              <Button size="lg" variant="quiet" onClick={() => { setKnown(null); setStep("worker"); }}>{t("delivery.back")}</Button>
            </div>
          </section>
        ) : null}

        {step === "worker" && !known ? (
          <section aria-labelledby="find-h" className="grid min-w-0 gap-4">
            {captureEnabled ? (
              <Button size="xl" onClick={() => { setScanAuto(true); setScanOpen(true); }}>
                <ScanLine aria-hidden="true" />{t("ocr.scan")}
              </Button>
            ) : null}
            <h2 id="find-h" className="text-xl font-extrabold">{t("delivery.searchLabel")}</h2>
            <div className="relative">
              <Search aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 size-5 -translate-y-1/2 text-muted" />
              <Input
                type="search"
                aria-label={t("delivery.searchLabel")}
                aria-describedby="find-hint"
                placeholder={t("delivery.searchPlaceholder")}
                value={query}
                onChange={(e) => { setQuery(e.target.value); setIdMatch(null); }}
                className="min-h-14 ps-11 text-lg"
                autoComplete="off"
                enterKeyHint="search"
              />
            </div>
            <p id="find-hint" className="-mt-2 text-xs text-muted">{t("delivery.searchHint")}</p>

            {isIdQuery ? (
              idMatch?.q === latinQuery ? (
                idMatch.worker ? (
                  <ul className="grid gap-2"><WorkerCard w={idMatch.worker} onSelect={() => choose(idMatch.worker!)} /></ul>
                ) : (
                  <p className="rounded-md bg-mist p-3 text-sm">{t("delivery.idNotFound")}</p>
                )
              ) : (
                <div role="status" aria-label={t("delivery.idChecking")} className="flex min-h-[72px] items-center gap-3 rounded-md bg-mist p-3 text-sm">
                  <IdCard aria-hidden="true" className="size-5 shrink-0 animate-pulse text-muted" />
                  {t("delivery.idChecking")}
                </div>
              )
            ) : (
              <div className="grid gap-2">
                <h3 className="text-sm font-bold text-muted">{debounced ? t("delivery.results") : t("delivery.recent")}</h3>
                {listQ.loading && !listQ.data ? (
                  <div role="status" aria-label={t("common.loading")} className="grid gap-2">
                    <div className="h-[72px] animate-pulse rounded-md bg-mist" />
                    <div className="h-[72px] animate-pulse rounded-md bg-mist" />
                  </div>
                ) : workers.length === 0 ? (
                  <p className="rounded-md bg-mist p-3 text-sm">{t("delivery.noResults")}</p>
                ) : (
                  <ul className="grid gap-2">
                    {workers.map((w) => <WorkerCard key={w.id} w={w} onSelect={() => choose(w)} />)}
                  </ul>
                )}
              </div>
            )}

            <Button size="lg" variant="light" onClick={() => { setNewName(isIdQuery ? "" : query.trim()); setNewId(isIdQuery ? latinQuery : ""); setStep("new"); }}>
              <UserPlus aria-hidden="true" />
              {t("delivery.newWorker")}
            </Button>
          </section>
        ) : null}

        {step === "new" && !known ? (
          <form onSubmit={submitNew} noValidate aria-labelledby="new-h" className="grid min-w-0 gap-4 rounded-lg border border-line bg-ivory p-4 sm:p-6">
            <h2 id="new-h" className="text-xl font-extrabold">{t("delivery.newWorkerTitle")}</h2>
            <p className="rounded-sm bg-warning-soft px-3 py-2 text-xs font-bold text-[#7a5416]">{t("delivery.syntheticOnly")}</p>
            {captureEnabled ? (
              <>
                <Field label={t("delivery.nationalId")} hint={newIdChecking ? t("delivery.idChecking") : t("delivery.nationalIdHintRequired")} error={newErrors.id} required>
                  {({ id, describedBy, invalid }) => (
                    <Input id={id} aria-describedby={describedBy} aria-invalid={invalid} value={newId} onChange={(e) => setNewId(e.target.value)} inputMode="numeric" autoComplete="off" dir="ltr" className="num text-start" autoFocus />
                  )}
                </Field>
                <Button type="button" size="lg" variant="light" onClick={() => setScanOpen(true)}>
                  <ScanLine aria-hidden="true" />
                  {t("ocr.scanSynthetic")}
                </Button>
                <Field label={t("delivery.fullName")} error={newErrors.name} required>
                  {({ id, describedBy, invalid }) => (
                    <Input id={id} aria-describedby={describedBy} aria-invalid={invalid} value={newName} onChange={(e) => setNewName(e.target.value)} autoComplete="off" />
                  )}
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={t("delivery.idExpiry")} hint={t("delivery.idExpiryHint")}>
                    {({ id, describedBy }) => (
                      <Input id={id} aria-describedby={describedBy} type="date" value={newExpiry} onChange={(e) => setNewExpiry(e.target.value)} />
                    )}
                  </Field>
                  <Field label={t("delivery.mobile")} hint={t("delivery.idExpiryHint")} error={newErrors.mobile}>
                    {({ id, describedBy, invalid }) => (
                      <Input id={id} aria-describedby={describedBy} aria-invalid={invalid} value={newMobile} onChange={(e) => setNewMobile(e.target.value)} type="tel" inputMode="tel" autoComplete="off" dir="ltr" placeholder="05XXXXXXXX" className="num text-start" />
                    )}
                  </Field>
                </div>
              </>
            ) : (
              <>
                <Field label={t("delivery.fullName")} error={newErrors.name} required>
                  {({ id, describedBy, invalid }) => (
                    <Input id={id} aria-describedby={describedBy} aria-invalid={invalid} value={newName} onChange={(e) => setNewName(e.target.value)} autoComplete="off" autoFocus />
                  )}
                </Field>
                <Alert tone="info" title={t("delivery.captureDisabled")} />
              </>
            )}
            {newErrors.server ? <Alert tone="error" title={newErrors.server} /> : null}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="lg" loading={newBusy} className="flex-1">{t("delivery.continue")}</Button>
              <Button type="button" size="lg" variant="quiet" onClick={() => setStep("worker")}>{t("delivery.back")}</Button>
            </div>
          </form>
        ) : null}

        {scanOpen ? (
          <IdScanSheet onClose={scanCancelled} onUse={(d) => void applyScan(d)} />
        ) : null}

        {step === "villa" && worker ? (
          <form onSubmit={submitCheckIn} noValidate aria-labelledby="villa-h" className="grid min-w-0 gap-4">
            <div className="flex items-center gap-3 rounded-md border border-line bg-ivory p-3">
              <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-full bg-sage text-lg font-bold text-primary">{worker.full_name.trim().charAt(0)}</span>
              <span className="min-w-0 flex-1">
                <strong className="block truncate">{worker.full_name}</strong>
                {worker.id_last4 ? <span className="num text-xs text-muted">{t("delivery.idMasked", { last4: worker.id_last4 })}</span> : null}
              </span>
              <Button type="button" size="sm" variant="quiet" onClick={() => setStep("worker")}>{t("delivery.change")}</Button>
            </div>

            <h2 id="villa-h" className="text-xl font-extrabold">{t("delivery.villaLabel")}</h2>
            <Field label={t("delivery.villaLabel")} hint={t("delivery.villaHint")} className="[&>label]:sr-only">
              {({ id, describedBy }) => (
                <Input
                  ref={villaInput}
                  id={id}
                  aria-describedby={describedBy}
                  value={villa}
                  onChange={(e) => { setVilla(e.target.value); setCheckError(null); }}
                  inputMode="numeric"
                  autoComplete="off"
                  enterKeyHint="go"
                  className="num min-h-20 text-center text-4xl font-extrabold tracking-wider"
                />
              )}
            </Field>

            <div aria-live="polite" className="min-h-6">
              {villaNorm && villasQ.data ? (
                villaInfo ? (
                  villaInfo.has_resident ? (
                    <p className="flex items-center gap-2 text-sm font-bold text-success"><Home aria-hidden="true" className="size-4" />{t("delivery.villaOk", { villa: villaNorm })}</p>
                  ) : (
                    <p className="text-sm font-bold text-[#7a5416]">{t("delivery.villaNoResident")}</p>
                  )
                ) : (
                  <p className="text-sm font-bold text-error">{t("delivery.villaUnknown")}</p>
                )
              ) : null}
            </div>
            {villaInfo?.has_resident ? <VillaContactCard compoundId={compoundId} villa={villaNorm} showUnknown={false} /> : null}
            {checkError ? <Alert tone="error" title={checkError} /> : null}
            <Button type="submit" size="xl" loading={checkBusy} disabled={!villaInfo}>
              <Package aria-hidden="true" />
              {t("delivery.checkIn")}
            </Button>
          </form>
        ) : null}

        {step === "done" && result && worker ? (
          <section aria-live="polite" className="grid justify-items-center gap-3 rounded-lg border border-line bg-ivory p-6 text-center">
            <CheckCircle2 aria-hidden="true" className="size-16 text-success" strokeWidth={1.5} />
            <h2 className="text-2xl font-extrabold">{t("delivery.doneTitle")}</h2>
            <p className="num text-muted">{t("delivery.doneBody", { name: worker.full_name, villa: result.villa_number, time: formatTime(result.checked_in_at, lang) })}</p>
            <p className={cn("flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-bold", result.residents_notified > 0 ? "bg-[#dcefe8] text-[#0f6450]" : "bg-warning-soft text-[#7a5416]")}>
              <BellRing aria-hidden="true" className="size-4" />
              {result.residents_notified > 0 ? t("delivery.notified") : t("delivery.notNotified")}
            </p>
            <div className="w-full text-start">
              <VillaContactCard
                compoundId={compoundId}
                villa={result.villa_number}
                showUnknown={false}
                title={waAuto ? t("delivery.whatsappOpened") : waAuto === false ? t("delivery.whatsappBlocked") : t("delivery.notifyOwnerTitle")}
                whatsappText={waMessage(result, worker.full_name)}
              />
            </div>
            <div className="mt-2 grid w-full gap-2 sm:grid-cols-2">
              <Button size="lg" onClick={reset}><Package aria-hidden="true" />{t("delivery.another")}</Button>
              <Button size="lg" variant="secondary" asChild><Link to="/guard">{t("delivery.backToGate")}</Link></Button>
            </div>
          </section>
        ) : null}
      </div>
    </AppShell>
  );
}
