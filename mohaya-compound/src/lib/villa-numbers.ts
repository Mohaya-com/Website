import { toLatinDigits } from "@/lib/digits";

/** "121-125, 130, A-1" → ["121","122",…,"130","A-1"]. Ranges are capped at 200 villas. */
export function parseVillaNumbers(input: string): string[] | null {
  const out = new Set<string>();
  for (const part of toLatinDigits(input).toUpperCase().split(/[,\s،]+/).filter(Boolean)) {
    const range = part.match(/^(\d{1,6})-(\d{1,6})$/);
    if (range) {
      const [a, b] = [Number(range[1]), Number(range[2])];
      if (b < a || b - a >= 200) return null;
      for (let n = a; n <= b; n++) out.add(String(n));
    } else if (/^[0-9A-Z-]{1,10}$/.test(part)) out.add(part);
    else return null;
  }
  return out.size && out.size <= 200 ? [...out] : null;
}
