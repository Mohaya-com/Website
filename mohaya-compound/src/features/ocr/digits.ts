/**
 * Re-reads the digits of one OCR word on the device, by matching each glyph against
 * templates drawn in the browser. Tesseract's Arabic model often turns Arabic-Indic
 * digits (٠١٢٣٤٥٦٧٨٩) into look-alike Latin digits, so the ID number and dates on Saudi
 * cards come out wrong. Nothing here leaves the device; the image is never stored.
 */

export interface Box { x0: number; y0: number; x1: number; y1: number }

interface Glyph { x0: number; y0: number; x1: number; y1: number; area: number; pix: number[] }
export interface GlyphGuess { ch: string; score: number }
/** One position of the reading: guesses best first. */
export type Reading = GlyphGuess[][];

const N = 32; // normalized glyph size
const ARABIC = "١٢٣٤٥٦٧٨٩/";
const LATIN = "0123456789/";
const FONTS = ['"Noto Sans Arabic"', '"Geeza Pro"', "Tahoma", "Arial", "sans-serif"];

type Gray = { w: number; h: number; d: Uint8ClampedArray };

function grayOf(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): Gray {
  const img = ctx.getImageData(x, y, w, h).data;
  const d = new Uint8ClampedArray(w * h);
  for (let i = 0; i < w * h; i++) d[i] = (img[i * 4]! * 0.299 + img[i * 4 + 1]! * 0.587 + img[i * 4 + 2]! * 0.114) | 0;
  return { w, h, d };
}

/** Otsu threshold: returns 1 for ink (dark), 0 for paper. */
function binarize(g: Gray): Uint8Array {
  const hist = new Array<number>(256).fill(0);
  for (const v of g.d) hist[v]!++;
  const total = g.d.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i]!;
  let sumB = 0, wB = 0, best = 0, thr = 127;
  for (let i = 0; i < 256; i++) {
    wB += hist[i]!;
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += i * hist[i]!;
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) { best = between; thr = i; }
  }
  const out = new Uint8Array(total);
  for (let i = 0; i < total; i++) out[i] = g.d[i]! <= thr ? 1 : 0;
  return out;
}

function components(bin: Uint8Array, w: number, h: number): Glyph[] {
  const label = new Int32Array(w * h).fill(-1);
  const out: Glyph[] = [];
  const stack: number[] = [];
  for (let s = 0; s < w * h; s++) {
    if (!bin[s] || label[s]! >= 0) continue;
    const g: Glyph = { x0: w, y0: h, x1: 0, y1: 0, area: 0, pix: [] };
    label[s] = out.length;
    stack.push(s);
    while (stack.length) {
      const p = stack.pop()!;
      const x = p % w, y = (p / w) | 0;
      g.area++; g.pix.push(p);
      if (x < g.x0) g.x0 = x; if (x > g.x1) g.x1 = x;
      if (y < g.y0) g.y0 = y; if (y > g.y1) g.y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const q = ny * w + nx;
        if (bin[q] && label[q]! < 0) { label[q] = out.length; stack.push(q); }
      }
    }
    out.push(g);
  }
  return out;
}

/** Scale a glyph into an N×N box, keeping its aspect ratio, centred. */
function normalize(g: Glyph, w: number): Float32Array {
  const gw = g.x1 - g.x0 + 1, gh = g.y1 - g.y0 + 1;
  const s = (N - 2) / Math.max(gw, gh);
  const ox = (N - gw * s) / 2, oy = (N - gh * s) / 2;
  const out = new Float32Array(N * N);
  for (const p of g.pix) {
    const x = p % w, y = (p / w) | 0;
    const nx = Math.min(N - 1, Math.floor(ox + (x - g.x0) * s));
    const ny = Math.min(N - 1, Math.floor(oy + (y - g.y0) * s));
    out[ny * N + nx] = 1;
  }
  // light blur so thin strokes still overlap their template
  const b = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let v = 0, c = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      v += out[ny * N + nx]! * (dx || dy ? 0.5 : 1); c += dx || dy ? 0.5 : 1;
    }
    b[y * N + x] = v / c;
  }
  return b;
}

function similarity(a: Float32Array, b: Float32Array): number {
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { ab += a[i]! * b[i]!; aa += a[i]! * a[i]!; bb += b[i]! * b[i]!; }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}

interface Template { ch: string; v: Float32Array; aspect: number }
let templates: { arabic: Template[]; latin: Template[] } | null = null;

function buildTemplates(): { arabic: Template[]; latin: Template[] } {
  if (templates) return templates;
  const size = 72;
  const c = document.createElement("canvas");
  c.width = size * 1.6; c.height = size * 1.6;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  const make = (chars: string) => {
    const list: Template[] = [];
    for (const font of FONTS) for (const weight of ["700", "400"]) for (const ch of chars) {
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
      ctx.fillStyle = "#000"; ctx.font = `${weight} ${size}px ${font}`;
      ctx.textBaseline = "middle"; ctx.textAlign = "center";
      ctx.fillText(ch, c.width / 2, c.height / 2);
      const g = grayOf(ctx, 0, 0, c.width, c.height);
      const bin = new Uint8Array(g.d.length);
      for (let i = 0; i < g.d.length; i++) bin[i] = g.d[i]! < 128 ? 1 : 0;
      const comps = components(bin, g.w, g.h).sort((a, b) => b.area - a.area);
      const top = comps[0];
      if (!top) continue;
      list.push({ ch, v: normalize(top, g.w), aspect: (top.x1 - top.x0 + 1) / (top.y1 - top.y0 + 1) });
    }
    return list;
  };
  templates = { arabic: make(ARABIC), latin: make(LATIN) };
  return templates;
}

function rank(v: Float32Array, aspect: number, set: Template[]): GlyphGuess[] {
  const best = new Map<string, number>();
  for (const t of set) {
    // penalise very different shapes (e.g. a thin ١ against a wide ٨)
    const ar = Math.min(aspect, t.aspect) / Math.max(aspect, t.aspect);
    const s = similarity(v, t.v) * (0.75 + 0.25 * ar);
    if (s > (best.get(t.ch) ?? -1)) best.set(t.ch, s);
  }
  return [...best.entries()].map(([ch, score]) => ({ ch, score })).sort((a, b) => b.score - a.score);
}

/** Most ink runs seen across the rows of the top part of a glyph (٣ has three teeth, ٢ has two). */
function topRuns(g: Glyph, w: number, bin: Uint8Array): number {
  const gh = g.y1 - g.y0 + 1;
  const counts: number[] = [];
  for (let y = g.y0; y <= g.y0 + Math.floor(gh * 0.4); y++) {
    let runs = 0, inside = false;
    for (let x = g.x0; x <= g.x1; x++) {
      const on = bin[y * w + x] === 1;
      if (on && !inside) runs++;
      inside = on;
    }
    counts.push(runs);
  }
  // a run count must hold for a few rows to count (ignores single noisy rows)
  const need = Math.max(2, Math.round(counts.length * 0.15));
  for (const k of [4, 3, 2, 1]) if (counts.filter((c) => c >= k).length >= need) return k;
  return 0;
}

/** Use the tooth count to settle ٢ / ٣ when the templates are close. */
function settle23(guesses: GlyphGuess[], runs: number): GlyphGuess[] {
  const top = guesses.slice(0, 2).map((g) => g.ch).sort().join("");
  if (top !== "٢٣" || !runs) return guesses;
  const want = runs >= 3 ? "٣" : "٢";
  return guesses.map((g) => (g.ch === want ? { ...g, score: g.score + 0.08 } : g)).sort((a, b) => b.score - a.score);
}

/**
 * Read the glyphs inside `box` of `canvas` as Arabic-Indic and as Latin digits.
 * Returns null when the box holds no usable glyph row.
 */
export function readDigitBox(canvas: HTMLCanvasElement, box: Box): { arabic: Reading; latin: Reading; arabicScore: number; latinScore: number } | null {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  const pad = Math.max(3, Math.round((box.y1 - box.y0) * 0.25));
  const x = Math.max(0, Math.floor(box.x0 - pad)), y = Math.max(0, Math.floor(box.y0 - pad));
  let w = Math.min(canvas.width - x, Math.ceil(box.x1 - box.x0 + 2 * pad));
  let h = Math.min(canvas.height - y, Math.ceil(box.y1 - box.y0 + 2 * pad));
  if (w < 8 || h < 8) return null;
  // Upscale small rows first: on a phone photo the digits are often only ~15 px tall,
  // too few pixels to tell ٢ from ٣.
  const up = Math.max(1, Math.min(4, Math.round(48 / Math.max(1, box.y1 - box.y0))));
  const sc = document.createElement("canvas");
  sc.width = w * up; sc.height = h * up;
  const sctx = sc.getContext("2d", { willReadFrequently: true })!;
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = "high";
  sctx.drawImage(canvas, x, y, w, h, 0, 0, sc.width, sc.height);
  const g = grayOf(sctx, 0, 0, sc.width, sc.height);
  w = sc.width; h = sc.height;
  const bin = binarize(g);
  let comps = components(bin, w, h).filter((c) => c.area >= 4 * up * up);
  // drop things touching the top/bottom edge that are much taller than the row (lines, frames)
  const heights = comps.map((c) => c.y1 - c.y0 + 1).sort((a, b) => a - b);
  if (!heights.length) return null;
  const H = heights[Math.floor(heights.length * 0.75)]!;
  comps = comps.filter((c) => c.y1 - c.y0 + 1 <= H * 1.6 && c.area >= H * 0.08);
  // merge pieces that sit on top of each other (broken strokes)
  comps.sort((a, b) => a.x0 - b.x0);
  const merged: Glyph[] = [];
  for (const c of comps) {
    const last = merged.at(-1);
    if (last) {
      const ov = Math.min(last.x1, c.x1) - Math.max(last.x0, c.x0);
      const narrow = Math.min(last.x1 - last.x0, c.x1 - c.x0) + 1;
      if (ov > narrow * 0.6) {
        last.x0 = Math.min(last.x0, c.x0); last.x1 = Math.max(last.x1, c.x1);
        last.y0 = Math.min(last.y0, c.y0); last.y1 = Math.max(last.y1, c.y1);
        last.area += c.area; last.pix.push(...c.pix);
        continue;
      }
    }
    merged.push({ ...c, pix: [...c.pix] });
  }
  if (!merged.length) return null;
  const rowH = Math.max(...merged.map((c) => c.y1 - c.y0 + 1));
  const t = buildTemplates();
  const arabic: Reading = [], latin: Reading = [];
  let as = 0, ls = 0, n = 0;
  for (const c of merged) {
    const gh = c.y1 - c.y0 + 1, gw = c.x1 - c.x0 + 1;
    if (gh < rowH * 0.45 && gw < rowH * 0.6) {
      // a small blob: Arabic zero (٠); in Latin text it would be a dot/noise
      arabic.push([{ ch: "٠", score: 0.9 }]);
      latin.push([{ ch: ".", score: 0.5 }]);
      as += 0.9; ls += 0.5; n++;
      continue;
    }
    const v = normalize(c, w), aspect = gw / gh;
    const ra = settle23(rank(v, aspect, t.arabic), topRuns(c, w, bin)), rl = rank(v, aspect, t.latin);
    arabic.push(ra.slice(0, 3)); latin.push(rl.slice(0, 3));
    as += ra[0]?.score ?? 0; ls += rl[0]?.score ?? 0; n++;
  }
  return { arabic, latin, arabicScore: as / n, latinScore: ls / n };
}

/** Best string of a reading. */
export function bestOf(r: Reading): string {
  return r.map((g) => g[0]?.ch ?? "").join("");
}

/**
 * Candidate strings, best first: the best reading, then readings with one or two glyphs
 * swapped for their runner-up (cheapest swaps first). Used to recover a checksum-valid ID.
 */
export function alternatives(r: Reading, max = 200): string[] {
  const base = r.map((g) => g[0]?.ch ?? "");
  const swaps: { i: number; ch: string; cost: number }[] = [];
  r.forEach((g, i) => g.slice(1).forEach((alt) => swaps.push({ i, ch: alt.ch, cost: (g[0]?.score ?? 0) - alt.score })));
  swaps.sort((a, b) => a.cost - b.cost);
  const out = [base.join("")];
  const one = swaps.slice(0, 20);
  for (const s of one) { const b = [...base]; b[s.i] = s.ch; out.push(b.join("")); }
  const pairs: { s: string; cost: number }[] = [];
  for (let a = 0; a < one.length; a++) for (let b = a + 1; b < one.length; b++) {
    if (one[a]!.i === one[b]!.i) continue;
    const arr = [...base]; arr[one[a]!.i] = one[a]!.ch; arr[one[b]!.i] = one[b]!.ch;
    pairs.push({ s: arr.join(""), cost: one[a]!.cost + one[b]!.cost });
  }
  pairs.sort((a, b) => a.cost - b.cost);
  for (const p of pairs) { if (out.length >= max) break; out.push(p.s); }
  return out;
}
