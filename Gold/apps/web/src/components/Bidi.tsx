import { Fragment } from 'react';

/**
 * أرقام وأسعار ونطاقات وأوقات داخل نص عربي (مثل 4.00–4.25% أو $3,724 أو 16:30 أو 1.4×) تُعرض باتجاه LTR كي لا تنقلب.
 * النقطة والنقطتان تُعدّان جزءاً من الرقم فقط إن تلاهما رقم، فلا تُسحب علامة نهاية الجملة داخله.
 */
const D = String.raw`\$?\d(?:[\d,]|[.:](?=\d))*`;
const NUM = new RegExp(String.raw`[+−-]?${D}(?:\s?[–-]\s?${D})?[%×]?`, 'g');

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
