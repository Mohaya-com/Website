/** Zero-width non-joiner: keeps two Arabic initials from joining into one shape (ل + س ≠ لس). */
const ZWNJ = "\u200c";

/**
 * Initials for an avatar: the first letter of the first two words, skipping the Arabic definite
 * article ("السبيعي" gives س, not ا) and kept apart so Arabic letters don't join.
 */
export function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => (word.length > 3 && word.startsWith("ال") ? word[2] : word[0]))
    .join(ZWNJ);
}
