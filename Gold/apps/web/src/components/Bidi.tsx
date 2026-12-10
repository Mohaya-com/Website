import { Fragment } from 'react';

/** أرقام وأسعار ونطاقات داخل نص عربي (مثل 4.00–4.25% أو $3,724) تُعرض باتجاه LTR كي لا تنقلب. */
const NUM = /[+−-]?\$?\d[\d,.]*(?:\s?[–-]\s?\$?\d[\d,.]*)?%?/g;

export function Bidi({ text }: { text: string }) {
  const parts: (string | { n: string })[] = [];
  let last = 0;
  for (const m of text.matchAll(NUM)) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    parts.push({ n: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return (
    <>
      {parts.map((p, i) =>
        typeof p === 'string' ? (
          <Fragment key={i}>{p}</Fragment>
        ) : (
          <bdi key={i} dir="ltr">
            {p.n}
          </bdi>
        ),
      )}
    </>
  );
}
