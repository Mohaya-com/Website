import type { Permission } from "./permissions";

/**
 * Scoped role-based access control (docs/ARCHITECTURE.md §6).
 *
 * A role assignment is tenant-wide or limited to one framework, domain, department or group.
 * `can(subject, permission)` without a resource only counts tenant-wide grants, so a scoped
 * grant can never pass a tenant-wide check by accident. Pass the resource's scope attributes
 * to let scoped grants apply.
 */

export type ScopeType = "tenant" | "framework" | "domain" | "department" | "group";

export interface Assignment {
  roleKey: string;
  permissions: readonly string[];
  scopeType: ScopeType;
  /** NULL for tenant scope. */
  scopeId: string | null;
}

export interface Subject {
  assignments: readonly Assignment[];
}

/** Scope attributes of the resource being accessed. */
export interface ResourceScope {
  frameworkId?: string | null;
  domainId?: string | null;
  departmentId?: string | null;
  groupIds?: readonly string[];
}

export function assignmentGrants(a: Assignment, permission: Permission, resource?: ResourceScope): boolean {
  if (!a.permissions.includes(permission)) return false;
  if (a.scopeType === "tenant") return true;
  if (!resource || !a.scopeId) return false;
  switch (a.scopeType) {
    case "framework":
      return resource.frameworkId === a.scopeId;
    case "domain":
      return resource.domainId === a.scopeId;
    case "department":
      return resource.departmentId === a.scopeId;
    case "group":
      return resource.groupIds?.includes(a.scopeId) ?? false;
  }
}

export function can(subject: Subject, permission: Permission, resource?: ResourceScope): boolean {
  return subject.assignments.some((a) => assignmentGrants(a, permission, resource));
}

/** True when the permission is granted in at least one scope (for navigation; filter items per resource). */
export function canInSomeScope(subject: Subject, permission: Permission): boolean {
  return subject.assignments.some((a) => a.permissions.includes(permission));
}

export interface PermissionScopes {
  tenantWide: boolean;
  frameworkIds: string[];
  domainIds: string[];
  departmentIds: string[];
  groupIds: string[];
}

/** Where a permission applies, for building filtered queries. */
export function scopesFor(subject: Subject, permission: Permission): PermissionScopes {
  const result: PermissionScopes = {
    tenantWide: false,
    frameworkIds: [],
    domainIds: [],
    departmentIds: [],
    groupIds: [],
  };
  for (const a of subject.assignments) {
    if (!a.permissions.includes(permission)) continue;
    if (a.scopeType === "tenant") result.tenantWide = true;
    else if (a.scopeId) {
      const list = {
        framework: result.frameworkIds,
        domain: result.domainIds,
        department: result.departmentIds,
        group: result.groupIds,
      }[a.scopeType];
      if (!list.includes(a.scopeId)) list.push(a.scopeId);
    }
  }
  return result;
}

export class ForbiddenError extends Error {
  readonly permission: Permission;
  constructor(permission: Permission) {
    super(`Missing permission: ${permission}`);
    this.name = "ForbiddenError";
    this.permission = permission;
  }
}

export function assertCan(subject: Subject, permission: Permission, resource?: ResourceScope): void {
  if (!can(subject, permission, resource)) throw new ForbiddenError(permission);
}
