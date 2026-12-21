"use server";
import { AppError, ForbiddenError, SodViolationError, toErrorResponse } from "@murshid/core";
import { registerTenantSso, setTenantSsoEnabled } from "@murshid/core/auth";
import {
  importTenantPack,
  PackValidationError,
  type ImportResult,
  type PackIssue,
} from "@murshid/core/frameworks";
import { runFullAuditCheck } from "@murshid/core/audit";
import { assignRole, revokeRole } from "@murshid/core/identity";
import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { actionContext, requestMeta } from "@/lib/context";

export type ActionResult<T = null> =
  { ok: true; data: T } | { ok: false; code: string; message: string; issues?: PackIssue[] };

function fail(error: unknown): ActionResult<never> {
  if (error instanceof PackValidationError)
    return { ok: false, code: "invalid_pack", message: error.message, issues: error.issues };
  if (error instanceof ZodError)
    return { ok: false, code: "validation_failed", message: error.issues.map((i) => i.message).join("; ") };
  if (error instanceof SodViolationError || error instanceof ForbiddenError || error instanceof AppError) {
    const { body } = toErrorResponse(error);
    return { ok: false, code: body.error.code, message: body.error.message };
  }
  console.error(error);
  return { ok: false, code: "internal", message: "Internal error" };
}

export async function assignRoleAction(input: {
  membershipId: string;
  roleId: string;
  reason: string;
}): Promise<ActionResult> {
  try {
    const ctx = await actionContext();
    await assignRole(ctx, { membershipId: input.membershipId, roleId: input.roleId, reason: input.reason });
    revalidatePath("/admin/users");
    return { ok: true, data: null };
  } catch (e) {
    return fail(e);
  }
}

export async function revokeRoleAction(input: {
  assignmentId: string;
  reason: string;
}): Promise<ActionResult> {
  try {
    const ctx = await actionContext();
    await revokeRole(ctx, input);
    revalidatePath("/admin/users");
    return { ok: true, data: null };
  } catch (e) {
    return fail(e);
  }
}

export async function importPackAction(input: {
  text: string;
  fileName: string;
  dryRun: boolean;
}): Promise<ActionResult<ImportResult>> {
  try {
    const ctx = await actionContext();
    const result = await importTenantPack(ctx, input);
    revalidatePath("/admin/frameworks");
    revalidatePath("/frameworks");
    return { ok: true, data: result };
  } catch (e) {
    return fail(e);
  }
}

export async function registerSsoAction(input: {
  displayNameAr: string;
  displayNameEn: string;
  issuer: string;
  discoveryEndpoint: string;
  clientId: string;
  clientSecret: string;
  domains: string;
  groupMap: string;
  defaultRole: string;
}): Promise<ActionResult<{ providerId: string }>> {
  try {
    const ctx = await actionContext();
    const groupRoleMap = Object.fromEntries(
      input.groupMap
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => {
          const i = l.lastIndexOf("=");
          return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
        })
        .filter(([g, r]) => g && r),
    );
    const { headers } = await requestMeta();
    const result = await registerTenantSso(ctx, new Headers(headers), {
      protocol: "oidc",
      displayName: { ar: input.displayNameAr, en: input.displayNameEn },
      issuer: input.issuer,
      domains: input.domains
        .split(",")
        .map((d) => d.trim())
        .filter(Boolean),
      groupRoleMap,
      jitDefaultRoleKey: input.defaultRole || null,
      oidc: {
        clientId: input.clientId,
        clientSecret: input.clientSecret,
        discoveryEndpoint: input.discoveryEndpoint || undefined,
      },
    });
    revalidatePath("/admin/sso");
    return { ok: true, data: { providerId: result.providerId } };
  } catch (e) {
    return fail(e);
  }
}

export async function toggleSsoAction(formData: FormData): Promise<void> {
  const ctx = await actionContext();
  await setTenantSsoEnabled(ctx, String(formData.get("id")), formData.get("enabled") === "true");
  revalidatePath("/admin/sso");
}

/** Re-hashes the tenant's whole audit chain now and saves it as the checkpoint the viewer builds on. */
export async function fullAuditCheckAction(): Promise<void> {
  const ctx = await actionContext();
  await runFullAuditCheck(ctx);
  revalidatePath("/admin/audit");
}
