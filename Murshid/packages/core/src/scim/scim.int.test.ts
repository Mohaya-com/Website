import { db, disconnectAll } from "@murshid/db";
import { createTenant, createUser, createMembership } from "@murshid/db/testing";
import { newId } from "@murshid/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeRedis } from "../auth";
import { resolveContext } from "../context";
import { ForbiddenError } from "../errors";
import { grantRoles, testActor, type TestActor } from "../testing";
import {
  authenticateScim,
  createScimToken,
  listScimTokens,
  revokeScimToken,
  ScimError,
  scimCreateUser,
  scimDeleteUser,
  scimGetUser,
  scimListUsers,
  scimPatchUser,
  scimReplaceUser,
  type ScimCaller,
} from "./index";

/** SCIM 2.0 provisioning (PLAN 6.4): bearer tokens per tenant, users as memberships. */

const BASE = "https://murshid.example/api/scim/v2";
const o = () => db("owner");
let admin: TestActor;
let caller: ScimCaller;
let token: string;

const scimErr = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e as ScimError);

beforeAll(async () => {
  admin = await testActor({ roles: ["tenant_admin"], name: "scim-admin" });
  token = (await createScimToken(admin.ctx, { name: "Entra ID test" })).token;
  caller = await authenticateScim(`Bearer ${token}`, newId());
});

afterAll(async () => {
  await closeRedis();
  await disconnectAll();
});

describe("SCIM tokens", () => {
  it("authenticates a token to its tenant, stores only a hash and records its last use", async () => {
    expect(caller.tenantId).toBe(admin.ctx.tenantId);
    const row = await o().scimToken.findUniqueOrThrow({ where: { id: caller.tokenId } });
    expect(row.tokenHash).not.toContain(token.slice(4));
    expect(row.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.lastUsedAt).not.toBeNull();
    const [listed] = await listScimTokens(admin.ctx);
    expect(listed).toMatchObject({ name: "Entra ID test", prefix: token.slice(0, 10), revokedAt: null });
    expect(JSON.stringify(listed)).not.toContain(token);
  });

  it("refuses a missing, unknown or revoked token, and a token of a suspended tenant", async () => {
    expect(await scimErr(authenticateScim(null, newId()))).toMatchObject({ status: 401 });
    expect(await scimErr(authenticateScim("Bearer msc_nope", newId()))).toMatchObject({ status: 401 });
    const other = await createScimToken(admin.ctx, { name: "to revoke" });
    await authenticateScim(`Bearer ${other.token}`, newId());
    await revokeScimToken(admin.ctx, other.id);
    expect(await scimErr(authenticateScim(`Bearer ${other.token}`, newId()))).toMatchObject({ status: 401 });

    const t2 = await testActor({ roles: ["tenant_admin"], name: "scim-suspended" });
    const k2 = await createScimToken(t2.ctx, { name: "suspended tenant" });
    await o().tenant.update({ where: { id: t2.ctx.tenantId }, data: { status: "suspended" } });
    expect(await scimErr(authenticateScim(`Bearer ${k2.token}`, newId()))).toMatchObject({ status: 401 });
  });

  it("needs user:manage to manage tokens", async () => {
    const viewer = await testActor({ tenantId: admin.ctx.tenantId, roles: ["task_executor"], name: "scim-viewer" });
    await expect(createScimToken(viewer.ctx, { name: "nope" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listScimTokens(viewer.ctx)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("SCIM users", () => {
  it("creates, finds, deactivates, reactivates and deletes a user, with every change audited", async () => {
    const created = await scimCreateUser(
      caller,
      { schemas: ["urn:ietf:params:scim:schemas:core:2.0:User"], userName: "Noura.Scim@demo-bank.example", externalId: "entra-001", name: { givenName: "Noura", familyName: "Scim" }, active: true },
      BASE,
    );
    expect(created).toMatchObject({ userName: "noura.scim@demo-bank.example", externalId: "entra-001", displayName: "Noura Scim", active: true });
    expect(created.meta.location).toBe(`${BASE}/Users/${created.id}`);

    const byName = await scimListUsers(caller, { filter: 'userName eq "NOURA.SCIM@demo-bank.example"' }, BASE);
    expect(byName.totalResults).toBe(1);
    expect(byName.Resources[0]!.id).toBe(created.id);
    expect((await scimListUsers(caller, { filter: 'externalId eq "entra-001"' }, BASE)).totalResults).toBe(1);
    expect((await scimListUsers(caller, { filter: 'externalId eq "nobody"' }, BASE)).totalResults).toBe(0);
    expect(await scimErr(scimListUsers(caller, { filter: 'displayName co "x"' }, BASE))).toMatchObject({ status: 400, scimType: "invalidFilter" });

    // The new member can sign in to the tenant (no roles yet), until the directory deactivates them.
    const membership = await o().tenantMembership.findUniqueOrThrow({ where: { id: created.id } });
    expect(await resolveContext({ userId: membership.userId, tenantId: caller.tenantId, requestId: newId() })).not.toBeNull();
    // Entra ID sends booleans as strings in PATCH.
    const off = await scimPatchUser(caller, created.id, { schemas: ["urn:ietf:params:scim:api:messages:2.0:PatchOp"], Operations: [{ op: "Replace", path: "active", value: "False" }] }, BASE);
    expect(off.active).toBe(false);
    expect(await resolveContext({ userId: membership.userId, tenantId: caller.tenantId, requestId: newId() })).toBeNull();
    const on = await scimPatchUser(caller, created.id, { Operations: [{ op: "replace", value: { active: true, displayName: "Noura S." } }] }, BASE);
    expect(on).toMatchObject({ active: true, displayName: "Noura S." });

    const audit = await o().auditLog.findMany({ where: { tenantId: caller.tenantId, entityId: created.id }, orderBy: { occurredAt: "asc" } });
    expect(audit.length).toBeGreaterThanOrEqual(3);
    expect(audit.every((a) => a.actorType === "system" && a.reason === `scim: token ${caller.tokenId}`)).toBe(true);

    // Deleting suspends access for good: the membership leaves, its roles go, its externalId is freed.
    await grantRoles(caller.tenantId, created.id, ["task_executor"]);
    await scimDeleteUser(caller, created.id);
    expect(await o().tenantMembership.findUniqueOrThrow({ where: { id: created.id } })).toMatchObject({ status: "left", scimExternalId: null });
    expect(await o().roleAssignment.count({ where: { membershipId: created.id } })).toBe(0);
    expect(await scimErr(scimGetUser(caller, created.id, BASE))).toMatchObject({ status: 404 });
    expect((await scimListUsers(caller, { filter: 'userName eq "noura.scim@demo-bank.example"' }, BASE)).totalResults).toBe(0);

    // Provisioning the same person again reuses the membership, with no roles.
    const again = await scimCreateUser(caller, { userName: "noura.scim@demo-bank.example", externalId: "entra-001" }, BASE);
    expect(again.id).toBe(created.id);
    expect(again.active).toBe(true);
    expect(await o().roleAssignment.count({ where: { membershipId: created.id } })).toBe(0);
  });

  it("refuses duplicates, a changed userName and unknown paths", async () => {
    const a = await scimCreateUser(caller, { userName: "dup.one@demo-bank.example", externalId: "entra-dup" }, BASE);
    expect(await scimErr(scimCreateUser(caller, { userName: "dup.one@demo-bank.example" }, BASE))).toMatchObject({ status: 409, scimType: "uniqueness" });
    expect(await scimErr(scimCreateUser(caller, { userName: "dup.two@demo-bank.example", externalId: "entra-dup" }, BASE))).toMatchObject({ status: 409 });
    expect(await scimErr(scimReplaceUser(caller, a.id, { userName: "renamed@demo-bank.example" }, BASE))).toMatchObject({ status: 400, scimType: "mutability" });
    expect(await scimErr(scimPatchUser(caller, a.id, { Operations: [{ op: "replace", path: "title", value: "x" }] }, BASE))).toMatchObject({ status: 400, scimType: "invalidPath" });
    expect(await scimErr(scimCreateUser(caller, { userName: "not-an-email" }, BASE))).toMatchObject({ status: 400 });
    expect(await scimErr(scimGetUser(caller, "not-a-uuid", BASE))).toMatchObject({ status: 404 });
  });

  it("keeps to its own tenant, and never renames someone who belongs to another tenant", async () => {
    const other = await createTenant("scim-other");
    const shared = await createUser("scim-shared");
    await createMembership(other.id, shared.id);
    // The same person is provisioned into this tenant: their name stays as it is.
    const m = await scimCreateUser(caller, { userName: shared.email, displayName: "A Different Name" }, BASE);
    const before = await o().user.findUniqueOrThrow({ where: { id: shared.id } });
    await scimReplaceUser(caller, m.id, { userName: shared.email, displayName: "Another Name", active: true }, BASE);
    expect((await o().user.findUniqueOrThrow({ where: { id: shared.id } })).name).toBe(before.name);

    // The other tenant's membership is invisible to this tenant's token.
    const theirs = await o().tenantMembership.findFirstOrThrow({ where: { tenantId: other.id, userId: shared.id } });
    expect(await scimErr(scimGetUser(caller, theirs.id, BASE))).toMatchObject({ status: 404 });
    expect(await scimErr(scimDeleteUser(caller, theirs.id))).toMatchObject({ status: 404 });
    const listed = await scimListUsers(caller, { filter: null }, BASE);
    expect(listed.Resources.some((r) => r.id === theirs.id)).toBe(false);
    expect(listed.totalResults).toBe(listed.Resources.length);
  });
});
