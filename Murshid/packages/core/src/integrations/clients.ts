import type { Tx } from "@murshid/db";
import { createTeamsWebhookChannel, GraphClient, JiraClient, ServiceNowClient, type TeamsChannel } from "@murshid/integrations";
import { integrationHttpPolicy } from "../channels";
import { open } from "../secrets";
import type { GraphSettings, JiraSettings, ServiceNowSettings } from "./settings";

export type ConnectionRow = NonNullable<Awaited<ReturnType<Tx["integrationConnection"]["findFirst"]>>>;

/** Additional authenticated data that binds a sealed secret to its connection. */
export const aadFor = (tenantId: string, id: string) => `integration:${tenantId}:${id}`;

/** A connection that can't be used as configured (no secret, missing user name). */
export class ConfigProblem extends Error {}

function secretOf(row: ConnectionRow): string {
  if (!row.secret) throw new ConfigProblem("The connection has no secret yet");
  return open<{ value: string }>(row.secret, aadFor(row.tenantId, row.id)).value;
}

export function serviceNowClient(row: ConnectionRow, s: ServiceNowSettings): ServiceNowClient {
  if (s.authType === "basic" && !s.username) throw new ConfigProblem("Basic authentication needs the integration user name");
  const secret = secretOf(row);
  return new ServiceNowClient({
    baseUrl: row.baseUrl!,
    auth: s.authType === "basic" ? { type: "basic", username: s.username, password: secret } : { type: "bearer", token: secret },
    table: s.table,
    pageSize: s.pageSize,
    timeZone: s.timeZone,
    policy: integrationHttpPolicy(),
  });
}

export function jiraClient(row: ConnectionRow, s: JiraSettings): JiraClient {
  if (s.authType === "basic" && !s.email) throw new ConfigProblem("Basic authentication needs the account email");
  const secret = secretOf(row);
  return new JiraClient({
    baseUrl: row.baseUrl!,
    deployment: s.deployment,
    auth: s.authType === "basic" ? { type: "basic", email: s.email, apiToken: secret } : { type: "bearer", token: secret },
    pageSize: s.pageSize,
    timeZone: s.timeZone,
    policy: integrationHttpPolicy(),
  });
}

export function graphClient(row: ConnectionRow, s: GraphSettings): GraphClient {
  if (!s.clientId) throw new ConfigProblem("The app registration's client id is missing");
  return new GraphClient({
    directoryId: s.directoryId,
    clientId: s.clientId,
    clientSecret: secretOf(row),
    authorityUrl: s.authorityUrl,
    graphUrl: s.graphUrl,
    policy: integrationHttpPolicy(),
  });
}

/** The connection's own webhook, whatever TEAMS_MODE says and whether or not it is switched on. */
export function teamsWebhookChannel(row: ConnectionRow): TeamsChannel {
  return createTeamsWebhookChannel(secretOf(row), integrationHttpPolicy());
}
