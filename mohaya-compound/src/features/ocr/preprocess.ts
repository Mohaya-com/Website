/**
 * Image clean-up before OCR, done with plain pixel maths so it behaves the same on every browser
 * (canvas `filter` is ignored by some iPhone Safari versions, which silently skipped this step).
 */

/** Grayscale plus a contrast stretch between the 1st and 99th brightness percentiles. */
export function enhance(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx || !canvas.width || !canvas.height) return;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  const n = d.length / 4;
  const gray = new Uint8ClampedArray(n);
  const hist = new Uint32Array(256);
  for (let i = 0, j = 0; j < n; i += 4, j++) {
    const g = (d[i]! * 299 + d[i + 1]! * 587 + d[i + 2]! * 114) / 1000;
    gray[j] = g;
    hist[gray[j]!]!++;
  }
  const lo = percentile(hist, n, 0.01);
  const hi = percentile(hist, n, 0.99);
  const span = Math.max(hi - lo, 32); // a flat image is left almost as it is
  for (let i = 0, j = 0; j < n; i += 4, j++) {
    const v = ((gray[j]! - lo) * 255) / span;
    d[i] = d[i + 1] = d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

function percentile(hist: Uint32Array, n: number, p: number): number {
  const target = n * p;
  let acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v]!;
    if (acc >= target) return v;
  }
  return 255;
}

/**
 * Sauvola adaptive threshold (black text on white). Copes with uneven light, glare and printed
 * backgrounds far better than one global threshold. Uses integral images: O(pixels).
 */
export function binarize(canvas: HTMLCanvasElement, windowFrac = 1 / 24, k = 0.2): void {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const w = canvas.width, h = canvas.height;
  if (!ctx || !w || !h) return;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const W = w + 1;
  const sum = new Float64Array(W * (h + 1));
  const sq = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let rs = 0, rq = 0;
    for (let x = 0; x < w; x++) {
      const g = d[(y * w + x) * 4]!;
      rs += g; rq += g * g;
      sum[(y + 1) * W + x + 1] = sum[y * W + x + 1]! + rs;
      sq[(y + 1) * W + x + 1] = sq[y * W + x + 1]! + rq;
    }
  }
  const r = Math.max(8, Math.round(Math.min(w, h) * windowFrac));
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const area = (x1 - x0) * (y1 - y0);
      const s = sum[y1 * W + x1]! - sum[y0 * W + x1]! - sum[y1 * W + x0]! + sum[y0 * W + x0]!;
      const q = sq[y1 * W + x1]! - sq[y0 * W + x1]! - sq[y1 * W + x0]! + sq[y0 * W + x0]!;
      const mean = s / area;
      const sd = Math.sqrt(Math.max(0, q / area - mean * mean));
      const t = mean * (1 + k * (sd / 128 - 1));
      const i = (y * w + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = d[i]! > t ? 255 : 0;
    }
  }
  ctx.putImageData(img, 0, 0);
}

/**
 * Skew angle (degrees) of text lines: the rotation that makes the row profile of dark pixels the
 * most "peaky" (lines and gaps line up). Searched on a small copy, −8°…8° in 0.5° steps.
 */
export function skewAngle(src: HTMLCanvasElement): number {
  const scale = Math.min(1, 500 / src.width);
  const w = Math.max(1, Math.round(src.width * scale)), h = Math.max(1, Math.round(src.height * scale));
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  const dark: [number, number][] = [];
  // Top edges of dark shapes only (dark pixel under a light one): a big dark background then adds
  // just its outline, not thousands of pixels that would drown the text lines.
  for (let y = 1; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4]! < 128 && d[((y - 1) * w + x) * 4]! >= 128) dark.push([x - w / 2, y - h / 2]);
    }
  }
  c.width = 0; c.height = 0;
  if (dark.length < 50) return 0;
  let best = 0, bestScore = -1;
  const rows = new Float64Array(h * 2 + 1);
  for (let a = -8; a <= 8; a += 0.5) {
    const t = (a * Math.PI) / 180, sin = Math.sin(t), cos = Math.cos(t);
    rows.fill(0);
    for (const [x, y] of dark) {
      const r = Math.round(y * cos - x * sin + h);
      if (r >= 0 && r < rows.length) rows[r]!++;
    }
    let score = 0;
    for (let i = 1; i < rows.length; i++) score += (rows[i]! - rows[i - 1]!) ** 2;
    if (score > bestScore) { bestScore = score; best = a; }
  }
  return best;
}

function rotated(src: HTMLCanvasElement, deg: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = src.width; c.height = src.height;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((-deg * Math.PI) / 180);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}

/**
 * Copy of the lower part of a card image (where the MRZ is): straightened, scaled so letters are
 * large enough, and binarized. The lower 60 % is taken so a tilted or loosely framed card still fits.
 */
export function mrzRegion(src: HTMLCanvasElement): HTMLCanvasElement {
  const top = Math.round(src.height * 0.4);
  const h = src.height - top;
  const scale = Math.min(2.5, Math.max(1, 1400 / src.width));
  let c = document.createElement("canvas");
  c.width = Math.round(src.width * scale);
  c.height = Math.round(h * scale);
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, top, src.width, h, 0, 0, c.width, c.height);
  binarize(c);
  const angle = skewAngle(c);
  if (Math.abs(angle) >= 0.5) {
    const r = rotated(c, angle);
    c.width = 0; c.height = 0;
    c = r;
    binarize(c);
  }
  return c;
}
