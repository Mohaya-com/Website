/**
 * Outbound HTTP for integrations (ServiceNow, Jira, Microsoft Graph, Teams webhooks).
 *
 * Tenant admins type these URLs, so every call goes through one policy: HTTPS only (plain HTTP
 * only for local mocks when the deployment allows it), an optional host allowlist, no redirects
 * (a redirect could carry credentials to another host), a timeout, and a few retries on 429 and
 * 5xx that honour Retry-After. Failures carry a short code the UI translates.
 */

export interface HttpPolicy {
  allowHttp: boolean;
  /** "host" or ".suffix" entries; empty allows any host. */
  allowedHosts: string[];
  timeoutMs?: number;
  /** Swapped in tests. */
  fetch?: typeof fetch;
  /** Delay between retries (tests set it to 0). */
  sleep?: (ms: number) => Promise<void>;
}

export const HTTP_ERROR_CODES = [
  "blocked_url",
  "unreachable",
  "timeout",
  "unauthorized",
  "forbidden",
  "not_found",
  "rate_limited",
  "server_error",
  "bad_response",
] as const;
export type HttpErrorCode = (typeof HTTP_ERROR_CODES)[number];

export class IntegrationHttpError extends Error {
  constructor(
    readonly code: HttpErrorCode,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "IntegrationHttpError";
  }
}

export function hostAllowed(host: string, allowed: string[]): boolean {
  if (!allowed.length) return true;
  const h = host.toLowerCase();
  return allowed.some((a) => (a.startsWith(".") ? h.endsWith(a) || h === a.slice(1) : h === a));
}

/** Parses and checks a URL against the policy; throws `blocked_url` otherwise. */
export function checkUrl(raw: string, policy: HttpPolicy): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new IntegrationHttpError("blocked_url", `Not a valid URL: ${raw.slice(0, 200)}`);
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && policy.allowHttp)) {
    throw new IntegrationHttpError("blocked_url", `Only https:// URLs are allowed (got ${url.protocol})`);
  }
  if (url.username || url.password) throw new IntegrationHttpError("blocked_url", "Put credentials in the secret, not the URL");
  if (!hostAllowed(url.hostname, policy.allowedHosts)) {
    throw new IntegrationHttpError("blocked_url", `${url.hostname} is not in INTEGRATIONS_ALLOWED_HOSTS`);
  }
  return url;
}

/** Joins a base URL (which may carry a path) and a path. */
export function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}

function codeFor(status: number): HttpErrorCode {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "server_error";
  return "bad_response";
}

function retryAfterMs(header: string | null, attempt: number): number {
  const seconds = header ? Number(header) : NaN;
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds, 30) * 1000;
  const date = header ? Date.parse(header) : NaN;
  if (Number.isFinite(date)) return Math.min(Math.max(date - Date.now(), 0), 30_000);
  return Math.min(500 * 2 ** attempt, 8000);
}

export interface HttpResponse<T> {
  status: number;
  headers: Headers;
  body: T;
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  headers?: Record<string, string>;
  /** Sent as JSON. */
  json?: unknown;
  /** Sent as application/x-www-form-urlencoded. */
  form?: Record<string, string>;
  /** Statuses that are not errors (e.g. 404 when deleting). */
  accept?: number[];
  retries?: number;
}

/** One HTTP call under the policy. Returns the parsed JSON body (or null for an empty one). */
export async function request<T = unknown>(rawUrl: string, options: RequestOptions, policy: HttpPolicy): Promise<HttpResponse<T>> {
  const url = checkUrl(rawUrl, policy);
  const doFetch = policy.fetch ?? fetch;
  const sleep = policy.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const retries = options.retries ?? 3;
  const headers: Record<string, string> = { accept: "application/json", ...options.headers };
  let body: string | undefined;
  if (options.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(options.json);
  } else if (options.form) {
    headers["content-type"] = "application/x-www-form-urlencoded";
    body = new URLSearchParams(options.form).toString();
  }

  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await doFetch(url, {
        method: options.method ?? "GET",
        headers,
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(policy.timeoutMs ?? 20_000),
      });
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      if (attempt < retries) {
        await sleep(retryAfterMs(null, attempt));
        continue;
      }
      throw new IntegrationHttpError(
        timedOut ? "timeout" : "unreachable",
        timedOut ? `${url.host} did not answer in time` : `Could not reach ${url.host}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (res.status >= 300 && res.status < 400) {
      throw new IntegrationHttpError("bad_response", `${url.host} answered with a redirect (${res.status}); use the final URL`, res.status);
    }
    const ok = (res.status >= 200 && res.status < 300) || options.accept?.includes(res.status);
    if (!ok) {
      const retryable = res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504;
      if (retryable && attempt < retries) {
        await sleep(retryAfterMs(res.headers.get("retry-after"), attempt));
        continue;
      }
      const text = (await res.text().catch(() => "")).slice(0, 300);
      throw new IntegrationHttpError(codeFor(res.status), `${url.host} answered ${res.status}${text ? `: ${text}` : ""}`, res.status);
    }
    const text = await res.text();
    if (!text) return { status: res.status, headers: res.headers, body: null as T };
    try {
      return { status: res.status, headers: res.headers, body: JSON.parse(text) as T };
    } catch {
      throw new IntegrationHttpError("bad_response", `${url.host} did not answer with JSON`, res.status);
    }
  }
}

export function basicAuth(user: string, password: string): string {
  return `Basic ${Buffer.from(`${user}:${password}`, "utf8").toString("base64")}`;
}

/** "YYYY-MM-DD HH:mm:ss" (or with "/" and without seconds) in a time zone, for query languages. */
export function zonedStamp(date: Date, timeZone: string, style: "servicenow" | "jql"): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  return style === "servicenow"
    ? `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`
    : `${parts.year}/${parts.month}/${parts.day} ${parts.hour}:${parts.minute}`;
}
