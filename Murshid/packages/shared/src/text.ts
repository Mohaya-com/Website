/**
 * Text normalization for search fields only (docs/ARCHITECTURE.md §10). Displayed text is never
 * normalized. Arabic: diacritics and tatweel removed; alef, yaa, taa marbuta and hamza carriers
 * unified; Eastern Arabic and Persian digits become Western digits. Latin: lower case.
 */
const DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const TATWEEL = /\u0640/g;
const ALEF = /[\u0622\u0623\u0625\u0671]/g; // آ أ إ ٱ → ا
const YAA = /\u0649/g; // ى → ي
const TAA_MARBUTA = /\u0629/g; // ة → ه
const WAW_HAMZA = /\u0624/g; // ؤ → و
const YAA_HAMZA = /\u0626/g; // ئ → ي

function westernDigits(s: string): string {
  // Arabic decimal and thousands separators (٫ ٬) as well.
  return s.replace(/\u066B/g, ".").replace(/\u066C/g, ",").replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (d) => {
    const code = d.charCodeAt(0);
    return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
  });
}

export function normalizeForSearch(text: string): string {
  return westernDigits(text)
    .normalize("NFKC")
    .replace(DIACRITICS, "")
    .replace(TATWEEL, "")
    .replace(ALEF, "\u0627")
    .replace(YAA, "\u064A")
    .replace(TAA_MARBUTA, "\u0647")
    .replace(WAW_HAMZA, "\u0648")
    .replace(YAA_HAMZA, "\u064A")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const ARABIC_LETTER = /[\u0621-\u064A]/;

/** Whether a text is mostly Arabic, mostly Latin, or mixed (by letter count). */
export function detectLanguage(text: string): "ar" | "en" | "mixed" {
  let ar = 0;
  let latin = 0;
  for (const ch of text) {
    if (ARABIC_LETTER.test(ch)) ar++;
    else if (/[a-z]/i.test(ch)) latin++;
  }
  const total = ar + latin;
  if (total === 0) return "en";
  if (ar / total > 0.8) return "ar";
  if (latin / total > 0.8) return "en";
  return "mixed";
}

/** Word tokens of normalized text: Arabic or Latin letters and digits, with dotted codes kept whole (3.3.8). */
export function searchTokens(normalized: string): string[] {
  return normalized.match(/[0-9]+(?:\.[0-9]+)+|[\u0621-\u064Aa-z0-9]+/g) ?? [];
}

/** Rough token count for chunk sizing: ~4 characters per token for Latin, ~3 for Arabic. */
export function estimateTokens(text: string): number {
  let ar = 0;
  for (const ch of text) if (ARABIC_LETTER.test(ch)) ar++;
  const other = text.length - ar;
  return Math.max(1, Math.ceil(ar / 3 + other / 4));
}
