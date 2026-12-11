/**
 * Pure parser for OCR text from a (synthetic) identity card.
 * OCR extracts text only. It does not verify that a document is genuine.
 */

export type Confidence = "high" | "low" | "none";

export interface ParsedField {
  value: string;
  confidence: Confidence;
}

export interface ParsedId {
  name: ParsedField;
  idNumber: ParsedField;
  /** ISO date yyyy-mm-dd (Gregorian) */
  expiry: ParsedField;
  /** True when the card carries the SYNTHETIC / تجريبي marker. */
  synthetic: boolean;
}

const ARABIC_INDIC = "٠١٢٣٤٥٦٧٨٩";
const PERSIAN = "۰۱۲۳۴۵۶۷۸۹";

export function normalizeDigits(s: string): string {
  return s.replace(/[٠-٩۰-۹]/g, (c) => {
    const i = ARABIC_INDIC.indexOf(c);
    return String(i >= 0 ? i : PERSIAN.indexOf(c));
  });
}

/** Saudi national / iqama number: 10 digits, starts with 1 or 2, Luhn checksum. */
export function isValidSaudiId(id: string): boolean {
  if (!/^[12]\d{9}$/.test(id)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    let d = Number(id[i]);
    if (i % 2 === 0) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function isoIfValid(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

let hijriFmt: Intl.DateTimeFormat | null | undefined;
function hijriParts(date: Date): [number, number, number] | null {
  if (hijriFmt === undefined) {
    try {
      hijriFmt = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", {
        timeZone: "UTC",
        year: "numeric",
        month: "numeric",
        day: "numeric",
      });
    } catch {
      hijriFmt = null;
    }
  }
  if (!hijriFmt) return null;
  const parts = hijriFmt.formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value.replace(/\D/g, ""));
  return [get("year"), get("month"), get("day")];
}

/** Convert an Umm al-Qura Hijri date to Gregorian ISO, or null. */
export function hijriToGregorian(hy: number, hm: number, hd: number): string | null {
  if (hm < 1 || hm > 12 || hd < 1 || hd > 30) return null;
  // Approximate, then search nearby days for the exact match.
  const approxDays = (hy - 1) * 354.36667 + (hm - 1) * 29.5306 + (hd - 1);
  const epoch = Date.UTC(622, 6, 19);
  const base = epoch + Math.round(approxDays) * 86_400_000;
  for (let off = 0; off <= 40; off++) {
    for (const sign of off === 0 ? [1] : [1, -1]) {
      const dt = new Date(base + sign * off * 86_400_000);
      const p = hijriParts(dt);
      if (!p) return null;
      if (p[0] === hy && p[1] === hm && p[2] === hd) {
        return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
      }
    }
  }
  return null;
}

const LABEL_WORDS =
  /\b(name|full|kingdom|saudi|arabia|ministry|interior|identity|card|id|no|number|expiry|expires|exp|date|birth|synthetic|sample|demo|test|resident|national)\b|الاسم|المملكة|العربية|السعودية|وزارة|الداخلية|بطاقة|الهوية|هوية|الوطنية|رقم|تاريخ|الانتهاء|الميلاد|تجريبي|تجريبية|عينة|مقيم|إقامة/giu;

function cleanName(line: string, stripLabels = true): string {
  return (stripLabels ? line.replace(LABEL_WORDS, " ") : line)
    .replace(/[^\p{L}\s'-]/gu, " ")
    .split(/\s+/)
    .filter((w) => [...w].length > 1) // stray single glyphs are OCR noise
    .join(" ")
    .trim();
}

function findName(lines: string[]): ParsedField {
  // Prefer a line labelled "Name" / "الاسم" (the value may follow on the same or next line).
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (/\bname\b|الاسم/iu.test(line)) {
      const value = line.replace(/\b(full\s+)?name\b|الاسم(\s+الكامل)?/giu, " ");
      const same = cleanName(value.replace(/[:：]/g, " "), false);
      if (same.split(" ").length >= 2) return { value: same, confidence: "high" };
      const nextLine = lines[i + 1];
      const next = nextLine ? cleanName(nextLine, false) : "";
      if (next.split(" ").length >= 2) return { value: next, confidence: "high" };
    }
  }
  // Otherwise: the longest line made mostly of letters with 2–6 words.
  let best = "";
  for (const l of lines) {
    const c = cleanName(l);
    const words = c.split(" ").filter(Boolean);
    if (words.length >= 2 && words.length <= 6 && c.length > best.length) best = c;
  }
  return best ? { value: best, confidence: "low" } : { value: "", confidence: "none" };
}

function findId(text: string): ParsedField {
  const compact = text.replace(/(\d)[ \-](?=\d)/g, "$1");
  const candidates = compact.match(/\d{10}/g) ?? [];
  for (const c of candidates) if (isValidSaudiId(c)) return { value: c, confidence: "high" };
  const loose = candidates.find((c) => /^[12]/.test(c)) ?? candidates[0];
  return loose ? { value: loose, confidence: "low" } : { value: "", confidence: "none" };
}

function findExpiry(lines: string[]): ParsedField {
  const dateRe = /(\d{4})[\/.\-](\d{1,2})[\/.\-](\d{1,2})|(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})/g;
  const found: { iso: string; labelled: boolean }[] = [];
  lines.forEach((line, i) => {
    const prev = i > 0 ? (lines[i - 1] ?? "") : "";
    const labelled = /expir|exp\b|الانتهاء|انتهاء/iu.test(line) || (/expir|الانتهاء|انتهاء/iu.test(prev) && !/\d{4}/.test(prev));
    dateRe.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = dateRe.exec(line))) {
      const [y, mo, d] = m[1] ? [Number(m[1]), Number(m[2]), Number(m[3])] : [Number(m[6]), Number(m[5]), Number(m[4])];
      let iso: string | null = null;
      if (y >= 1900 && y <= 2100) iso = isoIfValid(y, mo, d);
      else if (y >= 1350 && y <= 1500) iso = hijriToGregorian(y, mo, d);
      if (iso) found.push({ iso, labelled });
    }
  });
  const lab = found.find((f) => f.labelled);
  if (lab) return { value: lab.iso, confidence: "high" };
  if (found.length) {
    // The latest date on a card is usually the expiry.
    const latest = found.map((f) => f.iso).sort().at(-1)!;
    return { value: latest, confidence: "low" };
  }
  return { value: "", confidence: "none" };
}

export function parseIdText(raw: string): ParsedId {
  const text = normalizeDigits(raw);
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return {
    name: findName(lines),
    idNumber: findId(text),
    expiry: findExpiry(lines),
    synthetic: /synthetic|sample|تجريبي|تجريبية/iu.test(text),
  };
}
