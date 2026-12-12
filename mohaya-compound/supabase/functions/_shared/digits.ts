// Kept in sync with src/lib/digits.ts (a unit test compares both).
const ARABIC_INDIC = "٠١٢٣٤٥٦٧٨٩";
const EASTERN_ARABIC = "۰۱۲۳۴۵۶۷۸۹";

export function toLatinDigits(input: string): string {
  let out = "";
  for (const ch of input) {
    const a = ARABIC_INDIC.indexOf(ch);
    if (a >= 0) { out += String(a); continue; }
    const e = EASTERN_ARABIC.indexOf(ch);
    if (e >= 0) { out += String(e); continue; }
    out += ch;
  }
  return out;
}

export function normalizeSaudiMobile(input: string): string | null {
  const digits = toLatinDigits(input).replace(/[\s\-()]/g, "");
  const m = /^(?:\+?966|00966|0)?(5\d{8})$/.exec(digits);
  return m ? `+966${m[1]}` : null;
}
