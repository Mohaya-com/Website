/**
 * Fixtures for integration tests. They write as the owner role (bypassing RLS) so tests can
 * set up several tenants, then exercise the app role through withTenant().
 */
import { randomUUID } from "node:crypto";
import { newId } from "@murshid/shared";
import { db } from "./client";

export const uid = (): string => newId();

export async function createTenant(label = "t"): Promise<{ id: string; slug: string }> {
  const id = uid();
  const slug = `${label}-${randomUUID().slice(0, 8)}`;
  await db("owner").tenant.create({
    data: { id, slug, name: { ar: `منشأة ${label}`, en: `Tenant ${label}` } },
  });
  return { id, slug };
}

export async function createUser(label = "user"): Promise<{ id: string; email: string }> {
  const id = uid();
  const email = `${label}-${randomUUID().slice(0, 8)}@test.example`;
  await db("owner").user.create({ data: { id, name: label, email } });
  return { id, email };
}

export async function createMembership(tenantId: string, userId: string): Promise<string> {
  const id = uid();
  await db("owner").tenantMembership.create({ data: { id, tenantId, userId } });
  return id;
}

export async function createDepartment(tenantId: string, code: string): Promise<string> {
  const id = uid();
  await db("owner").department.create({ data: { id, tenantId, code, name: { ar: code, en: code } } });
  return id;
}
