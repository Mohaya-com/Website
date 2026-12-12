/**
 * Barcode pass for ID cards. The new Saudi national ID and the Premium Residency card print a
 * barcode on the front. A decoded barcode is exact (the symbology has its own checks), so when it
 * carries a checksum-valid 10-digit ID number we take it over OCR. Runs on the device only.
 */
import { isValidSaudiId } from "./parse";

/** The ID / Iqama number inside a decoded barcode text, or "" if there is none. */
export function idFromBarcodeText(text: string): string {
  const runs = text.replace(/[^\d]+/g, " ").trim().split(" ");
  for (const r of runs) {
    if (r.length === 10 && isValidSaudiId(r)) return r;
  }
  // Some layouts pad or join fields: look inside longer digit runs too.
  for (const r of runs) {
    for (let i = 0; i + 10 <= r.length; i++) {
      const s = r.slice(i, i + 10);
      if (isValidSaudiId(s)) return s;
    }
  }
  return "";
}

type Detector = { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> };

let nativeDetector: Detector | null | undefined;
async function native(): Promise<Detector | null> {
  if (nativeDetector !== undefined) return nativeDetector;
  nativeDetector = null;
  const BD = (globalThis as { BarcodeDetector?: { new (o: { formats: string[] }): Detector; getSupportedFormats(): Promise<string[]> } }).BarcodeDetector;
  if (!BD) return null;
  try {
    const wanted = ["code_128", "code_39", "pdf417", "qr_code", "data_matrix", "itf", "aztec"];
    const have = await BD.getSupportedFormats();
    const formats = wanted.filter((f) => have.includes(f));
    if (formats.length) nativeDetector = new BD({ formats });
  } catch {
    nativeDetector = null;
  }
  return nativeDetector;
}

/** Overlapping regions: the whole card, then thirds and halves. A busy background or card text next to
 *  the barcode can stop a whole-image decode, while a smaller region around it decodes fine. */
const TILES: [number, number, number, number][] = [[0, 0, 1, 1]];
for (const [y0, y1] of [[0.5, 1], [0.25, 0.75], [0, 0.5]] as const) {
  for (const [x0, x1] of [[0, 1], [0.4, 1], [0, 0.6]] as const) TILES.push([x0, y0, x1, y1]);
}

/**
 * Returns the first decoded barcode text that `accept` agrees with: the browser's own detector
 * first (fast, where available), then ZXing over several regions with two binarizers.
 */
export async function findBarcode(canvas: HTMLCanvasElement, accept: (text: string) => boolean): Promise<string | null> {
  const det = await native();
  if (det) {
    try {
      for (const r of await det.detect(canvas)) if (r.rawValue && accept(r.rawValue)) return r.rawValue;
    } catch { /* fall through to ZXing */ }
  }
  try {
    const z = await import("@zxing/library");
    const lum = luminance(canvas);
    if (!lum) return null;
    const reader = new z.MultiFormatReader();
    const hints = new Map<import("@zxing/library").DecodeHintType, unknown>([
      [z.DecodeHintType.POSSIBLE_FORMATS, [z.BarcodeFormat.CODE_128, z.BarcodeFormat.CODE_39, z.BarcodeFormat.PDF_417,
        z.BarcodeFormat.QR_CODE, z.BarcodeFormat.DATA_MATRIX, z.BarcodeFormat.ITF, z.BarcodeFormat.AZTEC]],
      [z.DecodeHintType.TRY_HARDER, true],
    ]);
    reader.setHints(hints);
    const full = new z.RGBLuminanceSource(lum.data, lum.width, lum.height);
    for (const [x0, y0, x1, y1] of TILES) {
      const L = Math.round(x0 * lum.width), T = Math.round(y0 * lum.height);
      const src = x1 - x0 === 1 && y1 - y0 === 1 ? full : full.crop(L, T, Math.round(x1 * lum.width) - L, Math.round(y1 * lum.height) - T);
      for (const Bin of [z.HybridBinarizer, z.GlobalHistogramBinarizer]) {
        try {
          const text = reader.decodeWithState(new z.BinaryBitmap(new Bin(src))).getText();
          if (accept(text)) return text;
          break; // decoded something else here: next region
        } catch { /* try the next binarizer / region */ }
      }
    }
    lum.data.fill(0);
  } catch { /* nothing found */ }
  return null;
}

function luminance(c: HTMLCanvasElement): { data: Uint8ClampedArray; width: number; height: number } | null {
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx || !c.width || !c.height) return null;
  const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
  const lum = new Uint8ClampedArray(width * height);
  for (let i = 0, j = 0; j < lum.length; i += 4, j++) lum[j] = (data[i]! * 299 + data[i + 1]! * 587 + data[i + 2]! * 114) / 1000;
  return { data: lum, width, height };
}

export async function idFromBarcodes(canvas: HTMLCanvasElement): Promise<string> {
  const text = await findBarcode(canvas, (t) => !!idFromBarcodeText(t));
  return text ? idFromBarcodeText(text) : "";
}
