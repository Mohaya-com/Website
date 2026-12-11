import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle, Bell, BellOff, BellRing, CalendarClock, CheckCheck, CheckCircle2, ClipboardCheck, DoorOpen, Package,
  QrCode, UserCheck, Wrench, XCircle, type LucideIcon,
} from "lucide-react";
import { AppShell } from "@/layouts/app-shell";
import { Button } from "@/components/ui/button";
import { QueryState } from "@/components/query-state";
import { useAsync } from "@/hooks/use-async";
import { useLanguage } from "@/hooks/use-language";
import { formatDateTime, formatTime } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import type { LoginRole } from "@/features/auth/schemas";
import { fetchNotifications, markRead, type AppNotification, type NotificationEvent } from "@/features/notifications/api";
import { useNotifications } from "@/features/notifications/provider";
import { disablePush, enablePush, pushState, type PushState } from "@/features/notifications/push";

const ICON: Record<NotificationEvent, LucideIcon> = {
  delivery_entered: Package, delivery_received: CheckCircle2, delivery_rejected: XCircle, delivery_exited: DoorOpen,
  invitation_created: QrCode, invitation_approval_requested: BellRing, visitor_arrived: UserCheck, visitor_exited: DoorOpen,
  visit_overdue: AlertTriangle,
  maintenance_created: Wrench, maintenance_accepted: Wrench, maintenance_scheduled: CalendarClock, maintenance_completed: CheckCircle2,
  maintenance_updated: Wrench,
  registration_submitted: ClipboardCheck, registration_approved: CheckCircle2, registration_rejected: XCircle,
};
const URGENT = new Set<NotificationEvent>(["visit_overdue", "delivery_rejected", "invitation_approval_requested"]);

export function useNotificationText() {
  const { t } = useTranslation();
  return (n: Pick<AppNotification, "event" | "params">) => {
    const p: Record<string, string | number | null> = { villa: "", name: "", reference: "", ...n.params };
    // Keep Latin references (MR-2026-00041) and villa numbers in one left-to-right run inside Arabic text.
    for (const k of ["reference", "villa"]) if (p[k]) p[k] = `\u2066${String(p[k]).replace(/-/g, "\u2011")}\u2069`;
    return { title: t(`notifications.events.${n.event}.title`), body: t(`notifications.events.${n.event}.body`, p) };
  };
}

export function PushCard() {
  const { t } = useTranslation();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => { pushState().then(setState).catch(() => setState("unsupported")); }, []);
  if (!state) return null;

  async function toggle(on: boolean) {
    setBusy(true);
    setError(false);
    try { setState(on ? await enablePush() : await disablePush()); } catch { setError(true); } finally { setBusy(false); }
  }

  const info: Partial<Record<PushState, string>> = {
    denied: t("notifications.push.denied"), unsupported: t("notifications.push.unsupported"),
    "needs-install": t("notifications.push.needsInstall"), unconfigured: t("notifications.push.unconfigured"),
  };
  const on = state === "subscribed";
  return (
    <section aria-labelledby="push-h" className={cn("flex flex-wrap items-center gap-3 rounded-lg border p-4", on ? "border-line bg-ivory" : "border-[#cfe3da] bg-sage/60")}>
      <span className="grid size-11 shrink-0 place-items-center rounded-md bg-ivory text-primary">
        {state === "denied" || state === "unsupported" ? <BellOff aria-hidden="true" className="size-5" /> : <Bell aria-hidden="true" className="size-5" />}
      </span>
      <div className="min-w-0 flex-1 basis-56">
        <h2 id="push-h" className="font-extrabold">{t("notifications.push.title")}</h2>
        <p className="text-sm text-muted">{on ? t("notifications.push.on") : info[state] ?? t("notifications.push.offBody")}</p>
        {error ? <p role="alert" className="text-sm font-bold text-error">{t("notifications.push.failed")}</p> : null}
      </div>
      {state === "default" ? <Button loading={busy} onClick={() => toggle(true)} className="w-full sm:w-auto">{t("notifications.push.enable")}</Button> : null}
      {on ? <Button variant="quiet" loading={busy} onClick={() => toggle(false)} className="w-full sm:w-auto">{t("notifications.push.disable")}</Button> : null}
    </section>
  );
}

function Item({ n, onOpen }: { n: AppNotification; onOpen: (n: AppNotification) => void }) {
  const { lang } = useLanguage();
  const { t } = useTranslation();
  const text = useNotificationText()(n);
  const Icon = ICON[n.event] ?? Bell;
  const today = new Date(n.created_at).toDateString() === new Date().toDateString();
  return (
    <li>
      <button type="button" onClick={() => onOpen(n)}
        className={cn("flex w-full items-start gap-3 border-b border-line p-4 text-start last:border-0 hover:bg-mist/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus",
          !n.read_at && "bg-[#f3f8f5]")}>
        <span className={cn("grid size-10 shrink-0 place-items-center rounded-md", URGENT.has(n.event) ? "bg-warning-soft text-warning" : "bg-sage text-primary")}>
          <Icon aria-hidden="true" className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-start gap-2">
            <strong className={cn("flex-1", n.read_at && "font-bold")}>{text.title}</strong>
            <span className="num shrink-0 text-xs text-muted">{today ? formatTime(n.created_at, lang) : formatDateTime(n.created_at, lang)}</span>
          </span>
          <span className="mt-0.5 block text-sm leading-relaxed text-ink/80">{text.body}</span>
        </span>
        {!n.read_at ? <span className="mt-2 size-2.5 shrink-0 rounded-full bg-secondary" role="img" aria-label={t("notifications.unreadLabel")} /> : null}
      </button>
    </li>
  );
}

export default function NotificationsPage({ role }: { role: LoginRole }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { version, refresh, unread } = useNotifications();
  const q = useAsync(() => fetchNotifications(), [version]);
  const [older, setOlder] = useState<AppNotification[]>([]);
  const [more, setMore] = useState(true);
  const items = [...(q.data?.items ?? []), ...older];
  const startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0);
  const today = items.filter((n) => new Date(n.created_at) >= startOfToday);
  const earlier = items.filter((n) => new Date(n.created_at) < startOfToday);

  async function open(n: AppNotification) {
    if (!n.read_at) { await markRead([n.id]).catch(() => {}); refresh(); }
    if (n.link) navigate(n.link); else void q.reload();
  }
  async function markAll() { await markRead().catch(() => {}); refresh(); void q.reload(); setOlder((o) => o.map((n) => ({ ...n, read_at: n.read_at ?? new Date().toISOString() }))); }
  async function loadMore() {
    const last = items[items.length - 1];
    if (!last) return;
    const page = await fetchNotifications(last.created_at);
    setOlder((o) => [...o, ...page.items]);
    if (page.items.length < 30) setMore(false);
  }

  return (
    <AppShell role={role} title={t("notifications.title")}>
      <div className="mx-auto grid w-full max-w-[760px] grid-cols-1 gap-4">
        <PushCard />
        <div className="flex items-center justify-end">
          <Button variant="quiet" size="sm" onClick={markAll} disabled={unread === 0 && !items.some((n) => !n.read_at)}><CheckCheck aria-hidden="true" />{t("notifications.markAll")}</Button>
        </div>
        <QueryState loading={q.loading && !q.data} error={q.error} onRetry={q.reload}>
          {items.length === 0 ? <p className="rounded-lg border border-line bg-ivory p-6 text-center text-muted">{t("notifications.empty")}</p> : null}
          {[[t("notifications.today"), today], [t("notifications.earlier"), earlier]].map(([label, list]) =>
            (list as AppNotification[]).length ? (
              <section key={label as string} aria-label={label as string} className="overflow-hidden rounded-lg border border-line bg-ivory">
                <h2 className="border-b border-line px-4 py-2.5 text-sm font-bold text-muted">{label as string}</h2>
                <ul>{(list as AppNotification[]).map((n) => <Item key={n.id} n={n} onOpen={open} />)}</ul>
              </section>
            ) : null)}
          {items.length >= 30 && more ? <Button variant="secondary" onClick={loadMore} className="justify-self-center">{t("notifications.loadMore")}</Button> : null}
        </QueryState>
      </div>
    </AppShell>
  );
}
