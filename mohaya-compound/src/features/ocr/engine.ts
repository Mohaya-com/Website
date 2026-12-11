/**
 * On-device OCR with Tesseract.js. All assets are self-hosted under /ocr
 * (copied by scripts/copy-ocr-assets.mjs) so no image or text leaves the device.
 */
import type { Worker } from "tesseract.js";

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

export async function recognize(image: HTMLCanvasElement | Blob): Promise<string> {
  const worker = await getWorker();
  const { data } = await worker.recognize(image);
  return data.text ?? "";
}

export async function terminateOcr() {
  const p = workerPromise;
  workerPromise = null;
  if (p) await (await p).terminate().catch(() => {});
}
