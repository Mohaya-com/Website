/** طلبات HTTP للمصادر الخارجية: مهلة، ومحاولة إضافية عند أخطاء الشبكة أو الخادم، دون إعادة عند رفض صريح (4xx). */
import { SourceError } from './parse';

export interface RequestOpts {
  method?: 'GET' | 'POST';
  body?: string;
  headers?: Record<string, string>;
}

export interface Fetcher {
  text(url: string, opts?: RequestOpts): Promise<string>;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function httpFetcher(userAgent: string, timeoutMs: number, retries = 1): Fetcher {
  return {
    async text(url, opts = {}) {
      const host = new URL(url).host;
      let last: unknown;
      for (let i = 0; i <= retries; i++) {
        try {
          const r = await fetch(url, {
            method: opts.method ?? 'GET',
            body: opts.body,
            headers: { 'user-agent': userAgent, accept: 'application/json, text/csv, text/html;q=0.9, */*;q=0.8', ...opts.headers },
            signal: AbortSignal.timeout(timeoutMs),
          });
          if (r.status >= 400 && r.status < 500) throw new SourceError(`${host}: HTTP ${r.status}`);
          if (!r.ok) throw new Error(`${host}: HTTP ${r.status}`);
          return await r.text();
        } catch (e) {
          last = e;
          if (e instanceof SourceError) break;
          if (i < retries) await sleep(800 * (i + 1));
        }
      }
      if (last instanceof Error && !(last instanceof SourceError)) throw new SourceError(`${host}: ${last.name === 'TimeoutError' ? 'انتهت المهلة' : last.message}`);
      throw last;
    },
  };
}

export async function getJson(f: Fetcher, url: string, opts?: RequestOpts): Promise<unknown> {
  const t = await f.text(url, opts);
  try {
    return JSON.parse(t);
  } catch {
    throw new SourceError(`${new URL(url).host}: رد ليس JSON`);
  }
}
