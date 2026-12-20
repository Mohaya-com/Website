import { joinUrl, request, type HttpPolicy } from "./http";

/**
 * Microsoft Graph client for Outlook calendar sync (ARCHITECTURE §15). It uses the client
 * credentials flow with application permission Calendars.ReadWrite; the bank should restrict the
 * app to its staff mailboxes with an application access policy (Exchange) or RBAC for
 * Applications. Authority and Graph URLs are settings so a national cloud or a test server works.
 */

export interface GraphConfig {
  /** Entra ID (Azure AD) tenant id or primary domain. */
  directoryId: string;
  clientId: string;
  clientSecret: string;
  authorityUrl?: string;
  graphUrl?: string;
  policy: HttpPolicy;
}

export interface GraphEventBody {
  subject: string;
  body: { contentType: "HTML" | "text"; content: string };
  start: { dateTime: string; timeZone: string };
  end: { dateTime: string; timeZone: string };
  isAllDay: boolean;
  showAs?: "free" | "busy" | "tentative";
  location?: { displayName: string };
  isReminderOn?: boolean;
  reminderMinutesBeforeStart?: number;
  categories?: string[];
  /** Graph de-duplicates creates that repeat a transaction id. */
  transactionId?: string;
}

export class GraphClient {
  private token: { value: string; expiresAt: number } | null = null;

  constructor(private readonly cfg: GraphConfig) {}

  private get graph(): string {
    return this.cfg.graphUrl ?? "https://graph.microsoft.com";
  }

  async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now() + 60_000) return this.token.value;
    const authority = this.cfg.authorityUrl ?? "https://login.microsoftonline.com";
    const res = await request<{ access_token?: string; expires_in?: number }>(
      joinUrl(authority, `${encodeURIComponent(this.cfg.directoryId)}/oauth2/v2.0/token`),
      {
        method: "POST",
        form: {
          grant_type: "client_credentials",
          client_id: this.cfg.clientId,
          client_secret: this.cfg.clientSecret,
          scope: `${this.graph.replace(/\/+$/, "")}/.default`,
        },
        retries: 1,
      },
      this.cfg.policy,
    );
    if (!res.body?.access_token) throw new Error("The token endpoint returned no access token");
    this.token = { value: res.body.access_token, expiresAt: Date.now() + (res.body.expires_in ?? 3600) * 1000 };
    return this.token.value;
  }

  private async call<T>(method: "GET" | "POST" | "PATCH" | "DELETE", path: string, json?: unknown, accept?: number[]): Promise<T> {
    const token = await this.accessToken();
    const res = await request<T>(
      joinUrl(this.graph, `v1.0/${path}`),
      { method, json, accept, headers: { authorization: `Bearer ${token}`, prefer: 'outlook.timezone="UTC"' } },
      this.cfg.policy,
    );
    return res.body;
  }

  /** Gets a token and, with a mailbox, reads its default calendar to prove the permission. */
  async test(mailbox?: string): Promise<{ calendar: string | null }> {
    await this.accessToken();
    if (!mailbox) return { calendar: null };
    const cal = await this.call<{ name?: string }>("GET", `users/${encodeURIComponent(mailbox)}/calendar`);
    return { calendar: cal?.name ?? null };
  }

  async createEvent(mailbox: string, event: GraphEventBody): Promise<string> {
    const created = await this.call<{ id?: string }>("POST", `users/${encodeURIComponent(mailbox)}/events`, event);
    if (!created?.id) throw new Error("Graph returned no event id");
    return created.id;
  }

  async updateEvent(mailbox: string, eventId: string, event: GraphEventBody): Promise<void> {
    const { transactionId: _t, ...patch } = event;
    await this.call("PATCH", `users/${encodeURIComponent(mailbox)}/events/${encodeURIComponent(eventId)}`, patch);
  }

  /** Deletes an event; one that is already gone counts as deleted. */
  async deleteEvent(mailbox: string, eventId: string): Promise<void> {
    await this.call("DELETE", `users/${encodeURIComponent(mailbox)}/events/${encodeURIComponent(eventId)}`, undefined, [404]);
  }
}
