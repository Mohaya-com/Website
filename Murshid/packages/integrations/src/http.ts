import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { BlockList, isIP } from "node:net";
import { Agent } from "undici";

/**
 * Outbound HTTP for integrations (ServiceNow, Jira, Microsoft Graph, Teams webhooks).
 *
 * Tenant admins type these URLs, so every call goes through one policy (ADR 0025):
 * - HTTPS only. Plain HTTP only when the deployment allows it, and then only to this machine
 *   (loopback), for the local mocks.
 * - No private, loopback, link-local or other non-public addresses, unless the host is named in
 *   the deployment's allowlist (an on-premises Jira on 10.x, say). The address is checked when the
 *   connection opens, so a DNS answer that changes after the check can't get round it.
 * - An optional host allowlist; no redirects (a redirect could carry credentials to another host);
 *   a timeout; a few retries on 429 and 5xx that honour Retry-After.
 * Failures carry a short code the UI translates.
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
  return hostListed(host, allowed);
}

/** Whether the allowlist names the host (exactly or by a ".suffix" entry). */
function hostListed(host: string, allowed: string[]): boolean {
  const h = host.toLowerCase();
  return allowed.some((a) => (a.startsWith(".") ? h.endsWith(a) || h === a.slice(1) : h === a));
}

// IPv4 rules also match IPv4-mapped IPv6 addresses (::ffff:10.0.0.1), so those need no rule.
const NON_PUBLIC = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  NON_PUBLIC.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of [
  ["::", 127],
  ["64:ff9b::", 96],
  ["100::", 64],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const)
  NON_PUBLIC.addSubnet(net, prefix, "ipv6");

const LOOPBACK = new BlockList();
LOOPBACK.addSubnet("127.0.0.0", 8, "ipv4");
LOOPBACK.addAddress("::1", "ipv6");

const family = (ip: string) => (isIP(ip) === 6 ? "ipv6" : "ipv4");

/** A globally routable address (not private, loopback, link-local, reserved or multicast). */
export function isPublicAddress(ip: string): boolean {
  return isIP(ip) !== 0 && !NON_PUBLIC.check(ip, family(ip));
}

export function isLoopbackAddress(ip: string): boolean {
  return isIP(ip) !== 0 && LOOPBACK.check(ip, family(ip));
}

/** Which addresses a request to this URL may connect to. */
type Reach = "public" | "any" | "loopback";

function reachFor(url: URL, policy: HttpPolicy): Reach {
  if (url.protocol === "http:") return "loopback";
  return policy.allowedHosts.length && hostListed(url.hostname, policy.allowedHosts) ? "any" : "public";
}

function addressAllowed(ip: string, reach: Reach): boolean {
  return reach === "any" || (reach === "loopback" ? isLoopbackAddress(ip) : isPublicAddress(ip));
}

const BLOCKED = "MURSHID_BLOCKED_ADDRESS";

/** One connection pool per reach, each checking every address DNS returns before connecting. */
const agents = new Map<Reach, Agent>();
function agentFor(reach: Reach): Agent {
  let agent = agents.get(reach);
  if (!agent) {
    const lookup = (hostname: string, options: { all?: boolean } & Record<string, unknown>, callback: (...args: unknown[]) => void) => {
      dnsLookup(hostname, { ...options, all: true }, (error, addresses: LookupAddress[]) => {
        if (error) return callback(error);
        const bad = addresses.find((a) => !addressAllowed(a.address, reach));
        if (bad || !addresses.length) {
          const reason = Object.assign(new Error(`${hostname} resolves to ${bad?.address ?? "no address"}, which integrations may not reach`), { code: BLOCKED });
          return callback(reason);
        }
        if (options.all) return callback(null, addresses);
        return callback(null, addresses[0]!.address, addresses[0]!.family);
      });
    };
    agent = new Agent({ connect: { lookup } as never });
    agents.set(reach, agent);
  }
  return agent;
}

function blockedCause(error: unknown): string | null {
  for (let e: unknown = error, i = 0; e && i < 5; e = (e as { cause?: unknown }).cause, i++) {
    if ((e as { code?: string }).code === BLOCKED) return (e as Error).message;
  }
  return null;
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
  // An IP address in the URL is checked here (no DNS lookup happens for it); names are checked
  // when the connection opens.
  const literal = url.hostname.replace(/^\[|\]$/g, "");
  const reach = reachFor(url, policy);
  if (isIP(literal) && !addressAllowed(literal, reach)) {
    throw new IntegrationHttpError(
      "blocked_url",
      reach === "loopback" ? "Plain http:// is allowed only to this machine (local mocks)" : `${literal} is not a public address`,
    );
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
        // Node's fetch takes an undici dispatcher; the agent checks the addresses it connects to.
        dispatcher: agentFor(reachFor(url, policy)),
      } as RequestInit);
    } catch (error) {
      const blocked = blockedCause(error);
      if (blocked) throw new IntegrationHttpError("blocked_url", blocked);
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
