import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { db, disconnectAll } from "@murshid/db";
import { createMembership, createTenant, uid } from "@murshid/db/testing";
import { SYSTEM_ROLES, type SystemRoleKey } from "@murshid/shared";
import { OAuth2Server } from "oauth2-mock-server";
import * as saml from "samlify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetConfig } from "../config";
import { resolveContext } from "../context";
import {
  closeRedis,
  createCredentialUser,
  getAuth,
  getAuthSession,
  registerTenantSso,
  resetAuth,
  samlEntityId,
} from "./index";
import { totp } from "./totp";

const APP = "http://localhost:3100";
const PASSWORD = "Correct-horse-42!";

/** Minimal cookie jar for Set-Cookie headers. */
class Jar {
  private cookies = new Map<string, string>();
  take(res: Response) {
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";");
      const i = pair!.indexOf("=");
      const name = pair!.slice(0, i);
      const value = pair!.slice(i + 1);
      if (value === "" || /max-age=0/i.test(c)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return res;
  }
  header() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
  }
  headers(extra: Record<string, string> = {}) {
    return new Headers({ cookie: this.header(), origin: APP, ...extra });
  }
}

async function call(jar: Jar, path: string, body?: unknown, extra: Record<string, string> = {}) {
  const res = await getAuth().handler(
    new Request(`${APP}/api/auth${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "content-type": "application/json",
        cookie: jar.header(),
        origin: APP,
        "user-agent": "vitest",
        ...extra,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  return jar.take(res);
}

async function systemRole(key: SystemRoleKey): Promise<string> {
  const existing = await db("owner").role.findFirst({ where: { tenantId: null, key } });
  if (existing) return existing.id;
  const id = uid();
  await db("owner").role.create({
    data: {
      id,
      tenantId: null,
      key,
      name: SYSTEM_ROLES[key].name,
      permissions: SYSTEM_ROLES[key].permissions,
      isSystem: true,
    },
  });
  return id;
}

const email = (label: string, domain = "auth-test.example") =>
  `${label}-${randomUUID().slice(0, 8)}@${domain}`;

let oidc: OAuth2Server;
let claims: { sub: string; email: string; name: string; groups: string[] };

beforeAll(async () => {
  oidc = new OAuth2Server();
  await oidc.issuer.keys.generate("RS256");
  await oidc.start(0, "localhost");
  oidc.service.on("beforeTokenSigning", (token) => {
    if (token.payload.sub || token.payload.nonce !== undefined || token.payload.aud)
      Object.assign(token.payload, claims);
  });
  oidc.service.on("beforeUserinfo", (response) => {
    response.body = { ...claims };
  });
  process.env.AUTH_TRUSTED_ORIGINS = new URL(oidc.issuer.url!).origin;
  process.env.AUTH_RATE_LIMIT = "false";
  process.env.APP_URL = APP;
  resetConfig();
  resetAuth();
});

afterAll(async () => {
  await oidc.stop();
  await closeRedis();
  await disconnectAll();
});

describe("email and password sign-in", () => {
  it("signs in, records the sign-in in each of the user's tenants, and signs out", async () => {
    const [a, b] = [await createTenant("auth-a"), await createTenant("auth-b")];
    const address = email("consultant");
    const userId = await createCredentialUser({ email: address, name: "Consultant", password: PASSWORD });
    await createMembership(a.id, userId);
    await createMembership(b.id, userId);

    const jar = new Jar();
    const res = await call(jar, "/sign-in/email", { email: address, password: PASSWORD });
    expect(res.status).toBe(200);
    expect(jar.header()).toContain("murshid.session_token=");

    const session = await getAuthSession(jar.headers());
    expect(session?.userId).toBe(userId);

    for (const t of [a, b]) {
      const events = await db("owner").auditLog.findMany({
        where: { tenantId: t.id, action: "auth.sign_in", entityId: userId },
      });
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        actorId: userId,
        userAgent: "vitest",
        metadata: { method: "password" },
      });
    }

    await call(jar, "/sign-out", {});
    expect(await getAuthSession(jar.headers())).toBeNull();
    expect(
      await db("owner").auditLog.count({
        where: { tenantId: a.id, action: "auth.sign_out", entityId: userId },
      }),
    ).toBe(1);
  });

  it("does not offer public sign-up", async () => {
    const res = await call(new Jar(), "/sign-up/email", { email: email("x"), password: PASSWORD, name: "X" });
    expect(res.status).toBe(404);
  });

  it("locks the account after too many failures, even for the right password", async () => {
    const t = await createTenant("auth-lock");
    const address = email("locked");
    const userId = await createCredentialUser({ email: address, name: "Locked", password: PASSWORD });
    await createMembership(t.id, userId);
    const jar = new Jar();
    for (let i = 0; i < 5; i++)
      expect(
        (await call(jar, "/sign-in/email", { email: address, password: "wrong-password-1" })).status,
      ).toBe(401);
    const locked = await call(jar, "/sign-in/email", { email: address, password: PASSWORD });
    expect(locked.status).toBe(429);
    expect(((await locked.json()) as { code: string }).code).toBe("ACCOUNT_LOCKED");
    const actions = (
      await db("owner").auditLog.findMany({
        where: { tenantId: t.id, entityId: userId },
        orderBy: { id: "asc" },
      })
    ).map((r) => r.action);
    expect(actions).toEqual([
      "auth.sign_in_failed",
      "auth.sign_in_failed",
      "auth.sign_in_failed",
      "auth.sign_in_failed",
      "auth.locked_out",
    ]);
  });

  it("ends a session past its absolute lifetime", async () => {
    const t = await createTenant("auth-abs");
    const address = email("absolute");
    const userId = await createCredentialUser({ email: address, name: "Absolute", password: PASSWORD });
    await createMembership(t.id, userId);
    const jar = new Jar();
    await call(jar, "/sign-in/email", { email: address, password: PASSWORD });
    expect(await getAuthSession(jar.headers())).not.toBeNull();
    // Pretend the session was created 13 hours ago (absolute lifetime is 12 hours).
    await db("owner").session.updateMany({
      where: { userId },
      data: { createdAt: new Date(Date.now() - 13 * 3600_000) },
    });
    expect(await getAuthSession(jar.headers())).toBeNull();
    expect(await db("owner").session.count({ where: { userId } })).toBe(0);
    const expired = await db("owner").auditLog.findFirst({
      where: { tenantId: t.id, action: "auth.session_expired", entityId: userId },
    });
    expect(expired?.metadata).toEqual({ reason: "absolute" });
  });

  it("ends a session after the idle timeout", async () => {
    const address = email("idle");
    const userId = await createCredentialUser({ email: address, name: "Idle", password: PASSWORD });
    const jar = new Jar();
    await call(jar, "/sign-in/email", { email: address, password: PASSWORD });
    await db("owner").session.updateMany({
      where: { userId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(await getAuthSession(jar.headers())).toBeNull();
  });
});

describe("TOTP two-factor authentication", () => {
  it("enrols with a verified code, then requires the second factor at sign-in", async () => {
    const address = email("mfa");
    const userId = await createCredentialUser({ email: address, name: "MFA", password: PASSWORD });
    const jar = new Jar();
    await call(jar, "/sign-in/email", { email: address, password: PASSWORD });
    const enable = await call(jar, "/two-factor/enable", { password: PASSWORD });
    expect(enable.status).toBe(200);
    const { totpURI, backupCodes } = (await enable.json()) as { totpURI: string; backupCodes: string[] };
    expect(backupCodes).toHaveLength(10);
    const secret = new URL(totpURI).searchParams.get("secret")!;
    // Not enabled until a code is verified.
    expect(
      (await db("owner").user.findUniqueOrThrow({ where: { id: userId } })).twoFactorEnabled,
    ).toBeFalsy();
    expect((await call(jar, "/two-factor/verify-totp", { code: totp(secret) })).status).toBe(200);
    expect((await db("owner").user.findUniqueOrThrow({ where: { id: userId } })).twoFactorEnabled).toBe(true);
    await call(jar, "/sign-out", {});

    const second = new Jar();
    const first = await call(second, "/sign-in/email", { email: address, password: PASSWORD });
    expect(await first.json()).toMatchObject({ twoFactorRedirect: true });
    expect(await getAuthSession(second.headers())).toBeNull();
    expect((await call(second, "/two-factor/verify-totp", { code: "000000" })).status).toBe(401);
    expect((await call(second, "/two-factor/verify-totp", { code: totp(secret) })).status).toBe(200);
    expect((await getAuthSession(second.headers()))?.user.twoFactorEnabled).toBe(true);
  });
});

describe("OIDC single sign-on with just-in-time provisioning", () => {
  it("provisions a member from group claims and keeps SSO roles in sync", async () => {
    const tenant = await createTenant("sso");
    const domain = `sso-${randomUUID().slice(0, 6)}.example`;
    const adminRole = await systemRole("tenant_admin");
    await systemRole("cab_member");
    await systemRole("service_desk_agent");
    await systemRole("task_executor");

    // A Tenant Admin registers the IdP.
    const adminEmail = email("admin");
    const adminId = await createCredentialUser({ email: adminEmail, name: "Admin", password: PASSWORD });
    const adminMembership = await createMembership(tenant.id, adminId);
    await db("owner").roleAssignment.create({
      data: { id: uid(), tenantId: tenant.id, membershipId: adminMembership, roleId: adminRole },
    });
    const adminJar = new Jar();
    await call(adminJar, "/sign-in/email", { email: adminEmail, password: PASSWORD });
    const ctx = (await resolveContext({ userId: adminId, tenantId: tenant.id, requestId: "sso-1" }))!;
    const { providerId } = await registerTenantSso(ctx, adminJar.headers(), {
      protocol: "oidc",
      displayName: { ar: "دخول موحّد", en: "Company SSO" },
      issuer: oidc.issuer.url!,
      domains: [domain],
      groupRoleMap: { "grp-cab": "cab_member", "grp-sd": "service_desk_agent" },
      jitDefaultRoleKey: "task_executor",
      oidc: {
        clientId: "murshid-test",
        clientSecret: "test-secret",
        discoveryEndpoint: `${oidc.issuer.url}/.well-known/openid-configuration`,
      },
    });

    const signIn = async (groups: string[]) => {
      claims = { sub: "idp-user-1", email: `new.user@${domain}`, name: "New User", groups };
      const jar = new Jar();
      const start = await call(jar, "/sign-in/sso", { email: claims.email, callbackURL: "/dashboard" });
      expect(start.status).toBe(200);
      const { url } = (await start.json()) as { url: string };
      const authorize = await fetch(url, { redirect: "manual" });
      const callback = authorize.headers.get("location")!;
      expect(callback).toContain(`/api/auth/sso/callback/${providerId}`);
      const done = jar.take(
        await getAuth().handler(new Request(callback, { headers: { cookie: jar.header() } })),
      );
      expect(done.status).toBe(302);
      expect(done.headers.get("location")).toContain("/dashboard");
      return getAuthSession(jar.headers());
    };

    const first = await signIn(["grp-cab", "unrelated"]);
    expect(first?.user.email).toBe(`new.user@${domain}`);
    const userId = first!.userId;
    const roles = async () => {
      const m = await db("owner").tenantMembership.findFirstOrThrow({
        where: { tenantId: tenant.id, userId },
      });
      const assignments = await db("owner").roleAssignment.findMany({
        where: { membershipId: m.id },
        include: { role: true },
      });
      return assignments.map((a) => `${a.role.key}:${a.source}`).sort();
    };
    expect(await roles()).toEqual(["cab_member:sso"]);
    expect(
      await db("owner").auditLog.count({
        where: { tenantId: tenant.id, action: "auth.jit_provisioned", entityId: userId },
      }),
    ).toBe(1);

    // Group membership changed at the IdP: the next sign-in follows it.
    await signIn(["grp-sd"]);
    expect(await roles()).toEqual(["service_desk_agent:sso"]);
    await signIn([]);
    expect(await roles()).toEqual(["task_executor:sso"]);
    expect(
      await db("owner").auditLog.count({
        where: {
          tenantId: tenant.id,
          action: "auth.sign_in",
          entityId: userId,
          metadata: { equals: { method: "sso" } },
        },
      }),
    ).toBe(3);
  });

  it("does not expose SSO provider registration over HTTP", async () => {
    const res = await call(new Jar(), "/sso/register", {
      providerId: "x",
      issuer: "https://idp.example",
      domain: "x.example",
    });
    expect(res.status).toBe(404);
  });
});

/** A throwaway RSA key and self-signed certificate for the test IdP. */
function testSigningKey(): { key: string; cert: string } {
  const dir = mkdtempSync(join(tmpdir(), "murshid-saml-"));
  try {
    const key = join(dir, "key.pem");
    const cert = join(dir, "cert.pem");
    execFileSync(
      "openssl",
      ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1"].concat([
        "-keyout",
        key,
        "-out",
        cert,
        "-subj",
        "/CN=Murshid test IdP",
      ]),
      { stdio: "ignore" },
    );
    return { key: readFileSync(key, "utf8"), cert: readFileSync(cert, "utf8") };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("SAML single sign-on with just-in-time provisioning", () => {
  // Entra ID's claim name for group object IDs.
  const GROUPS = "http://schemas.microsoft.com/ws/2008/06/identity/claims/groups";
  const IDP_ENTITY = "https://idp.saml-test.example/entity";
  const IDP_SSO = "https://idp.saml-test.example/sso";

  it("signs in from a signed assertion, maps groups to roles, and refuses replays and tampering", async () => {
    const signing = testSigningKey();
    const tenant = await createTenant("saml");
    const domain = `saml-${randomUUID().slice(0, 6)}.example`;
    const adminRole = await systemRole("tenant_admin");
    await systemRole("cab_member");
    await systemRole("task_executor");

    const adminEmail = email("saml-admin");
    const adminId = await createCredentialUser({ email: adminEmail, name: "Admin", password: PASSWORD });
    const adminMembership = await createMembership(tenant.id, adminId);
    await db("owner").roleAssignment.create({
      data: { id: uid(), tenantId: tenant.id, membershipId: adminMembership, roleId: adminRole },
    });
    const adminJar = new Jar();
    await call(adminJar, "/sign-in/email", { email: adminEmail, password: PASSWORD });
    const ctx = (await resolveContext({ userId: adminId, tenantId: tenant.id, requestId: "saml-1" }))!;
    const { providerId } = await registerTenantSso(ctx, adminJar.headers(), {
      protocol: "saml",
      displayName: { ar: "دخول موحّد", en: "Company SAML" },
      issuer: IDP_ENTITY,
      domains: [domain],
      groupsClaim: GROUPS,
      groupRoleMap: { "0f6c-cab": "cab_member" },
      jitDefaultRoleKey: "task_executor",
      saml: { entryPoint: IDP_SSO, cert: signing.cert },
    });

    // The IdP side: Murshid's published SP metadata, and an IdP that signs with the test key.
    const metadata = await call(new Jar(), `/sso/saml2/sp/metadata?providerId=${providerId}`);
    expect(metadata.status).toBe(200);
    const sp = saml.ServiceProvider({ metadata: await metadata.text() });
    const spEntityId = sp.entityMeta.getEntityID();
    const acs = `${APP}/api/auth/sso/saml2/sp/acs/${providerId}`;
    expect(spEntityId).toBe(samlEntityId(APP, providerId));
    expect(sp.entityMeta.isWantAssertionsSigned()).toBe(true);
    const idp = saml.IdentityProvider({
      entityID: IDP_ENTITY,
      privateKey: signing.key,
      signingCert: signing.cert,
      singleSignOnService: [
        { Binding: "urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect", Location: IDP_SSO },
      ],
    });

    const user = `saml.user@${domain}`;
    /** Starts SP-initiated sign-in and returns a signed SAMLResponse for it. */
    const assertion = async (groups: string[]) => {
      const start = await call(new Jar(), "/sign-in/sso", { email: user, callbackURL: "/dashboard" });
      expect(start.status).toBe(200);
      const url = new URL(((await start.json()) as { url: string }).url);
      expect(url.origin + url.pathname).toBe(IDP_SSO);
      const request = inflateRawSync(Buffer.from(url.searchParams.get("SAMLRequest")!, "base64")).toString();
      const requestId = /\sID="([^"]+)"/.exec(request)![1]!;
      const now = new Date();
      const later = new Date(now.getTime() + 5 * 60_000).toISOString();
      const issued = now.toISOString();
      const values = groups.map((g) => `<saml:AttributeValue>${g}</saml:AttributeValue>`).join("");
      const responseId = `_${randomUUID()}`;
      const assertionId = `_${randomUUID()}`;
      const xml =
        `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="${responseId}" Version="2.0" IssueInstant="${issued}" Destination="${acs}" InResponseTo="${requestId}">` +
        `<saml:Issuer>${IDP_ENTITY}</saml:Issuer>` +
        `<samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status>` +
        `<saml:Assertion ID="${assertionId}" Version="2.0" IssueInstant="${issued}">` +
        `<saml:Issuer>${IDP_ENTITY}</saml:Issuer>` +
        `<saml:Subject><saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">${user}</saml:NameID>` +
        `<saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData NotOnOrAfter="${later}" Recipient="${acs}" InResponseTo="${requestId}"/></saml:SubjectConfirmation></saml:Subject>` +
        `<saml:Conditions NotBefore="${issued}" NotOnOrAfter="${later}"><saml:AudienceRestriction><saml:Audience>${spEntityId.replaceAll("&", "&amp;")}</saml:Audience></saml:AudienceRestriction></saml:Conditions>` +
        `<saml:AuthnStatement AuthnInstant="${issued}" SessionIndex="${assertionId}"><saml:AuthnContext><saml:AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:PasswordProtectedTransport</saml:AuthnContextClassRef></saml:AuthnContext></saml:AuthnStatement>` +
        `<saml:AttributeStatement><saml:Attribute Name="displayName"><saml:AttributeValue>SAML User</saml:AttributeValue></saml:Attribute>` +
        `<saml:Attribute Name="${GROUPS}">${values}</saml:Attribute></saml:AttributeStatement>` +
        `</saml:Assertion></samlp:Response>`;
      const { context } = await idp.createLoginResponse(sp, { extract: {} }, "post", { email: user }, () => ({
        id: responseId,
        context: xml,
      }));
      return { SAMLResponse: context, RelayState: url.searchParams.get("RelayState") ?? "" };
    };

    /** Posts the response to the ACS as the browser would, cross-site and without cookies. */
    const post = async (form: { SAMLResponse: string; RelayState: string }) => {
      const jar = new Jar();
      const res = jar.take(
        await getAuth().handler(
          new Request(acs, {
            method: "POST",
            headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "vitest" },
            body: new URLSearchParams(form),
          }),
        ),
      );
      return { res, session: await getAuthSession(jar.headers()) };
    };

    const roles = async (userId: string) => {
      const m = await db("owner").tenantMembership.findFirstOrThrow({
        where: { tenantId: tenant.id, userId },
      });
      const assignments = await db("owner").roleAssignment.findMany({
        where: { membershipId: m.id },
        include: { role: true },
      });
      return assignments.map((a) => `${a.role.key}:${a.source}`).sort();
    };

    const first = await assertion(["0f6c-cab", "unmapped-group"]);
    const signedIn = await post(first);
    expect(signedIn.res.status).toBe(302);
    expect(signedIn.res.headers.get("location")).toBe("/dashboard");
    expect(signedIn.session?.user.email).toBe(user);
    const userId = signedIn.session!.userId;
    expect(await roles(userId)).toEqual(["cab_member:sso"]);

    // The same response again is a replay.
    const replay = await post(first);
    expect(replay.res.headers.get("location")).toContain("error=");
    expect(replay.session).toBeNull();

    // Changing signed content (swapping an asserted group for a privileged one) breaks the
    // signature, so the response is refused and roles stay as they were.
    const fresh = await assertion(["unmapped-group"]);
    const original = Buffer.from(fresh.SAMLResponse, "base64").toString();
    const forged = original.replace(
      "<saml:AttributeValue>unmapped-group</saml:AttributeValue>",
      "<saml:AttributeValue>0f6c-cab</saml:AttributeValue>",
    );
    expect(forged).not.toBe(original);
    const tampered = await post({ ...fresh, SAMLResponse: Buffer.from(forged).toString("base64") });
    expect(tampered.res.headers.get("location")).toContain("error=");
    expect(tampered.session).toBeNull();
    expect(await roles(userId)).toEqual(["cab_member:sso"]);

    // The RelayState is single-use: the refused attempt spent it, so even the genuine response
    // for that request no longer signs in.
    const spent = await post(fresh);
    expect(spent.res.headers.get("location")).toContain("error=invalid_state");
    expect(spent.session).toBeNull();

    // A response signed with any key other than the registered certificate is refused.
    const rogueKey = testSigningKey();
    const rogue = saml.IdentityProvider({
      entityID: IDP_ENTITY,
      privateKey: rogueKey.key,
      signingCert: rogueKey.cert,
      singleSignOnService: [
        { Binding: "urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect", Location: IDP_SSO },
      ],
    });
    const genuine = await assertion(["0f6c-cab"]);
    const unsigned = Buffer.from(genuine.SAMLResponse, "base64")
      .toString()
      .replace(/<ds:Signature[\s\S]*?<\/ds:Signature>/, "");
    expect(unsigned).not.toContain("Signature");
    const { context: resigned } = await rogue.createLoginResponse(
      sp,
      { extract: {} },
      "post",
      { email: user },
      () => ({
        id: "_rogue",
        context: unsigned,
      }),
    );
    const rogueAttempt = await post({ ...genuine, SAMLResponse: resigned });
    expect(rogueAttempt.res.headers.get("location")).toContain("error=");
    expect(rogueAttempt.session).toBeNull();

    // A new request with no mapped group signs in with the tenant's default role.
    const next = await post(await assertion(["unmapped-group"]));
    expect(next.session?.userId).toBe(userId);
    expect(await roles(userId)).toEqual(["task_executor:sso"]);
    expect(
      await db("owner").auditLog.count({
        where: {
          tenantId: tenant.id,
          action: "auth.sign_in",
          entityId: userId,
          metadata: { equals: { method: "sso" } },
        },
      }),
    ).toBe(2);
  });
});
