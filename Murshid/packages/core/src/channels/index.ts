import { existsSync } from "node:fs";
import path from "node:path";
import type { Tx } from "@murshid/db";
import {
  createSmtpMailer,
  createTeamsStub,
  createTeamsWebhookChannel,
  FsFileStore,
  S3FileStore,
  type FileStore,
  type HttpPolicy,
  type Mailer,
  type TeamsChannel,
} from "@murshid/integrations";
import { config } from "../config";
import { logger } from "../logger";
import { keyRing, open } from "../secrets";

/**
 * The outside systems core talks to: object storage, SMTP and Teams. Built once from the
 * configuration; tests swap them for in-memory versions with `setChannelsForTesting`.
 */

let store: FileStore | undefined;
let mail: Mailer | null | undefined;
/** Set by tests; undefined means "use the configuration". */
let teamsOverride: TeamsChannel | null | undefined;
let teamsStub: TeamsChannel | undefined;

/** The workspace root (the folder with pnpm-workspace.yaml), so relative paths mean the same in every app. */
export function workspaceRoot(from: string = process.cwd()): string {
  let dir = path.resolve(from);
  for (;;) {
    if (existsSync(path.join(dir, "pnpm-workspace.yaml"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return path.resolve(from);
    dir = parent;
  }
}

export function fileStore(): FileStore {
  if (store) return store;
  const cfg = config();
  store =
    cfg.STORAGE_DRIVER === "s3"
      ? new S3FileStore({
          endpoint: cfg.S3_ENDPOINT,
          region: cfg.S3_REGION,
          bucket: cfg.S3_BUCKET,
          accessKeyId: cfg.S3_ACCESS_KEY_ID,
          secretAccessKey: cfg.S3_SECRET_ACCESS_KEY,
          forcePathStyle: cfg.S3_FORCE_PATH_STYLE,
          serverSideEncryption: cfg.S3_SSE,
        })
      : new FsFileStore(path.resolve(workspaceRoot(), cfg.STORAGE_FS_ROOT));
  return store;
}

/** null when no SMTP server is configured: email deliveries are then recorded as skipped. */
export function mailer(): Mailer | null {
  if (mail !== undefined) return mail;
  const cfg = config();
  mail = cfg.SMTP_HOST
    ? createSmtpMailer({
        host: cfg.SMTP_HOST,
        port: cfg.SMTP_PORT,
        secure: cfg.SMTP_SECURE,
        user: cfg.SMTP_USER,
        password: cfg.SMTP_PASSWORD,
        from: cfg.MAIL_FROM,
      })
    : null;
  return mail;
}

/** The policy every outbound integration call follows (HTTPS, allowed hosts). */
export function integrationHttpPolicy(): HttpPolicy {
  const cfg = config();
  return { allowHttp: cfg.INTEGRATIONS_ALLOW_HTTP, allowedHosts: cfg.INTEGRATIONS_ALLOWED_HOSTS };
}

/** The deployment-wide Teams stub (TEAMS_MODE=stub), or null. */
export function teamsChannel(): TeamsChannel | null {
  if (teamsOverride !== undefined) return teamsOverride;
  if (config().TEAMS_MODE !== "stub") return null;
  teamsStub ??= createTeamsStub((entry, msg) => logger().info(entry, msg));
  return teamsStub;
}

/**
 * The Teams channel for a tenant: its connected Workflows webhook (TEAMS_MODE=webhook), else the
 * stub when TEAMS_MODE=stub, else null. Reads the connection inside the caller's transaction.
 */
export async function teamsChannelFor(tx: Tx, tenantId: string): Promise<{ channel: TeamsChannel; mention: boolean } | null> {
  if (teamsOverride !== undefined) return teamsOverride ? { channel: teamsOverride, mention: true } : null;
  const mode = config().TEAMS_MODE;
  if (mode === "off") return null;
  if (mode === "webhook" && keyRing()) {
    const conn = await tx.integrationConnection.findFirst({ where: { tenantId, kind: "teams_webhook", enabled: true } });
    if (conn?.secret) {
      const { value } = open<{ value: string }>(conn.secret, `integration:${tenantId}:${conn.id}`);
      const mention = (conn.settings as { mention?: unknown } | null)?.mention !== false;
      return { channel: createTeamsWebhookChannel(value, integrationHttpPolicy()), mention };
    }
  }
  const stub = teamsChannel();
  return stub ? { channel: stub, mention: true } : null;
}

export function setChannelsForTesting(channels: {
  store?: FileStore;
  mailer?: Mailer | null;
  teams?: TeamsChannel | null;
}): void {
  if ("store" in channels) store = channels.store;
  if ("mailer" in channels) mail = channels.mailer;
  if ("teams" in channels) teamsOverride = channels.teams;
}
