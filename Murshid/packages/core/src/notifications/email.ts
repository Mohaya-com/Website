import {
  direction,
  notificationText,
  type Locale,
  type NotificationPayload,
  type NotificationType,
} from "@murshid/shared";

/**
 * Email templates (docs/ARCHITECTURE.md §15): one HTML layout, right-to-left for Arabic, with
 * inline styles because mail clients ignore style sheets. Every message also has a plain-text
 * part. The reader's language leads; a one-line note in the other language follows.
 */

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface EmailContent {
  subject: string;
  html: string;
  text: string;
}

const CHROME = {
  ar: {
    open: "فتح في كيوبترا",
    preferences: "إدارة الإشعارات",
    footer: "رسالة آلية من كيوبترا. لا ترد على هذا البريد.",
    other: "This message is also available in English in QUPETra.",
  },
  en: {
    open: "Open in QUPETra",
    preferences: "Notification settings",
    footer: "An automatic message from QUPETra. Please don't reply.",
    other: "هذه الرسالة متاحة بالعربية في كيوبترا.",
  },
} as const;

export interface LayoutInput {
  locale: Locale;
  heading: string;
  /** Paragraphs of plain text (escaped here). */
  paragraphs: string[];
  /** Optional rows rendered as a simple list. */
  items?: Array<{ text: string; href?: string; meta?: string }>;
  action?: { label: string; href: string };
  appUrl: string;
}

export function renderLayout(input: LayoutInput): { html: string; text: string } {
  const dir = direction(input.locale);
  const align = dir === "rtl" ? "right" : "left";
  const chrome = CHROME[input.locale];
  const font =
    input.locale === "ar" ? "Tahoma, 'Segoe UI', Arial, sans-serif" : "'Segoe UI', Helvetica, Arial, sans-serif";
  const paras = input.paragraphs
    .filter(Boolean)
    .map((p) => `<p style="margin:0 0 12px;line-height:1.7">${escapeHtml(p)}</p>`)
    .join("");
  const items = input.items?.length
    ? `<ul style="margin:0 0 16px;padding-${align === "right" ? "right" : "left"}:20px;line-height:1.8">${input.items
        .map((i) => {
          const label = i.href
            ? `<a href="${escapeHtml(i.href)}" style="color:#0b1f4b">${escapeHtml(i.text)}</a>`
            : escapeHtml(i.text);
          return `<li><bdi>${label}</bdi>${i.meta ? ` <span style="color:#5b6770">· ${escapeHtml(i.meta)}</span>` : ""}</li>`;
        })
        .join("")}</ul>`
    : "";
  const action = input.action
    ? `<p style="margin:20px 0"><a href="${escapeHtml(input.action.href)}" style="background:#0b1f4b;color:#ffffff;padding:10px 18px;border-radius:6px;text-decoration:none;display:inline-block">${escapeHtml(input.action.label)}</a></p>`
    : "";
  const html = `<!doctype html>
<html lang="${input.locale}" dir="${dir}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(input.heading)}</title></head>
<body style="margin:0;background:#f4f6f8;font-family:${font};color:#1d2a33">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f6f8;padding:24px 0">
<tr><td align="center">
<table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:8px;text-align:${align}" dir="${dir}">
<tr><td style="padding:20px 28px;border-bottom:1px solid #e3e8ec;font-weight:bold;color:#0b1f4b">كيوبترا · QUPETra</td></tr>
<tr><td style="padding:24px 28px">
<h1 style="font-size:18px;margin:0 0 16px">${escapeHtml(input.heading)}</h1>
${paras}${items}${action}
</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #e3e8ec;font-size:12px;color:#5b6770">
<p style="margin:0 0 6px">${escapeHtml(chrome.footer)} <a href="${escapeHtml(`${input.appUrl}/settings/notifications`)}" style="color:#0b1f4b">${escapeHtml(chrome.preferences)}</a></p>
<p style="margin:0" dir="${dir === "rtl" ? "ltr" : "rtl"}" lang="${input.locale === "ar" ? "en" : "ar"}">${escapeHtml(chrome.other)}</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
  const text = [
    input.heading,
    "",
    ...input.paragraphs.filter(Boolean),
    ...(input.items?.length ? ["", ...input.items.map((i) => `- ${i.text}${i.meta ? ` (${i.meta})` : ""}${i.href ? `\n  ${i.href}` : ""}`)] : []),
    ...(input.action ? ["", `${input.action.label}: ${input.action.href}`] : []),
    "",
    "--",
    chrome.footer,
    `${chrome.preferences}: ${input.appUrl}/settings/notifications`,
  ].join("\n");
  return { html, text };
}

export function renderNotificationEmail(
  type: NotificationType,
  payload: NotificationPayload,
  locale: Locale,
  appUrl: string,
): EmailContent {
  const { title, body } = notificationText(type, payload, locale);
  const { html, text } = renderLayout({
    locale,
    heading: title,
    paragraphs: [body],
    action: { label: CHROME[locale].open, href: `${appUrl}${payload.link}` },
    appUrl,
  });
  return { subject: title, html, text };
}
