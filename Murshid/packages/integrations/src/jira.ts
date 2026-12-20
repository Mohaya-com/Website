import { basicAuth, joinUrl, request, zonedStamp, type HttpPolicy } from "./http";
import { SYNC_OVERLAP_MS } from "./servicenow";

/**
 * Jira Service Management client (read-only). Data Center uses REST API v2 with a personal
 * access token and startAt paging; Cloud uses the v3 enhanced search (/search/jql) with an
 * account email and API token and nextPageToken paging. Descriptions in v3 are Atlassian
 * Document Format and are flattened to text.
 */

export type JiraAuth = { type: "basic"; email: string; apiToken: string } | { type: "bearer"; token: string };

export interface JiraConfig {
  baseUrl: string;
  deployment: "cloud" | "datacenter";
  auth: JiraAuth;
  pageSize?: number;
  /** Time zone of the integration user in Jira (JQL dates are read in it). */
  timeZone?: string;
  policy: HttpPolicy;
}

export interface JiraIssue {
  id: string;
  key: string;
  fields: Record<string, unknown>;
}

export class JiraClient {
  constructor(private readonly cfg: JiraConfig) {}

  private get api(): string {
    return this.cfg.deployment === "cloud" ? "rest/api/3" : "rest/api/2";
  }

  private headers(): Record<string, string> {
    const a = this.cfg.auth;
    return { authorization: a.type === "basic" ? basicAuth(a.email, a.apiToken) : `Bearer ${a.token}` };
  }

  /** Proves the credentials and that the project is visible to them. */
  async test(projectKey: string): Promise<{ account: string; project: string }> {
    const me = await request<{ displayName?: string; name?: string; emailAddress?: string }>(
      joinUrl(this.cfg.baseUrl, `${this.api}/myself`),
      { headers: this.headers(), retries: 0 },
      this.cfg.policy,
    );
    const project = await request<{ key?: string; name?: string }>(
      joinUrl(this.cfg.baseUrl, `${this.api}/project/${encodeURIComponent(projectKey)}`),
      { headers: this.headers(), retries: 0 },
      this.cfg.policy,
    );
    return {
      account: me.body?.displayName ?? me.body?.name ?? me.body?.emailAddress ?? "?",
      project: project.body?.name ?? project.body?.key ?? projectKey,
    };
  }

  /** JQL for a project's issues of the given types updated since an instant, oldest first. */
  jql(projectKey: string, issueTypes: readonly string[], since: Date | null): string {
    const quote = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
    const parts = [`project = ${quote(projectKey)}`];
    if (issueTypes.length) parts.push(`issuetype in (${issueTypes.map(quote).join(", ")})`);
    if (since) {
      const from = zonedStamp(new Date(since.getTime() - SYNC_OVERLAP_MS), this.cfg.timeZone ?? "UTC", "jql");
      parts.push(`updated >= ${quote(from)}`);
    }
    return `${parts.join(" AND ")} ORDER BY updated ASC`;
  }

  async *search(jql: string, fields: readonly string[]): AsyncIterable<JiraIssue> {
    const maxResults = this.cfg.pageSize ?? 100;
    if (this.cfg.deployment === "cloud") {
      let nextPageToken: string | undefined;
      for (;;) {
        const res = await request<{ issues?: JiraIssue[]; nextPageToken?: string; isLast?: boolean }>(
          joinUrl(this.cfg.baseUrl, "rest/api/3/search/jql"),
          { method: "POST", headers: this.headers(), json: { jql, fields, maxResults, ...(nextPageToken ? { nextPageToken } : {}) } },
          this.cfg.policy,
        );
        for (const issue of res.body?.issues ?? []) yield issue;
        nextPageToken = res.body?.nextPageToken;
        if (!nextPageToken || res.body?.isLast) return;
      }
    }
    for (let startAt = 0; ; ) {
      const res = await request<{ issues?: JiraIssue[]; total?: number }>(
        joinUrl(this.cfg.baseUrl, "rest/api/2/search"),
        { method: "POST", headers: this.headers(), json: { jql, fields, startAt, maxResults } },
        this.cfg.policy,
      );
      const issues = res.body?.issues ?? [];
      for (const issue of issues) yield issue;
      startAt += issues.length;
      if (!issues.length || startAt >= (res.body?.total ?? 0)) return;
    }
  }

  issueUrl(key: string): string {
    return joinUrl(this.cfg.baseUrl, `browse/${encodeURIComponent(key)}`);
  }
}

/** Flattens Atlassian Document Format (or passes plain text through). */
export function adfToText(node: unknown): string {
  if (node == null) return "";
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(adfToText).join("");
  if (typeof node !== "object") return "";
  const n = node as { type?: string; text?: string; content?: unknown[] };
  if (n.type === "text") return n.text ?? "";
  if (n.type === "hardBreak") return "\n";
  const inner = adfToText(n.content ?? []);
  return ["paragraph", "heading", "listItem", "codeBlock", "blockquote"].includes(n.type ?? "") ? `${inner}\n` : inner;
}

/** A Jira field's display text: option values, names, keys or plain strings. */
export function jiraText(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.length ? jiraText(value[0]) : "";
  if (typeof value === "object") {
    const v = value as { value?: unknown; name?: unknown; key?: unknown; displayName?: unknown };
    return jiraText(v.value ?? v.name ?? v.displayName ?? v.key ?? "");
  }
  return "";
}
