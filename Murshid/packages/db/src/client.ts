import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client";
import { databaseUrls } from "./urls";

/** Which database role a client connects as (docs/ARCHITECTURE.md §5). */
export type DbRole = "app" | "platform" | "owner";
export type DbTarget = "main" | "test";

const cache = globalThis as unknown as { __murshidClients?: Map<string, PrismaClient> };

function currentTarget(): DbTarget {
  return process.env.MURSHID_DB_TARGET === "test" ? "test" : "main";
}

export function createClient(url: string, max = Number(process.env.DATABASE_POOL_MAX ?? 10)): PrismaClient {
  const adapter = new PrismaPg({ connectionString: url, max });
  return new PrismaClient({ adapter });
}

/**
 * Shared Prisma client for a role. The app role is subject to row-level security, so its
 * queries must run inside withTenant(); the owner role is for migrations, seed and CLIs only.
 */
export function db(role: DbRole = "app", target: DbTarget = currentTarget()): PrismaClient {
  const key = `${target}:${role}`;
  cache.__murshidClients ??= new Map();
  let client = cache.__murshidClients.get(key);
  if (!client) {
    const urls = databaseUrls(target);
    client = createClient(role === "app" ? urls.app : role === "platform" ? urls.platform : urls.owner);
    cache.__murshidClients.set(key, client);
  }
  return client;
}

export async function disconnectAll(): Promise<void> {
  const clients = [...(cache.__murshidClients?.values() ?? [])];
  cache.__murshidClients?.clear();
  await Promise.all(clients.map((c) => c.$disconnect()));
}
