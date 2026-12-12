import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Check, ImageUp, Keyboard, RotateCcw, ScanLine, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Alert } from "@/components/ui/alert";
import { cn } from "@/lib/utils";
import { parseIdText, type ParsedId } from "./parse";
import { preloadOcr, recognize, recognizeMrz } from "./engine";
import { idFromBarcodes } from "./barcode";
import { looksLikeMrz, parseMrz } from "./mrz";
import { enhance, mrzRegion } from "./preprocess";
import { refineText } from "./refine";
import { combine, hasAnything, isComplete } from "./merge";

export interface ScannedDetails {
  name: string;
  idNumber: string;
  expiry: string;
}

type Phase = "camera" | "reading" | "review" | "failed";

/** ID-1 card ratio (85.6 × 54 mm). */
const CARD_RATIO = 85.6 / 54;

function toCanvas(src: CanvasImageSource, sw: number, sh: number, crop: boolean, maxUp = 1): HTMLCanvasElement {
  // Crop the centre frame (matches the on-screen guide) and convert to grayscale for better OCR.
  let sx = 0, sy = 0, w = sw, h = sh;
  if (crop) {
    w = Math.min(sw * 0.9, sh * 0.9 * CARD_RATIO);
    h = w / CARD_RATIO;
    sx = (sw - w) / 2;
    sy = (sh - h) / 2;
  }
  // Small cards in the frame may be upscaled (up to maxUp): Arabic-Indic digits need the pixels.
  const scale = Math.min(maxUp, 1600 / w);
  const c = document.createElement("canvas");
  c.width = Math.round(w * scale);
  c.height = Math.round(h * scale);
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, sx, sy, w, h, 0, 0, c.width, c.height);
  return c;
}

/**
 * Read one image on the device, best source first: a barcode (exact), then OCR of the card, then
 * the MRZ lines if this is the card back (check digits). The canvas is wiped afterwards: nothing
 * is kept or uploaded.
 */
async function readCanvas(canvas: HTMLCanvasElement): Promise<ParsedId> {
  let mrzCanvas: HTMLCanvasElement | null = null;
  try {
    const barcodeId = await idFromBarcodes(canvas).catch(() => "");
    enhance(canvas);
    const ocr = await recognize(canvas);
    let text = ocr.text;
    try {
      if (ocr.lines.length) text = refineText(canvas, ocr.lines);
    } catch {
      // keep Tesseract's own text if the digit pass fails
    }
    let result = parseIdText(text);
    if (looksLikeMrz(ocr.text)) {
      mrzCanvas = mrzRegion(canvas);
      const mrz = parseMrz(await recognizeMrz(mrzCanvas).catch(() => ""));
      if (mrz) {
        result = {
          name: mrz.name.confidence === "high" ? mrz.name : result.name,
          idNumber: mrz.idNumber.confidence === "high" ? mrz.idNumber : result.idNumber,
          expiry: mrz.expiry.confidence === "high" ? mrz.expiry : result.expiry,
          synthetic: result.synthetic,
          idSource: mrz.idNumber.confidence === "high" ? "mrz" : undefined,
        };
      }
    }
    if (barcodeId) result = { ...result, idNumber: { value: barcodeId, confidence: "high" }, idSource: "barcode" };
    return result;
  } finally {
    wipe(canvas);
    wipe(mrzCanvas);
  }
}

/** Frames read without a complete result before the "finish by hand" choice appears (about 10 s). */
const STUCK_AFTER_FRAMES = 4;

const EMPTY: ParsedId = { name: { value: "", confidence: "none" }, idNumber: { value: "", confidence: "none" }, expiry: { value: "", confidence: "none" }, synthetic: false };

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
  // Live auto-scan: best value per field across frames.
  const [live, setLive] = useState<ParsedId | null>(null);
  const framesRef = useRef<ParsedId[]>([]);
  // Not complete after a few frames: offer to finish by hand with what was read so far.
  const [stuck, setStuck] = useState(false);
  const scanning = useRef(false);
  const phaseRef = useRef<Phase>("camera");
  phaseRef.current = phase;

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

  const show = useCallback((p: ParsedId | null, force = false) => {
    stopCamera();
    scanning.current = false;
    setStuck(false);
    if (p && (force || hasAnything(p))) {
      setParsed(p);
      setForm({ name: p.name.value, idNumber: p.idNumber.value, expiry: "" }); // expiry is not read (owner rule)
      setPhase("review");
      navigator.vibrate?.(60);
    } else setPhase("failed");
  }, [stopCamera]);

  // Reads camera frames one after another while the sheet is open, and stops by itself
  // once the full name and the ID number are read.
  const autoScan = useCallback(async () => {
    if (scanning.current) return;
    scanning.current = true;
    framesRef.current = [];
    setLive(null);
    let waits = 0;
    let frame = 0;
    while (scanning.current && phaseRef.current === "camera") {
      const v = videoRef.current;
      if (!v || !v.videoWidth || !streamRef.current) {
        if (++waits > 40) break; // no camera picture after ~12 s: leave it to the buttons
        await new Promise((r) => setTimeout(r, 300));
        continue;
      }
      let p: ParsedId;
      try {
        // Alternate native and upscaled frames: each scale gets different glyphs right, and the votes combine them.
        p = await readCanvas(toCanvas(v, v.videoWidth, v.videoHeight, true, frame++ % 2 ? 2 : 1));
      } catch {
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }
      if (!scanning.current || phaseRef.current !== "camera") break;
      framesRef.current = [...framesRef.current.slice(-7), p];
      const r = combine(framesRef.current);
      setLive(r.parsed);
      // Keeps reading until the name and ID number are complete; "Capture" uses what was read so far.
      if (isComplete(r)) return show(r.parsed);
      if (frame >= STUCK_AFTER_FRAMES) setStuck(true);
    }
    scanning.current = false;
  }, [show]);

  useEffect(() => {
    if (phase === "camera" && !cameraError) void autoScan();
    return () => { if (phase !== "camera") scanning.current = false; };
  }, [phase, cameraError, autoScan]);

  useEffect(() => () => { scanning.current = false; }, []);

  async function run(canvas: HTMLCanvasElement, earlier: ParsedId[] = []) {
    scanning.current = false;
    stopCamera();
    setPhase("reading");
    try {
      show(combine([...earlier, await readCanvas(canvas)]).parsed);
    } catch {
      show(earlier.length ? combine(earlier).parsed : null);
    }
  }

  function capture() {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    void run(toCanvas(v, v.videoWidth, v.videoHeight, true), framesRef.current);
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
    framesRef.current = [];
    setLive(null);
    setStuck(false);
    setPhase("camera");
    void startCamera();
  }

  const low = (k: keyof ParsedId) => parsed && k !== "synthetic" && (parsed[k] as { confidence: string }).confidence !== "high";

  return (
    <div className="fixed inset-0 z-[60] grid place-items-end bg-ink/50 sm:place-items-center" onClick={onClose}>
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="scan-h" onClick={(e) => e.stopPropagation()}
        className="pb-safe-5 max-h-[100dvh] w-full max-w-lg overflow-y-auto rounded-t-lg bg-ivory p-4 outline-none sm:rounded-lg sm:p-5">
        <div className="flex items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-md bg-sage text-primary"><ScanLine aria-hidden="true" className="size-5" /></span>
          <h2 id="scan-h" className="flex-1 self-center text-lg font-extrabold">{phase === "review" ? t("ocr.reviewTitle") : t("ocr.title")}</h2>
          <button type="button" onClick={onClose} aria-label={t("pwa.close")} className="-me-2 -mt-1 grid size-11 place-items-center rounded-full hover:bg-mist">
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>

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
            {phase === "camera" && !cameraError ? (
              <div role="status" aria-live="polite" className="grid gap-2">
                <p className="flex items-center gap-2 text-sm font-bold">
                  <span aria-hidden="true" className="size-2.5 animate-pulse rounded-full bg-success" />{t("ocr.autoReading")}
                </p>
                <ul className="flex flex-wrap gap-1.5 text-xs font-bold">
                  {(["name", "idNumber"] as const).map((k) => {
                    const ok = !!live && live[k].confidence === "high";
                    return (
                      <li key={k} className={cn("flex items-center gap-1 rounded-full px-2.5 py-1", ok ? "bg-sage text-primary" : "bg-mist text-muted")}>
                        {ok ? <Check aria-hidden="true" className="size-3.5" /> : null}{t(`ocr.fields.${k}`)}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
            {stuck && phase === "camera" ? (
              <div className="grid gap-2 rounded-md border border-warning bg-warning-soft/40 p-3">
                <p className="text-sm font-bold">{t("ocr.stuckTitle")}</p>
                <Button size="lg" variant="secondary" onClick={() => show(framesRef.current.length ? combine(framesRef.current).parsed : EMPTY, true)}>
                  <Keyboard aria-hidden="true" />{t("ocr.finishManually")}
                </Button>
              </div>
            ) : null}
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
            {(["name", "idNumber"] as const).map((k) => (
              <Field key={k} label={t(`ocr.fields.${k}`)} hint={low(k) ? t("ocr.lowConfidence") : undefined}>
                {({ id, describedBy }) => (
                  <Input id={id} aria-describedby={describedBy} value={form[k]}
                    type="text"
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
