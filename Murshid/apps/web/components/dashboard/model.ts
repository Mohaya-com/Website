import type { NavItem } from "@/components/shell/nav";

/**
 * Everything the dashboard shows, gathered once by the page and drawn by either look
 * (classic.tsx, motion.tsx). Text is already picked for the locale; numbers are left for the
 * layouts to format.
 */
export interface DashboardModel {
  name: string;
  firstName: string;
  /** Morning before noon in Riyadh, evening after. */
  greeting: "morning" | "evening";
  /** Today, written out in full. */
  date: string;
  frameworks: { count: number; controls: number; pending: number; loaded: number; canBrowse: boolean };
  approvals: number;
  week: {
    overdue: number;
    dueSoon: number;
    toReview: number;
    items: Array<{ id: string; ref: string; title: string; dueDate: string | null; overdue: boolean }>;
  } | null;
  exec: {
    open: number;
    overdue: number;
    doneWeek: number;
    onTime: number | null;
    evidenceWaiting: number;
    escalations: number;
    overloaded: number;
    /** One line per framework: level against target, with this week's change. */
    frameworkLines: string[];
    canOpenTeam: boolean;
  } | null;
  maturity: {
    framework: string;
    level: number | null;
    target: number | null;
    atTarget: number | null;
    assessed: number;
    total: number;
    domains: Array<{ id: string; code: string; title: string; level: number | null; target: number | null }>;
  } | null;
  roles: Array<{ key: string; label: string; scoped: boolean }>;
  mfa: boolean;
  /** When this session started, formatted. */
  sessionStarted: string;
  canAudit: boolean;
  /** Main sections the member may open, for the shortcuts and the index. */
  shortcuts: Array<{ href: string; label: string; icon: NavItem["icon"] }>;
}

/** The maturity scale's top level. */
export const LEVEL_MAX = 5;
