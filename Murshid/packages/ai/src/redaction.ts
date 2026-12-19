/**
 * Masks personal data before text goes to an external AI provider (docs/ARCHITECTURE.md §10):
 * Saudi national ID and iqama numbers, Saudi IBANs, mobile and landline numbers, email
 * addresses, and the names of people in the tenant's directory. Western and Eastern Arabic
 * digits are both matched.
 */
const D = "[0-9\u0660-\u0669\u06F0-\u06F9]";

const PATTERNS: Array<{ label: string; re: RegExp }> = [
  { label: "EMAIL", re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g },
  // SA + 2 check digits + 20 digits (BBAN), optionally grouped by spaces.
  { label: "IBAN", re: new RegExp(`\\bSA${D}{2}(?:[ ]?${D}){20}\\b`, "gi") },
  // +966 / 00966 / 0 then 5 and 8 digits (mobile) or 1x and 7 digits (landline).
  { label: "PHONE", re: new RegExp(`(?:\\+|00)?(?:966[ -]?|0)(?:5${D}(?:[ -]?${D}){7}|1${D}(?:[ -]?${D}){7})(?!${D})`, "g") },
  // National ID (starts with 1) and iqama (starts with 2): 10 digits.
  { label: "NATIONAL_ID", re: new RegExp(`(?<!${D})[12\u0661\u0662]${D}{9}(?!${D})`, "g") },
];

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export interface RedactionResult {
  text: string;
  count: number;
}

/**
 * Replaces matches with [EMAIL], [IBAN], [PHONE], [NATIONAL_ID] or [NAME]. `names` are full
 * names from the tenant's directory; names shorter than four characters are ignored to avoid
 * masking ordinary words.
 */
export function redact(text: string, names: readonly string[] = []): RedactionResult {
  let count = 0;
  let out = text;
  for (const { label, re } of PATTERNS) {
    out = out.replace(re, () => {
      count++;
      return `[${label}]`;
    });
  }
  const usable = [...new Set(names.map((n) => n.trim()).filter((n) => n.length >= 4))].sort(
    (a, b) => b.length - a.length,
  );
  if (usable.length > 0) {
    const re = new RegExp(`(?<![\\p{L}])(?:${usable.map(escapeRegExp).join("|")})(?![\\p{L}])`, "giu");
    out = out.replace(re, () => {
      count++;
      return "[NAME]";
    });
  }
  return { text: out, count };
}
