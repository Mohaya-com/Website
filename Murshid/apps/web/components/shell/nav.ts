import { ITSM_PERMISSIONS, type Permission } from "@murshid/shared";

export interface NavItem {
  href: string;
  labelKey: string;
  icon:
    | "dashboard"
    | "frameworks"
    | "assessments"
    | "advisor"
    | "maturity"
    | "roadmaps"
    | "approvals"
    | "ai"
    | "knowledge"
    | "tasks"
    | "myWork"
    | "evidence"
    | "team"
    | "itsm"
    | "reports"
    | "studio"
    | "inspections"
    | "simulator"
    | "regulatory"
    | "benchmark"
    | "integrations"
    | "scim"
    | "users"
    | "groups"
    | "roles"
    | "sso"
    | "packs"
    | "audit"
    | "setup"
    | "tenants";
  permission?: Permission;
  /** Shown with any one of these permissions. */
  anyOf?: readonly Permission[];
  /** Later phase: shown disabled. */
  soon?: boolean;
}

export const MAIN_NAV: NavItem[] = [
  { href: "/dashboard", labelKey: "dashboard", icon: "dashboard" },
  { href: "/my-work", labelKey: "myWork", icon: "myWork", permission: "task:read" },
  { href: "/frameworks", labelKey: "frameworks", icon: "frameworks", permission: "framework:read" },
  { href: "/advisor", labelKey: "advisor", icon: "advisor", permission: "advisor:use" },
  { href: "/assessments", labelKey: "assessments", icon: "assessments", permission: "assessment:read" },
  { href: "/maturity", labelKey: "maturity", icon: "maturity", permission: "assessment:read" },
  { href: "/roadmaps", labelKey: "roadmaps", icon: "roadmaps", permission: "roadmap:read" },
  { href: "/approvals", labelKey: "approvals", icon: "approvals" },
  { href: "/tasks", labelKey: "tasks", icon: "tasks", permission: "task:read" },
  { href: "/evidence", labelKey: "evidence", icon: "evidence", permission: "evidence:read" },
  { href: "/team", labelKey: "team", icon: "team", permission: "task:assign" },
  { href: "/itsm", labelKey: "itsm", icon: "itsm", anyOf: ITSM_PERMISSIONS },
  { href: "/reports", labelKey: "reports", icon: "reports", permission: "report:read" },
  { href: "/studio", labelKey: "studio", icon: "studio", permission: "template:read" },
  { href: "/inspections", labelKey: "inspections", icon: "inspections", anyOf: ["report:read", "inspection:run"] },
  { href: "/simulator", labelKey: "simulator", icon: "simulator", permission: "report:read" },
  { href: "/regulatory", labelKey: "regulatory", icon: "regulatory", anyOf: ["report:read", "regulatory:manage"] },
  { href: "/benchmark", labelKey: "benchmark", icon: "benchmark", permission: "benchmark:read" },
];

export const ADMIN_NAV: NavItem[] = [
  { href: "/setup", labelKey: "setup", icon: "setup", permission: "setup:run" },
  { href: "/admin/users", labelKey: "users", icon: "users", permission: "user:read" },
  { href: "/admin/groups", labelKey: "groups", icon: "groups", permission: "user:read" },
  { href: "/admin/roles", labelKey: "roles", icon: "roles", permission: "user:read" },
  { href: "/admin/sso", labelKey: "sso", icon: "sso", permission: "sso:manage" },
  { href: "/admin/frameworks", labelKey: "frameworkPacks", icon: "packs", permission: "framework:import" },
  { href: "/admin/knowledge", labelKey: "knowledge", icon: "knowledge", permission: "knowledge:manage" },
  { href: "/admin/ai", labelKey: "ai", icon: "ai", permission: "ai:configure" },
  { href: "/admin/integrations", labelKey: "integrations", icon: "integrations", permission: "integration:manage" },
  { href: "/admin/scim", labelKey: "scim", icon: "scim", permission: "user:manage" },
  { href: "/admin/audit", labelKey: "audit", icon: "audit", permission: "audit:read" },
];

/** The motion look's tab bar, in this order when visible; every other item goes under «More». */
export const MOTION_TABS = ["/dashboard", "/advisor", "/assessments", "/tasks", "/evidence", "/itsm", "/reports"];

/** The items a member may see: no permission needed, the permission, or any one of `anyOf`. */
export function visibleNav(items: NavItem[], perms: Set<string>): NavItem[] {
  return items.filter(
    (i) => (!i.permission || perms.has(i.permission)) && (!i.anyOf || i.anyOf.some((p) => perms.has(p))),
  );
}
