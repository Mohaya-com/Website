import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * Local stand-ins for ServiceNow, Jira Service Management, Microsoft Graph and Teams webhooks,
 * for tests and for demos where the real services are out of reach. They implement only what
 * Murshid's clients call, with the same paging, auth checks and status codes. Never deploy them.
 *
 *   /sn/...       ServiceNow Table API     (basic auth or bearer)
 *   /jira/...     Jira REST v2 and v3       (basic auth or bearer)
 *   /login/...    Entra ID token endpoint   (client credentials)
 *   /graph/...    Graph calendar events     (bearer from /login)
 *   /teams/<id>   Workflows webhook         (anyone with the URL)
 */

export interface MockIncident {
  sys_id: string;
  number: string;
  short_description: string;
  description?: string;
  category?: string;
  impact: string;
  urgency: string;
  state: string;
  opened_at: string;
  resolved_at?: string;
  closed_at?: string;
  close_code?: string;
  close_notes?: string;
  assignment_group?: string;
  sys_updated_on: string;
}

export interface MockJiraIssue {
  id: string;
  key: string;
  project: string;
  issuetype: string;
  updated: string;
  fields: Record<string, unknown>;
}

export interface MockGraphEvent {
  id: string;
  mailbox: string;
  body: Record<string, unknown>;
}

export interface IntegrationMocks {
  url: string;
  port: number;
  /** Credentials the mocks accept. */
  credentials: { username: string; password: string; token: string; clientId: string; clientSecret: string };
  servicenow: { incidents: MockIncident[]; requests: string[] };
  jira: { issues: MockJiraIssue[]; requests: string[] };
  graph: { events: Map<string, MockGraphEvent>; tokens: number };
  teams: { posts: Array<{ hook: string; body: unknown }> };
  /** The next `times` requests whose path starts with `prefix` answer `status`. */
  fail(prefix: string, status: number, times?: number): void;
  close(): Promise<void>;
}

export interface MockOptions {
  port?: number;
  host?: string;
  /** The password, API token and client secret the mocks accept. */
  secret: string;
}

function send(res: ServerResponse, status: number, body?: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(body === undefined ? "" : JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

const snStamp = /sys_updated_on>=(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})/;

/** ServiceNow answers display_value=all with { value, display_value } for every field. */
function snRecord(inc: MockIncident, fields: string[] | null): Record<string, { value: string; display_value: string }> {
  const out: Record<string, { value: string; display_value: string }> = {};
  for (const [k, v] of Object.entries(inc)) {
    if (fields && !fields.includes(k)) continue;
    const value = k === "assignment_group" ? (v ? `grp-${String(v).toLowerCase().replace(/\W+/g, "-")}` : "") : String(v ?? "");
    out[k] = { value, display_value: String(v ?? "") };
  }
  return out;
}

function parseJql(jql: string): { project?: string; types: string[]; since?: string } {
  const project = /project = "([^"]+)"/.exec(jql)?.[1];
  const types = [...(/issuetype in \(([^)]*)\)/.exec(jql)?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
  const since = /updated >= "(\d{4})\/(\d{2})\/(\d{2}) (\d{2}):(\d{2})"/.exec(jql);
  return { project, types, since: since ? `${since[1]}-${since[2]}-${since[3]}T${since[4]}:${since[5]}:00Z` : undefined };
}

export async function startIntegrationMocks(options: MockOptions): Promise<IntegrationMocks> {
  const credentials = {
    username: "murshid.integration",
    password: options.secret,
    token: options.secret,
    clientId: "00000000-0000-4000-8000-00000000c1d0",
    clientSecret: options.secret,
  };
  const basic = `Basic ${Buffer.from(`${credentials.username}:${credentials.password}`).toString("base64")}`;
  const jiraBasic = `Basic ${Buffer.from(`integration@demobank.example:${credentials.token}`).toString("base64")}`;
  const failures: Array<{ prefix: string; status: number; times: number }> = [];
  const graphTokens = new Set<string>();

  const state = {
    servicenow: { incidents: [] as MockIncident[], requests: [] as string[] },
    jira: { issues: [] as MockJiraIssue[], requests: [] as string[] },
    graph: { events: new Map<string, MockGraphEvent>(), tokens: 0 },
    teams: { posts: [] as Array<{ hook: string; body: unknown }> },
  };

  const server: Server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? "/", "http://mock");
      const path = url.pathname;
      const failure = failures.find((f) => path.startsWith(f.prefix) && f.times > 0);
      if (failure) {
        failure.times -= 1;
        return send(res, failure.status, { error: "injected failure" }, failure.status === 429 ? { "retry-after": "0" } : {});
      }
      const auth = req.headers.authorization ?? "";

      // ── ServiceNow ──
      const sn = /^\/sn\/api\/now\/table\/(\w+)$/.exec(path);
      if (sn && req.method === "GET") {
        state.servicenow.requests.push(url.search);
        if (auth !== basic && auth !== `Bearer ${credentials.token}`) return send(res, 401, { error: { message: "User Not Authenticated" } });
        if (sn[1] !== "incident") return send(res, 403, { error: { message: "ACL" } });
        const since = snStamp.exec(url.searchParams.get("sysparm_query") ?? "")?.[1];
        const fields = url.searchParams.get("sysparm_fields")?.split(",") ?? null;
        const all = state.servicenow.incidents
          .filter((i) => !since || i.sys_updated_on >= since)
          .sort((a, b) => a.sys_updated_on.localeCompare(b.sys_updated_on));
        const offset = Number(url.searchParams.get("sysparm_offset") ?? 0);
        const limit = Number(url.searchParams.get("sysparm_limit") ?? 10000);
        const page = all.slice(offset, offset + limit).map((i) => snRecord(i, fields));
        return send(res, 200, { result: page }, { "x-total-count": String(all.length) });
      }

      // ── Jira ──
      const jira = /^\/jira\/rest\/api\/(2|3)\/(.+)$/.exec(path);
      if (jira) {
        state.jira.requests.push(`${req.method} ${path}`);
        if (auth !== jiraBasic && auth !== `Bearer ${credentials.token}`) return send(res, 401, { errorMessages: ["Unauthorized"] });
        const [, version, rest] = jira;
        if (rest === "myself") return send(res, 200, { displayName: "QUPETra Integration", emailAddress: "integration@demobank.example" });
        const project = /^project\/(.+)$/.exec(rest!);
        if (project) {
          const key = decodeURIComponent(project[1]!);
          return state.jira.issues.some((i) => i.project === key) || key === "ITSM"
            ? send(res, 200, { key, name: `${key} service desk` })
            : send(res, 404, { errorMessages: ["No project could be found"] });
        }
        if ((version === "2" && rest === "search") || (version === "3" && rest === "search/jql")) {
          const body = JSON.parse((await readBody(req)) || "{}") as {
            jql?: string;
            startAt?: number;
            maxResults?: number;
            nextPageToken?: string;
          };
          const q = parseJql(body.jql ?? "");
          const all = state.jira.issues
            .filter((i) => (!q.project || i.project === q.project) && (!q.types.length || q.types.includes(i.issuetype)))
            .filter((i) => !q.since || i.updated >= q.since)
            .sort((a, b) => a.updated.localeCompare(b.updated));
          const max = body.maxResults ?? 50;
          const start = version === "3" ? Number(body.nextPageToken ?? 0) : (body.startAt ?? 0);
          const issues = all.slice(start, start + max).map((i) => ({
            id: i.id,
            key: i.key,
            fields: { ...i.fields, updated: i.updated, issuetype: { name: i.issuetype }, project: { key: i.project } },
          }));
          if (version === "3") {
            const next = start + max < all.length ? String(start + max) : undefined;
            return send(res, 200, { issues, ...(next ? { nextPageToken: next } : { isLast: true }) });
          }
          return send(res, 200, { issues, startAt: start, maxResults: max, total: all.length });
        }
        return send(res, 404, { errorMessages: ["Not found"] });
      }

      // ── Entra ID token ──
      if (/^\/login\/[^/]+\/oauth2\/v2\.0\/token$/.test(path) && req.method === "POST") {
        const form = new URLSearchParams(await readBody(req));
        if (form.get("grant_type") !== "client_credentials") return send(res, 400, { error: "unsupported_grant_type" });
        if (form.get("client_id") !== credentials.clientId || form.get("client_secret") !== credentials.clientSecret) {
          return send(res, 401, { error: "invalid_client" });
        }
        const token = randomUUID();
        graphTokens.add(token);
        state.graph.tokens += 1;
        return send(res, 200, { token_type: "Bearer", expires_in: 3599, access_token: token });
      }

      // ── Graph calendar ──
      const graph = /^\/graph\/v1\.0\/users\/([^/]+)\/(calendar|events)(?:\/([^/]+))?$/.exec(path);
      if (graph) {
        if (!graphTokens.has(auth.replace(/^Bearer /, ""))) return send(res, 401, { error: { code: "InvalidAuthenticationToken" } });
        const mailbox = decodeURIComponent(graph[1]!).toLowerCase();
        if (graph[2] === "calendar" && req.method === "GET") return send(res, 200, { id: "cal-1", name: "Calendar" });
        if (graph[2] === "events" && !graph[3] && req.method === "POST") {
          const body = JSON.parse(await readBody(req)) as Record<string, unknown>;
          const id = `evt-${randomUUID()}`;
          state.graph.events.set(id, { id, mailbox, body });
          return send(res, 201, { id, ...body });
        }
        const id = graph[3] ? decodeURIComponent(graph[3]) : "";
        const existing = state.graph.events.get(id);
        if (!existing || existing.mailbox !== mailbox) return send(res, 404, { error: { code: "ErrorItemNotFound" } });
        if (req.method === "PATCH") {
          existing.body = { ...existing.body, ...(JSON.parse(await readBody(req)) as Record<string, unknown>) };
          return send(res, 200, { id, ...existing.body });
        }
        if (req.method === "DELETE") {
          state.graph.events.delete(id);
          return send(res, 204);
        }
      }

      // ── Teams Workflows webhook ──
      const teams = /^\/teams\/([\w-]+)$/.exec(path);
      if (teams && req.method === "POST") {
        state.teams.posts.push({ hook: teams[1]!, body: JSON.parse(await readBody(req)) });
        return send(res, 202);
      }

      send(res, 404, { error: "not found" });
    })().catch((error: unknown) => send(res, 500, { error: String(error) }));
  });

  await new Promise<void>((resolve) => server.listen(options.port ?? 0, options.host ?? "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://${options.host ?? "127.0.0.1"}:${port}`,
    port,
    credentials,
    ...state,
    fail(prefix, status, times = 1) {
      failures.push({ prefix, status, times });
    },
    close: () => new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}
