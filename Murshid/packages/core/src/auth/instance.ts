import { sso } from "@better-auth/sso";
import { db } from "@murshid/db";
import { newId } from "@murshid/shared";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, createAuthMiddleware, getSessionFromCtx, isAPIError } from "better-auth/api";
import { twoFactor } from "better-auth/plugins/two-factor";
import { config } from "../config";
import { findUserIdByEmail, recordAuthEvent } from "./events";
import { redisClient, redisLockout, redisRateLimitStorage, type Lockout } from "./limits";
import { provisionSsoUser } from "./provisioning";

export interface AuthDeps {
  /** Override for tests. */
  lockout?: Lockout;
  rateLimit?: boolean;
  trustedOrigins?: string[];
}

/** HTTP paths that are never exposed: users are created by admins, the seed or SSO, and SSO
 * providers are registered through the admin service (which checks sso:manage). */
export const DISABLED_PATHS = [
  "/sign-up/email",
  "/sso/register",
  "/sso/update-provider",
  "/sso/delete-provider",
  "/sso/request-domain-verification",
  "/sso/verify-domain",
  "/delete-user",
  "/change-email",
];

const SIGN_IN_PATHS = new Set([
  "/sign-in/email",
  "/two-factor/verify-totp",
  "/two-factor/verify-backup-code",
]);

function clientInfo(headers: Headers | undefined) {
  const forwarded = headers?.get("x-forwarded-for")?.split(",")[0]?.trim();
  return {
    clientIp: forwarded || headers?.get("x-real-ip") || null,
    userAgent: headers?.get("user-agent") ?? null,
  };
}

export function createAuth(deps: AuthDeps = {}) {
  const cfg = config();
  const redis = redisClient(cfg.REDIS_URL);
  const lockout =
    deps.lockout ??
    redisLockout(redis, { maxAttempts: cfg.LOCKOUT_MAX_ATTEMPTS, windowMinutes: cfg.LOCKOUT_WINDOW_MINUTES });
  const secure = cfg.APP_URL.startsWith("https://");

  return betterAuth({
    appName: "QuPetra",
    baseURL: cfg.APP_URL,
    basePath: "/api/auth",
    secret: cfg.BETTER_AUTH_SECRET,
    trustedOrigins: [cfg.APP_URL, ...(deps.trustedOrigins ?? cfg.AUTH_TRUSTED_ORIGINS)],
    database: prismaAdapter(db("app"), { provider: "postgresql" }),
    disabledPaths: DISABLED_PATHS,
    user: {
      additionalFields: {
        locale: { type: "string", required: false, input: false },
        theme: { type: "string", required: false, input: false },
      },
    },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      requireEmailVerification: false,
    },
    session: {
      // Platform idle timeout: each request at least a minute after the last refresh slides the expiry.
      expiresIn: cfg.SESSION_IDLE_MINUTES * 60,
      updateAge: 60,
      // Sessions are always read from the database so revocation takes effect at once.
      cookieCache: { enabled: false },
    },
    rateLimit: {
      enabled: deps.rateLimit ?? cfg.AUTH_RATE_LIMIT,
      window: 60,
      max: 120,
      customRules: {
        "/sign-in/email": { window: 60, max: 10 },
        "/sign-in/sso": { window: 60, max: 20 },
        "/two-factor/*": { window: 60, max: 10 },
      },
      customStorage: redisRateLimitStorage(redis),
    },
    advanced: {
      cookiePrefix: "murshid",
      useSecureCookies: secure,
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax", secure },
      database: { generateId: () => newId() },
      ipAddress: { ipAddressHeaders: ["x-forwarded-for", "x-real-ip"] },
    },
    account: { accountLinking: { enabled: false } },
    plugins: [
      twoFactor({
        issuer: "QuPetra",
        skipVerificationOnEnable: false,
        backupCodeOptions: { amount: 10, length: 10 },
      }),
      sso({
        organizationProvisioning: { disabled: true },
        provisionUserOnEveryLogin: true,
        disableImplicitSignUp: false,
        async provisionUser({ user, userInfo, provider }) {
          const result = await provisionSsoUser({
            userId: user.id,
            email: user.email,
            providerId: provider.providerId,
            groups: userInfo.groups,
          });
          if (!result)
            throw new APIError("FORBIDDEN", {
              code: "SSO_NOT_PROVISIONED",
              message: "This identity provider is not enabled for any organization.",
            });
        },
      }),
    ],
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === "/sign-in/email") {
          const email = typeof ctx.body?.email === "string" ? ctx.body.email : "";
          const retryAfter = email ? await lockout.lockedFor(email) : null;
          if (retryAfter !== null) {
            throw new APIError("TOO_MANY_REQUESTS", {
              code: "ACCOUNT_LOCKED",
              message: `Too many failed attempts. Try again in ${Math.ceil(retryAfter / 60)} minute(s).`,
            });
          }
        }
        if (ctx.path === "/sign-out") {
          const session = await getSessionFromCtx(ctx).catch(() => null);
          if (session)
            await recordAuthEvent({
              userId: session.user.id,
              action: "auth.sign_out",
              ...clientInfo(ctx.headers),
            });
        }
      }),
      after: createAuthMiddleware(async (ctx) => {
        const info = clientInfo(ctx.headers);
        const newSession = ctx.context.newSession;
        if (newSession && (SIGN_IN_PATHS.has(ctx.path) || ctx.path.startsWith("/sso/"))) {
          const method = ctx.path.startsWith("/sso/")
            ? "sso"
            : ctx.path === "/sign-in/email"
              ? "password"
              : "password+mfa";
          if (ctx.path === "/sign-in/email" || ctx.path.startsWith("/two-factor/"))
            await lockout.reset(newSession.user.email);
          await recordAuthEvent({
            userId: newSession.user.id,
            action: "auth.sign_in",
            metadata: { method },
            ...info,
          });
          return;
        }
        if (ctx.path === "/sign-in/email" && isAPIError(ctx.context.returned)) {
          const email = typeof ctx.body?.email === "string" ? ctx.body.email : "";
          const code = (ctx.context.returned as APIError).body?.code;
          if (!email || code === "ACCOUNT_LOCKED") return;
          const { attempts, locked } = await lockout.fail(email);
          const userId = await findUserIdByEmail(email);
          if (userId) {
            await recordAuthEvent({
              userId,
              action: locked ? "auth.locked_out" : "auth.sign_in_failed",
              metadata: { attempts },
              ...info,
            });
          }
        }
      }),
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;

const cache = globalThis as unknown as { __murshidAuth?: Auth };

/** The process-wide Better Auth instance. */
export function getAuth(): Auth {
  cache.__murshidAuth ??= createAuth();
  return cache.__murshidAuth;
}

/** For tests that change the configuration. */
export function resetAuth(): void {
  cache.__murshidAuth = undefined;
}
