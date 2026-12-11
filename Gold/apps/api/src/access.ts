/**
 * الرابط الخاص: عند ضبط ACCESS_KEY لا يُفتح التطبيق إلا لمن يحمل الرابط  https://…/?key=<ACCESS_KEY>
 * أول زيارة به تحفظ ملف تعريف HttpOnly ثم تُحوَّل إلى الرابط نفسه دون المفتاح، فلا يبقى في شريط العنوان ولا في السجل.
 * يبقى مفتوحاً فحص الصحة، والملفات التي يطلبها المتصفح دون ملفات تعريف (manifest والأيقونة وعامل الخدمة).
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';

export const ACCESS_COOKIE = 'meyar_access';
const OPEN_PATHS = new Set(['/api/health', '/manifest.webmanifest', '/icon.svg', '/apple-touch-icon.png', '/sw.js']);
const KEY_PARAM = /([?&]key=)[^&#]*/g;

const sha = (s: string) => createHash('sha256').update(s).digest();
const same = (candidate: string, expected: Buffer) => timingSafeEqual(sha(candidate), expected);

/** يخفي قيمة المفتاح من الروابط قبل كتابتها في السجل. */
export function redactKey(url: string): string {
  return url.replace(KEY_PARAM, '$1***');
}

function readCookie(req: FastifyRequest, name: string): string | null {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

const isHttps = (req: FastifyRequest) => req.protocol === 'https' || String(req.headers['x-forwarded-proto'] ?? '').split(',')[0]!.trim() === 'https';

const DENIED_PAGE = `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>معيار · رابط خاص</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0a08;color:#f3ede1;font-family:system-ui,sans-serif;padding:24px}main{max-width:340px;text-align:center;line-height:1.8}h1{color:#e2be6a;font-size:22px;margin:0 0 8px}p{color:#b9b09f;font-size:14px;margin:0}</style></head>
<body><main><h1>معيار</h1><p>هذا التطبيق متاح برابط خاص فقط. افتحه بالرابط الكامل الذي وصلك، والذي يحتوي على مفتاح الدخول.</p></main></body></html>`;

export function accessGate(app: FastifyInstance, key: string, cookieDays: number): void {
  const keyHash = sha(key);
  // ملف التعريف يحمل بصمة المفتاح لا المفتاح نفسه
  const token = createHash('sha256').update(`meyar-access:${key}`).digest('hex');
  const tokenHash = sha(token);

  app.addHook('onRequest', async (req, reply) => {
    reply.header('X-Robots-Tag', 'noindex, nofollow');
    const url = new URL(req.url, 'http://local');
    if (OPEN_PATHS.has(url.pathname)) return;

    const given = url.searchParams.get('key');
    // "+" في الرابط غير المُرمَّز تصل مسافة؛ مفاتيح base64 قد تحتويها
    if (given !== null && same(given.replace(/ /g, '+'), keyHash)) {
      reply.header('Set-Cookie', `${ACCESS_COOKIE}=${token}; Path=/; Max-Age=${Math.round(cookieDays * 86400)}; HttpOnly; SameSite=Lax${isHttps(req) ? '; Secure' : ''}`);
      if (req.method === 'GET' || req.method === 'HEAD') {
        url.searchParams.delete('key');
        return reply.redirect(url.pathname + url.search, 303);
      }
      return;
    }

    const cookie = readCookie(req, ACCESS_COOKIE);
    if (cookie && same(cookie, tokenHash)) return;

    if (url.pathname.startsWith('/api/')) return reply.status(401).send({ error: 'هذا التطبيق متاح برابط خاص فقط' });
    return reply.status(401).type('text/html; charset=utf-8').send(DENIED_PAGE);
  });
}
