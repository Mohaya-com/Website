/** Connection URLs derived from the environment. See .env.example. */
export interface DatabaseUrls {
  admin: string | undefined;
  owner: string;
  app: string;
  platform: string;
  shadowOwner: string;
}

const PLACEHOLDER = "postgresql://localhost:5432/murshid_unset";

function withDatabase(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
}

/**
 * Returns the URLs for the main database, or for the test database when `target` is "test".
 * The test database shares roles with the main one and differs only by name.
 */
export function databaseUrls(
  target: "main" | "test" = "main",
  env: NodeJS.ProcessEnv = process.env,
): DatabaseUrls {
  const owner = env.DATABASE_OWNER_URL ?? PLACEHOLDER;
  const app = env.DATABASE_URL ?? PLACEHOLDER;
  const platform = env.DATABASE_PLATFORM_URL ?? PLACEHOLDER;
  const shadowName = env.SHADOW_DATABASE_NAME ?? "murshid_shadow";
  if (target === "main") {
    return {
      admin: env.DATABASE_ADMIN_URL,
      owner,
      app,
      platform,
      shadowOwner: withDatabase(owner, shadowName),
    };
  }
  const testName = env.TEST_DATABASE_NAME ?? "murshid_test";
  return {
    admin: env.DATABASE_ADMIN_URL,
    owner: withDatabase(owner, testName),
    app: withDatabase(app, testName),
    platform: withDatabase(platform, testName),
    shadowOwner: withDatabase(owner, shadowName),
  };
}

export function databaseName(url: string): string {
  return decodeURIComponent(new URL(url).pathname.replace(/^\//, ""));
}

export function credentials(url: string): { user: string; password: string } {
  const u = new URL(url);
  return { user: decodeURIComponent(u.username), password: decodeURIComponent(u.password) };
}
