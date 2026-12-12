/**
 * On-device OCR with Tesseract.js. All assets are self-hosted under /ocr
 * (copied by scripts/copy-ocr-assets.mjs) so no image or text leaves the device.
 */
import type { Worker } from "tesseract.js";
import type { OcrLine } from "./refine";

let workerPromise: Promise<Worker> | null = null;

function getWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = import("tesseract.js").then(({ createWorker }) =>
      createWorker(["ara", "eng"], 1, {
        workerPath: "/ocr/worker.min.js",
        corePath: "/ocr/",
        langPath: "/ocr/lang",
        gzip: true,
        cacheMethod: "none",
        logger: () => {},
      }),
    );
    workerPromise.catch(() => {
      workerPromise = null;
    });
  }
  return workerPromise;
}

/** Start downloading the engine early (e.g. when the scan sheet opens). */
export function preloadOcr() {
  void getWorker().catch(() => {});
}

export interface OcrResult { text: string; lines: OcrLine[] }

export async function recognize(image: HTMLCanvasElement | Blob): Promise<OcrResult> {
  const worker = await getWorker();
  const { data } = await worker.recognize(image, {}, { text: true, blocks: true });
  const lines: OcrLine[] = [];
  for (const b of data.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) {
    lines.push({ text: l.text, words: l.words.map((w) => ({ text: w.text, bbox: w.bbox })) });
  }
  return { text: data.text ?? "", lines };
}

export async function terminateOcr() {
  const p = workerPromise;
  workerPromise = null;
  if (p) await (await p).terminate().catch(() => {});
}

// A second, small worker for the MRZ lines on the card back: Latin capitals, digits and "<" only.
let mrzPromise: Promise<Worker> | null = null;

function getMrzWorker(): Promise<Worker> {
  if (!mrzPromise) {
    mrzPromise = import("tesseract.js").then(async ({ createWorker, PSM }) => {
      const w = await createWorker("eng", 1, {
        workerPath: "/ocr/worker.min.js",
        corePath: "/ocr/",
        langPath: "/ocr/lang",
        gzip: true,
        cacheMethod: "none",
        logger: () => {},
      });
      await w.setParameters({
        tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<",
        tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
      });
      return w;
    });
    mrzPromise.catch(() => {
      mrzPromise = null;
    });
  }
  return mrzPromise;
}

export async function recognizeMrz(image: HTMLCanvasElement): Promise<string> {
  const worker = await getMrzWorker();
  const { data } = await worker.recognize(image);
  return data.text ?? "";
}

export async function terminateMrz() {
  const p = mrzPromise;
  mrzPromise = null;
  if (p) await (await p).terminate().catch(() => {});
}
