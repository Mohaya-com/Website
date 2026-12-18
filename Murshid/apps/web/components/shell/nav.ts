import type { Permission } from "@murshid/shared";

export interface NavItem {
  href: string;
  labelKey: string;
  icon:
    | "dashboard"
    | "frameworks"
    | "assessments"
    | "tasks"
    | "itsm"
    | "reports"
    | "users"
    | "groups"
    | "roles"
    | "sso"
    | "packs"
    | "audit"
    | "tenants";
  permission?: Permission;
  /** Later phase: shown disabled. */
  soon?: boolean;
}

export const MAIN_NAV: NavItem[] = [
  { href: "/dashboard", labelKey: "dashboard", icon: "dashboard" },
  { href: "/frameworks", labelKey: "frameworks", icon: "frameworks", permission: "framework:read" },
  { href: "/assessments", labelKey: "assessments", icon: "assessments", soon: true },
  { href: "/tasks", labelKey: "tasks", icon: "tasks", soon: true },
  { href: "/itsm", labelKey: "itsm", icon: "itsm", soon: true },
  { href: "/reports", labelKey: "reports", icon: "reports", soon: true },
];

export const ADMIN_NAV: NavItem[] = [
  { href: "/admin/users", labelKey: "users", icon: "users", permission: "user:read" },
  { href: "/admin/groups", labelKey: "groups", icon: "groups", permission: "user:read" },
  { href: "/admin/roles", labelKey: "roles", icon: "roles", permission: "user:read" },
  { href: "/admin/sso", labelKey: "sso", icon: "sso", permission: "sso:manage" },
  { href: "/admin/frameworks", labelKey: "frameworkPacks", icon: "packs", permission: "framework:import" },
  { href: "/admin/audit", labelKey: "audit", icon: "audit", permission: "audit:read" },
];
