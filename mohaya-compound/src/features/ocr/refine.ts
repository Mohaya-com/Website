/**
 * Second pass over Tesseract's words: re-read numbers (ID, dates) glyph by glyph on the device,
 * because the Arabic model misreads Arabic-Indic digits. Returns the page text with fixed numbers.
 */
import { alternatives, bestOf, readDigitBox, type Box } from "./digits";
import { isValidSaudiId, normalizeDigits } from "./parse";

export interface OcrWord { text: string; bbox: Box }
export interface OcrLine { text: string; words: OcrWord[] }

const DIGITISH = /[0-9٠-٩۰-۹]/g;

function validDate(s: string): boolean {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s) ?? /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(s);
  if (!m) return false;
  const [a, b, c] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const [y, mo, d] = m[1]!.length === 4 ? [a, b, c] : [c, b, a];
  return mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && ((y >= 1900 && y <= 2100) || (y >= 1350 && y <= 1500));
}

/** Pick the best re-reading of one word, or null to keep Tesseract's text. */
export function chooseReading(original: string, arabic: string[], latin: string[], arabicFirst: boolean): string | null {
  const orig = normalizeDigits(original).replace(/[^\d/]/g, "");
  if (isValidSaudiId(orig) || validDate(orig)) return null; // already good
  const lists = (arabicFirst ? [arabic, latin] : [latin, arabic]).map((l) => l.map((s) => normalizeDigits(s).replace(/\./g, "")));
  const looksLikeDate = (lists[0]![0] ?? "").split("/").length >= 3;
  if (looksLikeDate) {
    for (const l of lists) for (const s of l.slice(0, 40)) if (validDate(s)) return s;
    return null;
  }
  for (const l of lists) for (const s of l) if (!s.includes("/") && isValidSaudiId(s)) return s;
  for (const l of lists) for (const s of l.slice(0, 40)) if (validDate(s)) return s;
  const best = lists[0]![0] ?? "";
  if (/^\d{10}$/.test(best)) return best;
  return null;
}

export function refineText(canvas: HTMLCanvasElement, lines: OcrLine[]): string {
  return lines
    .map((line) => {
      let text = line.text.replace(/\n$/, "");
      for (const w of line.words) {
        const digits = w.text.match(DIGITISH)?.length ?? 0;
        // OCR may drop many Arabic-Indic digits ("٣١/٠٥/٢٠٣٠" -> "6/1/4"), so any word with two digits
        // or a date slash is worth a second look.
        if (digits < 2 && !w.text.includes("/")) continue;
        const r = readDigitBox(canvas, w.bbox);
        if (!r || r.arabic.length < 6) continue;
        const pick = chooseReading(w.text, alternatives(r.arabic), alternatives(r.latin), r.arabicScore >= r.latinScore);
        if (pick && text.includes(w.text)) text = text.replace(w.text, pick);
      }
      return text;
    })
    .join("\n");
}

export { bestOf };
