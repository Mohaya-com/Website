import { db, withTenant } from "@murshid/db";
import { newId, type LocalizedText } from "@murshid/shared";
import { z } from "zod";
import { isPlatformAdmin } from "../context";
import { ForbiddenError } from "../errors";

export interface PlatformTenantRow {
  id: string;
  slug: string;
  name: LocalizedText;
  status: string;
  createdAt: Date;
  memberCount: number;
}

async function assertPlatformAdmin(userId: string) {
  if (!(await isPlatformAdmin(userId))) throw new ForbiddenError("tenant:manage");
}

/** Tenant metadata only; no tenant business data (docs/ARCHITECTURE.md §5). */
export async function platformListTenants(userId: string): Promise<PlatformTenantRow[]> {
  await assertPlatformAdmin(userId);
  const rows = await db("platform").$queryRaw<
    Array<{
      id: string;
      slug: string;
      name: LocalizedText;
      status: string;
      created_at: Date;
      member_count: bigint;
    }>
  >`SELECT * FROM app.platform_list_tenants()`;
  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    status: r.status,
    createdAt: r.created_at,
    memberCount: Number(r.member_count),
  }));
}

export const BreakGlassSchema = z.object({
  tenantId: z.uuid(),
  reason: z.string().trim().min(10).max(1000),
  minutes: z.number().int().min(5).max(240),
});

/** Opens a time-limited, audited, read-only grant on a tenant for a platform administrator. */
export async function openBreakGlass(
  userId: string,
  raw: z.input<typeof BreakGlassSchema>,
  meta: { requestId?: string; clientIp?: string | null } = {},
): Promise<string> {
  const input = BreakGlassSchema.parse(raw);
  const [row] = await withTenant(
    { tenantId: null, userId, actorType: "platform", requestId: meta.requestId, clientIp: meta.clientIp },
    (tx) =>
      tx.$queryRaw<
        Array<{ id: string }>
      >`SELECT app.platform_open_break_glass(${newId()}::uuid, ${input.tenantId}::uuid, ${input.reason}, ${input.minutes}::int) AS id`,
  );
  return row!.id;
}
