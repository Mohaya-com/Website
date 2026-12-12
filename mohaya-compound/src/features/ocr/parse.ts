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
  /** Where a verified ID number came from: a decoded barcode or MRZ check digits (not plain OCR). */
  idSource?: "barcode" | "mrz";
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

/** Card header / template words that are never part of a person's name. */
const HEADER_LATIN = /^(KINGDOM|OF|SAUDI|ARABIA|PREMIUM|RESIDENT|RESIDENCY|IDENTITY|IDENTIFICATION|NATIONAL|CARD|MINISTRY|INTERIOR|SYNTHETIC|NOT|REAL|ID|THE|PERMIT|IQAMA)$/;
/** Field labels on Saudi ID / iqama / Premium Residency cards: lines carrying them are not the name. */
const FIELD_LABELS = /صاحب العمل|المهنة|الجنسية|الديانة|مكان|الإصدار|الاصدار|الميلاد|الانتهاء|رقم|النسخة|حاصل|\b(employer|occupation|nationality|religion|place|birth|expiry|issue)\b/iu;

function latinNameLine(line: string): string | null {
  const words = line
    .replace(/[^A-Za-z\s'-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1);
  if (words.length < 2 || words.length > 6) return null;
  const letters = words.join("");
  if (letters.replace(/[^A-Z]/g, "").length < letters.length * 0.8) return null; // names are printed in capitals
  if (words.filter((w) => HEADER_LATIN.test(w.toUpperCase())).length >= words.length / 2) return null;
  return words.join(" ");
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
  // Saudi cards print the name in Arabic with the Latin (capitals) name under it: the Latin line reads more reliably.
  for (const l of lines) {
    if (FIELD_LABELS.test(l)) continue;
    const latin = latinNameLine(l);
    if (latin) return { value: latin, confidence: latin.split(" ").length >= 3 ? "high" : "low" };
  }
  // Otherwise: the longest line made mostly of letters with 2–6 words, skipping labelled fields.
  let best = "";
  for (const l of lines) {
    if (FIELD_LABELS.test(l) || /[:：]/.test(l)) continue;
    const c = cleanName(l);
    const words = c.split(" ").filter(Boolean);
    if (words.length >= 2 && words.length <= 6 && c.length > best.length) best = c;
  }
  return best ? { value: best, confidence: "low" } : { value: "", confidence: "none" };
}

const ID_LABEL = /رقم\s*الهوية|رقم\s*الإقامة|رقم\s*الاقامة|id\s*(no|number)|identity\s*(no|number)/iu;
const NOT_PERSON_ID = /صاحب|العمل|employer|النسخة|version|sponsor|الكفيل/iu;

function idCandidates(text: string): string[] {
  return text.replace(/(\d)[ \-](?=\d)/g, "$1").match(/\d{10}/g) ?? [];
}

function findId(lines: string[]): ParsedField {
  // 1. The number right after the "رقم الهوية" / "ID No" label.
  for (const line of lines) {
    const m = ID_LABEL.exec(line);
    if (!m) continue;
    const after = line.slice(m.index + m[0].length);
    const cands = idCandidates(after);
    const valid = cands.find(isValidSaudiId);
    if (valid) return { value: valid, confidence: "high" };
    const loose = cands.find((c) => /^[12]/.test(c)) ?? cands[0];
    if (loose) return { value: loose, confidence: "low" };
  }
  // 2. Any checksum-valid number, skipping the employer / version lines.
  const usable = lines.filter((l) => !NOT_PERSON_ID.test(l));
  const all = usable.flatMap(idCandidates);
  const valid = all.find(isValidSaudiId);
  if (valid) return { value: valid, confidence: "high" };
  const loose = all.find((c) => /^[12]/.test(c)) ?? all[0];
  return loose ? { value: loose, confidence: "low" } : { value: "", confidence: "none" };
}

const EXPIRY_LABEL = /تاريخ\s*الانتهاء|الانتهاء|انتهاء|expiry\s*date|expiry|expires|exp\b/iu;

function datesIn(s: string): string[] {
  const dateRe = /(\d{4})[\/.\-](\d{1,2})[\/.\-](\d{1,2})|(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})/g;
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = dateRe.exec(s))) {
    const [y, mo, d] = m[1] ? [Number(m[1]), Number(m[2]), Number(m[3])] : [Number(m[6]), Number(m[5]), Number(m[4])];
    let iso: string | null = null;
    if (y >= 1900 && y <= 2100) iso = isoIfValid(y, mo, d);
    else if (y >= 1350 && y <= 1500) iso = hijriToGregorian(y, mo, d);
    if (iso) out.push(iso);
  }
  return out;
}

function findExpiry(lines: string[]): ParsedField {
  // 1. The date right after the expiry label (cards print two label/value pairs per row).
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const m = EXPIRY_LABEL.exec(line);
    if (!m) continue;
    const after = datesIn(line.slice(m.index + m[0].length));
    if (after[0]) return { value: after[0], confidence: "high" };
    const before = datesIn(line.slice(0, m.index));
    if (before.length) return { value: before.at(-1)!, confidence: "high" }; // RTL text may put the value first
    const next = lines[i + 1];
    if (next && !EXPIRY_LABEL.test(next)) {
      const n = datesIn(next);
      if (n[0]) return { value: n[0], confidence: "high" };
    }
  }
  // 2. Otherwise the latest date on the card is usually the expiry.
  const all = lines.filter((l) => !/الميلاد|birth/iu.test(l)).flatMap(datesIn);
  if (all.length) return { value: all.sort().at(-1)!, confidence: "low" };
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
    idNumber: findId(lines),
    expiry: findExpiry(lines),
    synthetic: /synthetic|sample|تجريبي|تجريبية/iu.test(text),
  };
}
