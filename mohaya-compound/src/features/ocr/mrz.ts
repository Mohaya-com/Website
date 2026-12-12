/**
 * Machine Readable Zone (ICAO 9303, TD1: 3 lines × 30 characters) on the back of the new Saudi
 * national ID and the Premium Residency card. Every number field carries a check digit, so a
 * misread is caught instead of being shown as right. Pure functions: no I/O.
 */
import { isValidSaudiId, type ParsedId } from "./parse";

const WEIGHTS = [7, 3, 1];

function charValue(c: string): number {
  if (c >= "0" && c <= "9") return c.charCodeAt(0) - 48;
  if (c >= "A" && c <= "Z") return c.charCodeAt(0) - 55;
  return 0; // "<" and anything else
}

export function checkDigit(field: string): string {
  let sum = 0;
  for (let i = 0; i < field.length; i++) sum += charValue(field[i]!) * WEIGHTS[i % 3]!;
  return String(sum % 10);
}

/** OCR confuses these in number-only positions. */
const TO_DIGIT: Record<string, string> = { O: "0", Q: "0", D: "0", I: "1", L: "1", Z: "2", S: "5", B: "8", G: "6", T: "7" };
const digits = (s: string) => s.replace(/[OQDILZSBGT]/g, (c) => TO_DIGIT[c] ?? c);

/** Clean a raw OCR line: upper case, no spaces, typical "<" misreads fixed. */
function cleanLine(s: string): string {
  return s
    .toUpperCase()
    .replace(/[«‹(\[{]/g, "<")
    .replace(/\s+/g, "")
    .replace(/[^A-Z0-9<]/g, "");
}

/** Finds three consecutive 28–32 character lines that look like a TD1 MRZ. */
export function findTd1Lines(text: string): [string, string, string] | null {
  const lines = text.split(/\r?\n/).map(cleanLine).filter((l) => l.length >= 25);
  for (let i = 0; i + 2 < lines.length; i++) {
    const [a, b, c] = [lines[i]!, lines[i + 1]!, lines[i + 2]!];
    if (!/^[AIC][A-Z0-9<]/.test(a)) continue;
    if (!/<{2,}/.test(c) && !/<{2,}/.test(a)) continue;
    const fit = (l: string) => (l + "<".repeat(30)).slice(0, 30);
    return [fit(a), fit(b), fit(c)];
  }
  return null;
}

export interface Td1 {
  documentNumber: string;
  optional1: string;
  birth: string; // YYMMDD
  expiry: string; // YYMMDD
  optional2: string;
  surname: string;
  givenNames: string;
  /** Check digits that passed: document number, birth date, expiry and the composite. */
  checks: { document: boolean; birth: boolean; expiry: boolean; composite: boolean };
}

export function parseTd1([l1, l2, l3]: [string, string, string]): Td1 {
  const docRaw = l1.slice(5, 14);
  const docCheck = digits(l1.slice(14, 15));
  const optional1 = l1.slice(15, 30);
  const birth = digits(l2.slice(0, 6));
  const birthCheck = digits(l2.slice(6, 7));
  const expiry = digits(l2.slice(8, 14));
  const expiryCheck = digits(l2.slice(14, 15));
  const optional2 = l2.slice(18, 29);
  const composite = digits(l2.slice(29, 30));
  const cut = l3.indexOf("<<");
  const surname = cut >= 0 ? l3.slice(0, cut) : l3;
  // Given names end at the next "<<" (the rest is filler, where OCR often turns "<" into a letter).
  const given = cut >= 0 ? l3.slice(cut + 2).split("<<")[0]! : "";
  const compositeField = l1.slice(5, 30) + birth + birthCheck + expiry + expiryCheck + optional2;
  return {
    documentNumber: docRaw.replace(/<+$/, ""),
    optional1: optional1.replace(/<+/g, ""),
    birth,
    expiry,
    optional2: optional2.replace(/<+/g, ""),
    surname: surname.replace(/</g, " ").trim(),
    givenNames: given.replace(/</g, " ").replace(/\s+/g, " ").trim(),
    checks: {
      document: checkDigit(docRaw) === docCheck,
      birth: checkDigit(birth) === birthCheck,
      expiry: checkDigit(expiry) === expiryCheck,
      composite: checkDigit(compositeField) === composite,
    },
  };
}

/** 2-digit MRZ year for an expiry date: always this century (cards are valid for at most 10 years). */
function expiryIso(yymmdd: string): string {
  if (!/^\d{6}$/.test(yymmdd)) return "";
  return `20${yymmdd.slice(0, 2)}-${yymmdd.slice(2, 4)}-${yymmdd.slice(4, 6)}`;
}

/**
 * Turns MRZ text into the same shape as the front-side parser. The 10-digit ID / Iqama number is
 * taken from the MRZ only when it passes both the MRZ check digits and the Saudi ID checksum.
 */
export function parseMrz(text: string): ParsedId | null {
  const lines = findTd1Lines(text);
  if (!lines) return null;
  const m = parseTd1(lines);
  const trusted = m.checks.composite || (m.checks.document && m.checks.expiry);
  if (!trusted) return null;

  const fields = [m.optional1, m.documentNumber, m.optional2].map(digits);
  const id = fields.flatMap((f) => f.match(/[12]\d{9}/g) ?? []).find(isValidSaudiId) ?? "";
  const name = [m.givenNames, m.surname].join(" ").replace(/[^A-Z ]/g, " ").split(/\s+/).filter((w) => w.length > 1).join(" ");
  const nameOk = name.split(" ").filter((w) => w.length > 1).length >= 2;

  return {
    name: nameOk ? { value: name, confidence: "high" } : { value: "", confidence: "none" },
    idNumber: id ? { value: id, confidence: "high" } : { value: "", confidence: "none" },
    expiry: m.checks.expiry ? { value: expiryIso(m.expiry), confidence: "high" } : { value: "", confidence: "none" },
    synthetic: false,
  };
}

/** Quick test: does this OCR text contain an MRZ worth a dedicated pass? */
export const looksLikeMrz = (text: string) => /<{3,}/.test(text) || /^[AIC][A-Z<]SAU/m.test(text.toUpperCase());
