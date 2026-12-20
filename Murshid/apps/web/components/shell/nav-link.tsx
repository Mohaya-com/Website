"use client";
import { cn } from "@murshid/ui";
import {
  BarChart3,
  BookOpen,
  Grid3x3,
  Library,
  MessageSquareText,
  Route,
  Sparkles,
  Stamp,
  Building2,
  ClipboardCheck,
  KeyRound,
  LayoutDashboard,
  ListTodo,
  Package,
  ScrollText,
  Server,
  ShieldCheck,
  Users,
  UsersRound,
  Inbox,
  FileCheck2,
  HeartPulse,
  FileText,
  SearchCheck,
  FlaskConical,
  Landmark,
  Plug,
  Scale,
  UserCog,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { NavItem } from "./nav";

const ICONS = {
  dashboard: LayoutDashboard,
  frameworks: BookOpen,
  assessments: ClipboardCheck,
  advisor: MessageSquareText,
  maturity: Grid3x3,
  roadmaps: Route,
  approvals: Stamp,
  ai: Sparkles,
  knowledge: Library,
  tasks: ListTodo,
  myWork: Inbox,
  evidence: FileCheck2,
  team: HeartPulse,
  itsm: Server,
  reports: BarChart3,
  studio: FileText,
  inspections: SearchCheck,
  simulator: FlaskConical,
  regulatory: Landmark,
  benchmark: Scale,
  integrations: Plug,
  scim: UserCog,
  users: Users,
  groups: UsersRound,
  roles: ShieldCheck,
  sso: KeyRound,
  packs: Package,
  audit: ScrollText,
  tenants: Building2,
} as const;

export function NavLink({ item, label, soonLabel }: { item: NavItem; label: string; soonLabel: string }) {
  const pathname = usePathname();
  const Icon = ICONS[item.icon];
  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
  if (item.soon) {
    return (
      <span
        aria-disabled
        className="flex items-center gap-3 rounded-md px-3 py-2 text-sm text-navy-300"
        title={soonLabel}
      >
        <Icon aria-hidden className="size-4" />
        <span className="flex-1">{label}</span>
        <span className="text-[10px] uppercase tracking-wide">{soonLabel}</span>
      </span>
    );
  }
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex items-center gap-3 rounded-md px-3 py-2 text-sm text-navy-100 hover:bg-navy-800 hover:text-white",
        active &&
          "bg-navy-800 font-medium text-white shadow-[inset_3px_0_0_var(--color-teal-500)] rtl:shadow-[inset_-3px_0_0_var(--color-teal-500)]",
      )}
    >
      <Icon aria-hidden className="size-4" />
      {label}
    </Link>
  );
}
