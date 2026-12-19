import type { ReactNode } from "react";

/**
 * Rich-text tag for messages that embed text people typed (reasons, notes): `<bdi>{reason}</bdi>`
 * in the catalogue, `t.rich(key, { reason, bdi })` in the page. Isolating the text keeps an English
 * reason from reordering the punctuation and dates of an Arabic sentence, and the other way round.
 */
export const bdi = (chunks: ReactNode) => <bdi>{chunks}</bdi>;
