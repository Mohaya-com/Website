import { pickText, type Locale } from "@murshid/shared";
import { Badge, cn } from "@murshid/ui";
import { useLocale, useTranslations } from "next-intl";
import { Fragment, type ReactNode } from "react";

export interface CitationLike {
  n: number;
  quote: string;
  available: boolean;
  sourceTitle: unknown;
  publisher: unknown;
  documentTitle: string | null;
  sectionPath: string | null;
  pageStart: number | null;
  pageEnd: number | null;
  kind: "verbatim" | "summary" | null;
}

/** Same split as core's uncitedParagraphs(), so the indexes line up. */
function blocks(text: string): string[] {
  return text.split(/\n{2,}|\n(?=- )/);
}

function inline(text: string, anchor: string, known: Set<number>): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|\[\d{1,3}\])/g);
  return parts.map((part, i) => {
    const bold = /^\*\*([^*]+)\*\*$/.exec(part);
    if (bold) return <strong key={i}>{bold[1]}</strong>;
    const cite = /^\[(\d{1,3})\]$/.exec(part);
    if (cite) {
      const n = Number(cite[1]);
      return known.has(n) ? (
        <sup key={i}>
          <a href={`#${anchor}-${n}`} className="font-semibold text-accent no-underline hover:underline">
            [{n}]
          </a>
        </sup>
      ) : (
        <Fragment key={i}>{part}</Fragment>
      );
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

/** Renders an AI answer: paragraphs, "- " lists, **bold**, and [n] markers linked to the sources. */
export function AnswerText({
  text,
  citations,
  uncited = [],
  anchor,
}: {
  text: string;
  citations: CitationLike[];
  uncited?: number[];
  anchor: string;
}) {
  const t = useTranslations("ai");
  const known = new Set(citations.map((c) => c.n));
  const flagged = new Set(uncited);
  return (
    <div className="flex flex-col gap-2 leading-relaxed">
      {blocks(text).map((block, i) => {
        const trimmed = block.trim();
        if (!trimmed) return null;
        const item = trimmed.startsWith("- ");
        const lines = trimmed.split("\n");
        return (
          <div key={i} className={cn(item && "flex gap-2 ps-2")}>
            {item ? <span aria-hidden>•</span> : null}
            <p className="flex-1 whitespace-pre-line">
              {lines.map((line, j) => (
                <Fragment key={j}>
                  {j > 0 ? "\n" : null}
                  {inline(item && j === 0 ? line.slice(2) : line, anchor, known)}
                </Fragment>
              ))}
              {flagged.has(i) ? (
                <Badge variant="muted" className="ms-2 align-middle">
                  {t("uncited")}
                </Badge>
              ) : null}
            </p>
          </div>
        );
      })}
    </div>
  );
}

export function CitationList({ citations, anchor }: { citations: CitationLike[]; anchor: string }) {
  const t = useTranslations("ai");
  const locale = useLocale() as Locale;
  if (!citations.length) return null;
  return (
    <section aria-label={t("sources")} className="flex flex-col gap-2 border-t border-border pt-3">
      <h3 className="text-xs font-semibold text-muted-foreground">{t("sources")}</h3>
      <ol className="flex flex-col gap-2 text-sm">
        {citations.map((c) => {
          const pages =
            c.pageStart != null
              ? c.pageEnd != null && c.pageEnd !== c.pageStart
                ? t("pages", { from: c.pageStart, to: c.pageEnd })
                : t("page", { page: c.pageStart })
              : null;
          return (
            <li key={c.n} id={`${anchor}-${c.n}`} className="scroll-mt-24 rounded-md bg-muted px-3 py-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold text-accent">[{c.n}]</span>
                {c.available ? (
                  <>
                    <span className="font-medium">{pickText(c.sourceTitle, locale)}</span>
                    {c.publisher ? <span className="text-muted-foreground">· {pickText(c.publisher, locale)}</span> : null}
                    {c.documentTitle ? <span className="text-muted-foreground">· {c.documentTitle}</span> : null}
                    {c.sectionPath ? <span className="text-muted-foreground">· {c.sectionPath}</span> : null}
                    {pages ? <span className="text-muted-foreground">· {pages}</span> : null}
                    {c.kind === "summary" ? <Badge variant="warning">{t("summaryOnly")}</Badge> : null}
                  </>
                ) : (
                  <span className="text-muted-foreground">{t("sourceGone")}</span>
                )}
              </div>
              {c.quote ? (
                <blockquote className="mt-1 border-s-2 border-teal-500 ps-3 text-muted-foreground">{c.quote}</blockquote>
              ) : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
