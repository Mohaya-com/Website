const ARABIC_INDIC = "٠١٢٣٤٥٦٧٨٩";
const EASTERN_ARABIC = "۰۱۲۳۴۵۶۷۸۹";

/** Converts Arabic-Indic and Eastern Arabic (Persian) digits to ASCII digits. */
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

/** Normalises a Saudi mobile number to E.164 (+9665XXXXXXXX). Returns null if invalid. */
export function normalizeSaudiMobile(input: string): string | null {
  const digits = toLatinDigits(input).replace(/[\s\-()]/g, "");
  const m = /^(?:\+?966|00966|0)?(5\d{8})$/.exec(digits);
  return m ? `+966${m[1]}` : null;
}

/** Masks an identity number, keeping only the last 4 digits: ••••••1234 */
export function maskIdentity(id: string): string {
  const d = toLatinDigits(id).replace(/\D/g, "");
  if (d.length <= 4) return "••••";
  return "•".repeat(d.length - 4) + d.slice(-4);
}
