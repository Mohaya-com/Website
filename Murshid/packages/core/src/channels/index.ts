import { existsSync } from "node:fs";
import path from "node:path";
import {
  createSmtpMailer,
  createTeamsStub,
  FsFileStore,
  S3FileStore,
  type FileStore,
  type Mailer,
  type TeamsChannel,
} from "@murshid/integrations";
import { config } from "../config";
import { logger } from "../logger";

/**
 * The outside systems core talks to: object storage, SMTP and Teams. Built once from the
 * configuration; tests swap them for in-memory versions with `setChannelsForTesting`.
 */

let store: FileStore | undefined;
let mail: Mailer | null | undefined;
let teams: TeamsChannel | null | undefined;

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

export function teamsChannel(): TeamsChannel | null {
  if (teams !== undefined) return teams;
  teams = config().TEAMS_MODE === "stub" ? createTeamsStub((entry, msg) => logger().info(entry, msg)) : null;
  return teams;
}

export function setChannelsForTesting(channels: {
  store?: FileStore;
  mailer?: Mailer | null;
  teams?: TeamsChannel | null;
}): void {
  if ("store" in channels) store = channels.store;
  if ("mailer" in channels) mail = channels.mailer;
  if ("teams" in channels) teams = channels.teams;
}
