import { createHash, randomBytes } from "node:crypto";
import { db, withTenant, type Tx } from "@murshid/db";
import { newId } from "@murshid/shared";
import { z } from "zod";
import { consumeRequestBudget, redisClient } from "../auth";
import { config } from "../config";
import { requirePermission, withContext, type RequestContext } from "../context";
import { NotFoundError } from "../errors";
import { logger } from "../logger";

/**
 * SCIM 2.0 user provisioning (RFC 7643/7644; PLAN 6.4), the part identity providers such as
 * Entra ID and Okta use: list and filter users, create, replace, patch (mostly `active`) and
 * delete. A SCIM user is a membership of the tenant that owns the bearer token. Deleting or
 * deactivating suspends the membership, which ends access at the next request, and keeps its
 * history. SCIM never changes a person's sign-in email, and changes their name only when this
 * tenant is the only one they belong to. Roles are not provisioned here: they come from SSO group
 * mapping or an administrator.
 */

export const SCIM_USER = "urn:ietf:params:scim:schemas:core:2.0:User";
export const SCIM_LIST = "urn:ietf:params:scim:api:messages:2.0:ListResponse";
export const SCIM_ERROR = "urn:ietf:params:scim:api:messages:2.0:Error";
export const SCIM_PATCH = "urn:ietf:params:scim:api:messages:2.0:PatchOp";

export class ScimError extends Error {
  constructor(
    readonly status: number,
    detail: string,
    readonly scimType?: string,
  ) {
    super(detail);
    this.name = "ScimError";
  }
  body() {
    return { schemas: [SCIM_ERROR], status: String(this.status), detail: this.message, ...(this.scimType ? { scimType: this.scimType } : {}) };
  }
}

// ── Tokens (admin) ──────────────────────────────────────────────────────────

const TOKEN_PREFIX = "msc_";
const hashToken = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");

export interface ScimTokenRow {
  id: string;
  name: string;
  prefix: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
}

export async function listScimTokens(ctx: RequestContext): Promise<ScimTokenRow[]> {
  requirePermission(ctx, "user:manage");
  return withContext(ctx, (tx) =>
    tx.scimToken.findMany({
      orderBy: { createdAt: "desc" },
      select: { id: true, name: true, prefix: true, createdAt: true, lastUsedAt: true, revokedAt: true },
    }),
  );
}

export const CreateScimTokenSchema = z.object({ name: z.string().trim().min(2).max(120) });

/** A new token, returned once: only its hash is stored. */
export async function createScimToken(ctx: RequestContext, raw: z.input<typeof CreateScimTokenSchema>): Promise<{ id: string; token: string; prefix: string }> {
  requirePermission(ctx, "user:manage");
  const { name } = CreateScimTokenSchema.parse(raw);
  const token = `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  const prefix = token.slice(0, TOKEN_PREFIX.length + 6);
  const id = newId();
  await withContext(
    ctx,
    (tx) => tx.scimToken.create({ data: { id, tenantId: ctx.tenantId, name, tokenHash: hashToken(token), prefix, createdById: ctx.membershipId } }),
    { reason: `SCIM token created: ${name}` },
  );
  return { id, token, prefix };
}

export async function revokeScimToken(ctx: RequestContext, id: string): Promise<void> {
  requirePermission(ctx, "user:manage");
  await withContext(
    ctx,
    async (tx) => {
      const row = await tx.scimToken.findFirst({ where: { id } });
      if (!row) throw new NotFoundError("SCIM token");
      if (!row.revokedAt) await tx.scimToken.update({ where: { id }, data: { revokedAt: new Date() } });
    },
    { reason: "SCIM token revoked" },
  );
}

// ── Authentication ──────────────────────────────────────────────────────────

export interface ScimCaller {
  tenantId: string;
  tokenId: string;
  requestId: string;
}

/** Resolves the bearer token to its tenant, and spends the token's request budget. */
export async function authenticateScim(authorization: string | null, requestId: string): Promise<ScimCaller> {
  const token = /^Bearer\s+(\S+)$/i.exec(authorization ?? "")?.[1];
  if (!token?.startsWith(TOKEN_PREFIX)) throw new ScimError(401, "A SCIM bearer token is required");
  const [row] = await db("app").$queryRaw<Array<{ token_id: string; tenant_id: string }>>`SELECT * FROM app.scim_token_lookup(${hashToken(token)})`;
  if (!row) throw new ScimError(401, "The token is not valid or was revoked");
  const cfg = config();
  try {
    const budget = await consumeRequestBudget(redisClient(cfg.REDIS_URL), `scim:${row.token_id}`, cfg.RATE_LIMIT_PER_MINUTE);
    if (!budget.allowed) throw new ScimError(429, `Too many requests; retry in ${budget.retryAfter} seconds`);
  } catch (error) {
    if (error instanceof ScimError) throw error;
    logger().warn({ err: error instanceof Error ? error.message : String(error) }, "SCIM rate limit unavailable; letting the request through");
  }
  return { tenantId: row.tenant_id, tokenId: row.token_id, requestId };
}

function asCaller<T>(caller: ScimCaller, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withTenant({ tenantId: caller.tenantId, actorType: "system", requestId: caller.requestId }, fn, {
    reason: `scim: token ${caller.tokenId}`,
  });
}

// ── Users ───────────────────────────────────────────────────────────────────

type MembershipWithUser = {
  id: string;
  status: string;
  scimExternalId: string | null;
  createdAt: Date;
  updatedAt: Date;
  user: { id: string; email: string; name: string };
};

const WITH_USER = { user: { select: { id: true, email: true, name: true } } } as const;

export function scimUser(m: MembershipWithUser, baseUrl: string) {
  return {
    schemas: [SCIM_USER],
    id: m.id,
    ...(m.scimExternalId ? { externalId: m.scimExternalId } : {}),
    userName: m.user.email,
    name: { formatted: m.user.name },
    displayName: m.user.name,
    active: m.status === "active",
    emails: [{ value: m.user.email, type: "work", primary: true }],
    meta: { resourceType: "User", created: m.createdAt.toISOString(), lastModified: m.updatedAt.toISOString(), location: `${baseUrl}/Users/${m.id}` },
  };
}

/** `attribute eq "value"` for userName and externalId: what identity providers send. */
function parseFilter(filter: string | null): { userName?: string; externalId?: string } {
  if (!filter) return {};
  const m = /^\s*(userName|externalId)\s+eq\s+"((?:[^"\\]|\\.)*)"\s*$/i.exec(filter);
  if (!m) throw new ScimError(400, 'Only filters of the form userName eq "…" or externalId eq "…" are supported', "invalidFilter");
  const value = m[2]!.replace(/\\(.)/g, "$1");
  return m[1]!.toLowerCase() === "username" ? { userName: value.toLowerCase() } : { externalId: value };
}

const UUID = /^[0-9a-f-]{36}$/i;

export async function scimListUsers(caller: ScimCaller, query: { filter: string | null; startIndex?: number; count?: number }, baseUrl: string) {
  const where = parseFilter(query.filter);
  const start = Math.max(1, query.startIndex ?? 1);
  const count = Math.min(200, Math.max(0, query.count ?? 100));
  return asCaller(caller, async (tx) => {
    const filter = {
      tenantId: caller.tenantId,
      status: { not: "left" as const },
      ...(where.userName ? { user: { email: where.userName } } : {}),
      ...(where.externalId ? { scimExternalId: where.externalId } : {}),
    };
    const [total, rows] = await Promise.all([
      tx.tenantMembership.count({ where: filter }),
      tx.tenantMembership.findMany({ where: filter, include: WITH_USER, orderBy: { createdAt: "asc" }, skip: start - 1, take: count }),
    ]);
    return { schemas: [SCIM_LIST], totalResults: total, startIndex: start, itemsPerPage: rows.length, Resources: rows.map((r) => scimUser(r, baseUrl)) };
  });
}

async function findMember(tx: Tx, caller: ScimCaller, id: string): Promise<MembershipWithUser> {
  const m = UUID.test(id) ? await tx.tenantMembership.findFirst({ where: { id, tenantId: caller.tenantId, status: { not: "left" } }, include: WITH_USER }) : null;
  if (!m) throw new ScimError(404, `User ${id} not found`);
  return m;
}

export async function scimGetUser(caller: ScimCaller, id: string, baseUrl: string) {
  return asCaller(caller, async (tx) => scimUser(await findMember(tx, caller, id), baseUrl));
}

const bool = z.preprocess((v) => (typeof v === "string" ? v.toLowerCase() === "true" : v), z.boolean());
const ScimUserSchema = z.object({
  userName: z.string().trim().min(3).max(320),
  externalId: z.string().trim().max(200).optional(),
  displayName: z.string().trim().max(200).optional(),
  name: z.object({ formatted: z.string().optional(), givenName: z.string().optional(), familyName: z.string().optional() }).partial().optional(),
  emails: z.array(z.object({ value: z.string(), primary: bool.optional() })).optional(),
  active: bool.optional(),
});
type ScimUserInput = z.infer<typeof ScimUserSchema>;

function parseUser(body: unknown): ScimUserInput {
  const parsed = ScimUserSchema.safeParse(body);
  if (!parsed.success) throw new ScimError(400, `Invalid user: ${parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`, "invalidValue");
  return parsed.data;
}

function displayNameOf(u: Pick<ScimUserInput, "displayName" | "name">, fallback: string): string {
  return (u.displayName || u.name?.formatted || [u.name?.givenName, u.name?.familyName].filter(Boolean).join(" ") || fallback).trim().slice(0, 200);
}

function emailOf(u: ScimUserInput): string {
  const email = (u.userName.includes("@") ? u.userName : (u.emails?.find((e) => e.primary)?.value ?? u.emails?.[0]?.value ?? "")).trim().toLowerCase();
  if (!z.email().safeParse(email).success) throw new ScimError(400, "userName (or a primary email) must be an email address", "invalidValue");
  return email;
}

/**
 * An externalId names one active member. One still held by someone who has left is released;
 * one held by a current member is a conflict.
 */
async function claimExternalId(tx: Tx, caller: ScimCaller, externalId: string, membershipId: string | null) {
  const holder = await tx.tenantMembership.findFirst({ where: { tenantId: caller.tenantId, scimExternalId: externalId } });
  if (!holder || holder.id === membershipId) return;
  if (holder.status !== "left") throw new ScimError(409, `externalId ${externalId} is already in use`, "uniqueness");
  await tx.tenantMembership.update({ where: { id: holder.id }, data: { scimExternalId: null } });
}

/** Renames the person only when this tenant is the only one they belong to. */
async function maybeRename(tx: Tx, userId: string, name: string) {
  const [{ elsewhere }] = await tx.$queryRaw<[{ elsewhere: boolean }]>`SELECT app.user_in_other_tenant(${userId}::uuid) AS elsewhere`;
  if (!elsewhere) await tx.user.update({ where: { id: userId }, data: { name } });
}

export async function scimCreateUser(caller: ScimCaller, body: unknown, baseUrl: string) {
  const input = parseUser(body);
  const email = emailOf(input);
  return asCaller(caller, async (tx) => {
    let user = await tx.user.findUnique({ where: { email } });
    if (!user) user = await tx.user.create({ data: { id: newId(), email, name: displayNameOf(input, email), emailVerified: true } });
    const existing = await tx.tenantMembership.findFirst({ where: { tenantId: caller.tenantId, userId: user.id } });
    if (existing && existing.status !== "left") throw new ScimError(409, `${email} is already a member of this tenant`, "uniqueness");
    if (input.externalId) await claimExternalId(tx, caller, input.externalId, existing?.id ?? null);
    const status = input.active === false ? ("suspended" as const) : ("active" as const);
    const m = existing
      ? await tx.tenantMembership.update({ where: { id: existing.id }, data: { status, scimExternalId: input.externalId ?? null }, include: WITH_USER })
      : await tx.tenantMembership.create({
          data: { id: newId(), tenantId: caller.tenantId, userId: user.id, status, scimExternalId: input.externalId ?? null },
          include: WITH_USER,
        });
    return scimUser(m, baseUrl);
  });
}

export async function scimReplaceUser(caller: ScimCaller, id: string, body: unknown, baseUrl: string) {
  const input = parseUser(body);
  return asCaller(caller, async (tx) => {
    const m = await findMember(tx, caller, id);
    if (emailOf(input) !== m.user.email) throw new ScimError(400, "userName can't be changed over SCIM", "mutability");
    await maybeRename(tx, m.user.id, displayNameOf(input, m.user.name));
    if (input.externalId) await claimExternalId(tx, caller, input.externalId, m.id);
    const updated = await tx.tenantMembership.update({
      where: { id: m.id },
      data: { status: input.active === false ? "suspended" : "active", scimExternalId: input.externalId ?? m.scimExternalId },
      include: WITH_USER,
    });
    return scimUser(updated, baseUrl);
  });
}

const PatchSchema = z.object({
  Operations: z
    .array(z.object({ op: z.string(), path: z.string().optional(), value: z.unknown().optional() }))
    .min(1)
    .max(50),
});

export async function scimPatchUser(caller: ScimCaller, id: string, body: unknown, baseUrl: string) {
  const parsed = PatchSchema.safeParse(body);
  if (!parsed.success) throw new ScimError(400, "A PatchOp needs Operations", "invalidSyntax");
  return asCaller(caller, async (tx) => {
    const m = await findMember(tx, caller, id);
    const change: { status?: "active" | "suspended"; scimExternalId?: string | null; name?: string } = {};
    const apply = (path: string, value: unknown, remove: boolean) => {
      const p = path.toLowerCase();
      if (p === "active") change.status = remove ? "suspended" : bool.parse(value) ? "active" : "suspended";
      else if (p === "externalid") change.scimExternalId = remove ? null : String(value ?? "") || null;
      else if (p === "displayname" || p === "name.formatted") change.name = String(value ?? "").trim() || undefined;
      else if (p === "name.givenname" || p === "name.familyname") return; // the formatted name or displayName carries it
      else if (p === "username") {
        if (String(value ?? "").trim().toLowerCase() !== m.user.email) throw new ScimError(400, "userName can't be changed over SCIM", "mutability");
      } else if (p.startsWith("emails") || p === "name" || p.startsWith("urn:")) return; // not stored here
      else throw new ScimError(400, `Unsupported path ${path}`, "invalidPath");
    };
    for (const op of parsed.data.Operations) {
      const kind = op.op.toLowerCase();
      if (!["add", "replace", "remove"].includes(kind)) throw new ScimError(400, `Unsupported op ${op.op}`, "invalidSyntax");
      if (op.path) apply(op.path, op.value, kind === "remove");
      else if (op.value && typeof op.value === "object") for (const [k, v] of Object.entries(op.value)) apply(k, v, kind === "remove");
      else throw new ScimError(400, "An operation without a path needs an object value", "invalidSyntax");
    }
    if (change.name) await maybeRename(tx, m.user.id, change.name.slice(0, 200));
    const data: { status?: "active" | "suspended"; scimExternalId?: string | null } = {};
    if (change.status) data.status = change.status;
    if (change.scimExternalId !== undefined) {
      if (change.scimExternalId) await claimExternalId(tx, caller, change.scimExternalId, m.id);
      data.scimExternalId = change.scimExternalId;
    }
    const updated = Object.keys(data).length ? await tx.tenantMembership.update({ where: { id: m.id }, data, include: WITH_USER }) : await findMember(tx, caller, id);
    return scimUser(updated, baseUrl);
  });
}

/**
 * Deprovisions: the membership leaves the tenant and its roles are removed, so a later
 * re-provisioning starts with no access; its history stays. Access ends at the next request.
 */
export async function scimDeleteUser(caller: ScimCaller, id: string): Promise<void> {
  await asCaller(caller, async (tx) => {
    const m = await findMember(tx, caller, id);
    await tx.roleAssignment.deleteMany({ where: { membershipId: m.id } });
    await tx.tenantMembership.update({ where: { id: m.id }, data: { status: "left", scimExternalId: null } });
  });
}

export function scimServiceProviderConfig(baseUrl: string) {
  return {
    schemas: ["urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig"],
    documentationUri: `${baseUrl.replace(/\/api\/scim\/v2$/, "")}/admin/scim`,
    patch: { supported: true },
    bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
    filter: { supported: true, maxResults: 200 },
    changePassword: { supported: false },
    sort: { supported: false },
    etag: { supported: false },
    authenticationSchemes: [{ type: "oauthbearertoken", name: "Bearer token", description: "A token created in Admin › SCIM provisioning", primary: true }],
    meta: { resourceType: "ServiceProviderConfig", location: `${baseUrl}/ServiceProviderConfig` },
  };
}
