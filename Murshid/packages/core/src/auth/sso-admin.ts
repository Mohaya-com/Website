import { randomBytes } from "node:crypto";
import { type Prisma } from "@murshid/db";
import { newId, SYSTEM_ROLE_KEYS, type LocalizedText } from "@murshid/shared";
import { z } from "zod";
import { config } from "../config";
import { audit, requirePermission, withContext, type RequestContext } from "../context";
import { ValidationError } from "../errors";
import { getAuth } from "./instance";

const Domain = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^(?=.{1,253}$)([a-z0-9-]+\.)+[a-z]{2,}$/, "invalid domain");

export const RegisterSsoSchema = z
  .object({
    protocol: z.enum(["oidc", "saml"]),
    displayName: z.object({ ar: z.string().min(1).max(120), en: z.string().min(1).max(120) }),
    issuer: z.url(),
    domains: z.array(Domain).min(1).max(20),
    groupRoleMap: z.record(z.string().min(1).max(200), z.string().min(1).max(64)).default({}),
    jitDefaultRoleKey: z.string().min(1).max(64).nullable().default("task_executor"),
    /** Claim or attribute that carries group ids. */
    groupsClaim: z.string().min(1).max(300).default("groups"),
    oidc: z
      .object({
        clientId: z.string().min(1),
        clientSecret: z.string().min(1),
        discoveryEndpoint: z.url().optional(),
        scopes: z.array(z.string()).optional(),
      })
      .optional(),
    /** For SAML, `issuer` is the IdP's entity ID. Murshid's own SP entity ID is derived. */
    saml: z
      .object({
        entryPoint: z.url(),
        /** IdP signing certificate (PEM or base64 body). */
        cert: z.string().min(1),
        /** Expected audience if the IdP is configured with something other than the SP entity ID. */
        audience: z.string().optional(),
      })
      .optional(),
  })
  .refine((v) => (v.protocol === "oidc" ? !!v.oidc : !!v.saml), {
    message: "protocol settings are required",
    path: ["protocol"],
  });

export type RegisterSsoInput = z.input<typeof RegisterSsoSchema>;

/** Murshid's SAML service-provider entity ID for a provider: its metadata URL. */
export function samlEntityId(appUrl: string, providerId: string): string {
  return `${appUrl}/api/auth/sso/saml2/sp/metadata?providerId=${encodeURIComponent(providerId)}`;
}

/**
 * Registers a tenant's identity provider with Better Auth and records the tenant mapping
 * (email domains, group-to-role map, JIT default role). Requires sso:manage.
 */
export async function registerTenantSso(
  ctx: RequestContext,
  headers: Headers,
  raw: RegisterSsoInput,
): Promise<{ id: string; providerId: string }> {
  requirePermission(ctx, "sso:manage");
  const input = RegisterSsoSchema.parse(raw);
  const roleKeys = new Set([
    ...Object.values(input.groupRoleMap),
    ...(input.jitDefaultRoleKey ? [input.jitDefaultRoleKey] : []),
  ]);
  const known = await withContext(ctx, (tx) =>
    tx.role.findMany({ where: { key: { in: [...roleKeys] } }, select: { key: true } }),
  );
  const knownKeys = new Set([...known.map((r) => r.key), ...SYSTEM_ROLE_KEYS]);
  const unknown = [...roleKeys].filter((k) => !knownKeys.has(k));
  if (unknown.length > 0) throw new ValidationError(`Unknown role keys: ${unknown.join(", ")}`, { unknown });

  const providerId = `${ctx.tenant.slug}-${input.protocol}-${randomBytes(3).toString("hex")}`;
  const mapping = { extraFields: { groups: input.groupsClaim } };
  const appUrl = config().APP_URL;
  // Better Auth treats a SAML provider's `issuer` as the service provider's entity ID and
  // takes the IdP's entity ID from idpMetadata. Murshid's SP entity ID is its metadata URL,
  // which is what tenant admins give their IdP.
  const spEntityId = samlEntityId(appUrl, providerId);
  await getAuth().api.registerSSOProvider({
    headers,
    body: {
      providerId,
      issuer: input.saml ? spEntityId : input.issuer,
      domain: input.domains.join(","),
      ...(input.oidc
        ? {
            oidcConfig: {
              clientId: input.oidc.clientId,
              clientSecret: input.oidc.clientSecret,
              discoveryEndpoint: input.oidc.discoveryEndpoint,
              scopes: input.oidc.scopes,
              pkce: true,
              mapping,
            },
          }
        : {}),
      ...(input.saml
        ? {
            samlConfig: {
              entryPoint: input.saml.entryPoint,
              cert: input.saml.cert,
              audience: input.saml.audience ?? spEntityId,
              // Where to land after sign-in when the request carries no callback URL.
              callbackUrl: `${appUrl}/dashboard`,
              // Entra ID and AD FS sign the assertion by default; an unsigned one is refused.
              wantAssertionsSigned: true,
              spMetadata: { entityID: spEntityId },
              idpMetadata: {
                entityID: input.issuer,
                singleSignOnService: [
                  {
                    Binding: "urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect",
                    Location: input.saml.entryPoint,
                  },
                ],
              },
              mapping,
            },
          }
        : {}),
    },
  });
  const id = newId();
  await withContext(ctx, async (tx) => {
    await tx.tenantSsoConfig.create({
      data: {
        id,
        tenantId: ctx.tenantId,
        providerId,
        protocol: input.protocol,
        displayName: input.displayName as unknown as Prisma.InputJsonValue,
        emailDomains: input.domains,
        groupRoleMap: input.groupRoleMap,
        jitDefaultRoleKey: input.jitDefaultRoleKey ?? "",
        enabled: true,
      },
    });
    await audit(tx, ctx, {
      action: "sso.provider_registered",
      entityType: "tenant_sso_config",
      entityId: id,
      metadata: { providerId, protocol: input.protocol, domains: input.domains },
    });
  });
  return { id, providerId };
}

export interface TenantSsoSummary {
  id: string;
  providerId: string;
  protocol: "oidc" | "saml";
  displayName: LocalizedText;
  emailDomains: string[];
  groupRoleMap: Record<string, string>;
  jitDefaultRoleKey: string;
  enabled: boolean;
  createdAt: Date;
}

export async function listTenantSso(ctx: RequestContext): Promise<TenantSsoSummary[]> {
  requirePermission(ctx, "sso:manage");
  const rows = await withContext(ctx, (tx) => tx.tenantSsoConfig.findMany({ orderBy: { createdAt: "asc" } }));
  return rows.map((r) => ({
    id: r.id,
    providerId: r.providerId,
    protocol: r.protocol,
    displayName: r.displayName as LocalizedText,
    emailDomains: r.emailDomains,
    groupRoleMap: r.groupRoleMap as Record<string, string>,
    jitDefaultRoleKey: r.jitDefaultRoleKey,
    enabled: r.enabled,
    createdAt: r.createdAt,
  }));
}

export async function setTenantSsoEnabled(ctx: RequestContext, id: string, enabled: boolean): Promise<void> {
  requirePermission(ctx, "sso:manage");
  await withContext(ctx, (tx) => tx.tenantSsoConfig.update({ where: { id }, data: { enabled } }));
}
