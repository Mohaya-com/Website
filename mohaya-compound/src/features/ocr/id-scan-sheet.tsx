import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, ImageUp, Keyboard, RotateCcw, ScanLine, ShieldAlert, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Alert } from "@/components/ui/alert";
import { cn } from "@/lib/utils";
import { parseIdText, type ParsedId } from "./parse";
import { preloadOcr, recognize } from "./engine";
import { refineText } from "./refine";

export interface ScannedDetails {
  name: string;
  idNumber: string;
  expiry: string;
}

type Phase = "camera" | "reading" | "review" | "failed";

/** ID-1 card ratio (85.6 × 54 mm). */
const CARD_RATIO = 85.6 / 54;

function toCanvas(src: CanvasImageSource, sw: number, sh: number, crop: boolean): HTMLCanvasElement {
  // Crop the centre frame (matches the on-screen guide) and convert to grayscale for better OCR.
  let sx = 0, sy = 0, w = sw, h = sh;
  if (crop) {
    w = Math.min(sw * 0.9, sh * 0.9 * CARD_RATIO);
    h = w / CARD_RATIO;
    sx = (sw - w) / 2;
    sy = (sh - h) / 2;
  }
  const scale = Math.min(1, 1600 / w);
  const c = document.createElement("canvas");
  c.width = Math.round(w * scale);
  c.height = Math.round(h * scale);
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.filter = "grayscale(1) contrast(1.25)";
  ctx.drawImage(src, sx, sy, w, h, 0, 0, c.width, c.height);
  return c;
}

function wipe(c: HTMLCanvasElement | null) {
  if (!c) return;
  c.getContext("2d")?.clearRect(0, 0, c.width, c.height);
  c.width = 0;
  c.height = 0;
}

export function IdScanSheet({ onClose, onUse }: { onClose: () => void; onUse: (d: ScannedDetails) => void }) {
  const { t } = useTranslation();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<Phase>("camera");
  const [cameraError, setCameraError] = useState(false);
  const [parsed, setParsed] = useState<ParsedId | null>(null);
  const [form, setForm] = useState<ScannedDetails>({ name: "", idNumber: "", expiry: "" });

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError(false);
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("no camera");
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
    } catch {
      setCameraError(true);
    }
  }, []);

  useEffect(() => {
    preloadOcr();
    void startCamera();
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      stopCamera();
    };
  }, [startCamera, stopCamera, onClose]);

  async function run(canvas: HTMLCanvasElement) {
    stopCamera();
    setPhase("reading");
    try {
      const ocr = await recognize(canvas);
      let text = ocr.text;
      try {
        if (ocr.lines.length) text = refineText(canvas, ocr.lines);
      } catch {
        // keep Tesseract's own text if the digit pass fails
      }
      const p = parseIdText(text);
      setParsed(p);
      setForm({ name: p.name.value, idNumber: p.idNumber.value, expiry: p.expiry.value });
      setPhase(p.name.value || p.idNumber.value || p.expiry.value ? "review" : "failed");
    } catch {
      setPhase("failed");
    } finally {
      wipe(canvas); // the image is never kept or uploaded
    }
  }

  function capture() {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    void run(toCanvas(v, v.videoWidth, v.videoHeight, true));
  }

  async function fromFile(file: File | undefined) {
    if (fileRef.current) fileRef.current.value = "";
    if (!file) return;
    const bmp = await createImageBitmap(file).catch(() => null);
    if (!bmp) return setPhase("failed");
    const c = toCanvas(bmp, bmp.width, bmp.height, false);
    bmp.close();
    void run(c);
  }

  function retake() {
    setParsed(null);
    setPhase("camera");
    void startCamera();
  }

  const low = (k: keyof ParsedId) => parsed && k !== "synthetic" && (parsed[k] as { confidence: string }).confidence !== "high";

  return (
    <div className="fixed inset-0 z-[60] grid place-items-end bg-ink/50 sm:place-items-center" onClick={onClose}>
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="scan-h" onClick={(e) => e.stopPropagation()}
        className="pb-safe max-h-[100dvh] w-full max-w-lg overflow-y-auto rounded-t-lg bg-ivory p-4 outline-none sm:rounded-lg sm:p-5">
        <div className="flex items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-md bg-sage text-primary"><ScanLine aria-hidden="true" className="size-5" /></span>
          <h2 id="scan-h" className="flex-1 self-center text-lg font-extrabold">{phase === "review" ? t("ocr.reviewTitle") : t("ocr.title")}</h2>
          <button type="button" onClick={onClose} aria-label={t("pwa.close")} className="-me-2 -mt-1 grid size-11 place-items-center rounded-full hover:bg-mist">
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>

        <p className="mt-3 flex gap-2 rounded-sm bg-warning-soft px-3 py-2 text-xs font-bold leading-relaxed text-[#7a5416]">
          <ShieldAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {t("ocr.syntheticOnly")}
        </p>

        {phase === "camera" || phase === "reading" ? (
          <div className="mt-3 grid gap-3">
            <div className="relative aspect-[4/3] overflow-hidden rounded-md bg-ink">
              {!cameraError ? <video ref={videoRef} playsInline muted className="size-full object-cover" aria-hidden="true" /> : null}
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid place-items-center">
                <div className="aspect-[85.6/54] w-[90%] rounded-md border-[3px] border-white/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
              </div>
              {phase === "reading" ? (
                <div role="status" className="absolute inset-0 grid place-items-center bg-ink/60 text-sm font-bold text-white">
                  <span className="flex items-center gap-2"><span className="size-4 animate-spin rounded-full border-2 border-white border-t-transparent" />{t("ocr.reading")}</span>
                </div>
              ) : null}
              {cameraError && phase === "camera" ? (
                <p className="absolute inset-x-4 top-1/2 -translate-y-1/2 text-center text-sm font-bold text-white">{t("ocr.cameraError")}</p>
              ) : null}
            </div>
            <p className="text-sm text-muted">{t("ocr.hint")}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="lg" className="flex-1" onClick={capture} disabled={cameraError || phase === "reading"}>
                <Camera aria-hidden="true" />{t("ocr.capture")}
              </Button>
              <Button size="lg" variant="light" onClick={() => fileRef.current?.click()} disabled={phase === "reading"}>
                <ImageUp aria-hidden="true" />{t("ocr.choosePhoto")}
              </Button>
              <input ref={fileRef} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1}
                aria-label={t("ocr.choosePhoto")} onChange={(e) => void fromFile(e.target.files?.[0])} />
            </div>
            <Button variant="quiet" onClick={onClose}><Keyboard aria-hidden="true" />{t("ocr.manual")}</Button>
          </div>
        ) : null}

        {phase === "failed" ? (
          <div className="mt-3 grid gap-3">
            <Alert tone="error" title={t("ocr.failed")} />
            <div className="flex flex-wrap gap-2">
              <Button size="lg" className="flex-1" onClick={retake}><RotateCcw aria-hidden="true" />{t("ocr.retake")}</Button>
              <Button size="lg" variant="light" onClick={onClose}><Keyboard aria-hidden="true" />{t("ocr.manual")}</Button>
            </div>
          </div>
        ) : null}

        {phase === "review" ? (
          <form className="mt-3 grid gap-4" onSubmit={(e) => { e.preventDefault(); onUse(form); }}>
            <p className="text-sm leading-relaxed">{t("ocr.reviewBody")}</p>
            {(["name", "idNumber", "expiry"] as const).map((k) => (
              <Field key={k} label={t(`ocr.fields.${k}`)} hint={low(k) ? t("ocr.lowConfidence") : undefined}>
                {({ id, describedBy }) => (
                  <Input id={id} aria-describedby={describedBy} value={form[k]}
                    type={k === "expiry" ? "date" : "text"}
                    inputMode={k === "idNumber" ? "numeric" : undefined}
                    dir={k === "name" ? undefined : "ltr"}
                    autoComplete="off"
                    className={cn(k !== "name" && "num text-start", low(k) && "border-warning bg-warning-soft/40")}
                    onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))} />
                )}
              </Field>
            ))}
            <ul className="grid gap-1 text-xs text-muted">
              <li>✓ {t("ocr.discarded")}</li>
              <li>• {t("ocr.notVerification")}</li>
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="lg" className="flex-1">{t("ocr.useDetails")}</Button>
              <Button type="button" size="lg" variant="light" onClick={retake}><RotateCcw aria-hidden="true" />{t("ocr.retake")}</Button>
            </div>
          </form>
        ) : null}
      </div>
    </div>
  );
}
