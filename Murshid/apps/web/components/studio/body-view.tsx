import type { TemplateBody } from "@murshid/core/templates";
import { pickText, type Locale } from "@murshid/shared";
import type { ReactNode } from "react";

const TOKEN = /(\{\{\s*[a-z][a-z0-9_]*\s*\}\}|\[\[[a-z][a-z0-9_]*\]\])/g;

/** Text with placeholders ({{name}}) and missing values ([[name]]) marked. */
function marked(text: string, labels: Record<string, string>): ReactNode[] {
  return text.split(TOKEN).map((part, i) => {
    const m = /^(?:\{\{\s*([a-z0-9_]+)\s*\}\}|\[\[([a-z0-9_]+)\]\])$/.exec(part);
    if (!m) return part;
    const name = (m[1] ?? m[2])!;
    return (
      <mark key={i} className="rounded-sm bg-amber-100 px-1 text-amber-900">
        {labels[name] ?? name}
      </mark>
    );
  });
}

/** A template or document body in one language, section by section. */
export function BodyView({ body, locale, labels = {} }: { body: TemplateBody; locale: Locale; labels?: Record<string, string> }) {
  return (
    <div className="flex flex-col gap-5">
      {body.sections.map((s, i) => (
        <section key={s.key} aria-labelledby={`sec-${s.key}`} className="flex flex-col gap-2">
          <h3 id={`sec-${s.key}`} className="text-sm font-semibold text-navy-900">
            {i + 1}. {pickText(s.heading, locale)}
          </h3>
          {pickText(s.body, locale)
            .split("\n")
            .map((p) => p.trim())
            .filter(Boolean)
            .map((p, j) => (
              <p key={j} dir="auto" className="text-sm leading-7">
                {marked(p, labels)}
              </p>
            ))}
          {s.table ? (
            <div className="relative overflow-x-auto rounded-md border border-border" role="region" aria-label={pickText(s.heading, locale)} tabIndex={0}>
              <table className="w-full text-xs">
                <thead className="bg-muted">
                  <tr>
                    {s.table.headers.map((h, k) => (
                      <th key={k} scope="col" className="px-3 py-2 text-start font-semibold">
                        {pickText(h, locale)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {s.table.rows.map((row, r) => (
                    <tr key={r}>
                      {row.map((c, k) => (
                        <td key={k} className="px-3 py-2 align-top" dir="auto">
                          {marked(pickText(c, locale), labels)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      ))}
    </div>
  );
}
