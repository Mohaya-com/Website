import type { ActivityView, ControlTagView, SlaClockView } from "@murshid/core/itsm";
import { Badge, cn } from "@murshid/ui";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { textPicker } from "@/lib/i18n";

/** A definition list of label/value pairs. */
export function Facts({ items, className }: { items: Array<[string, ReactNode]>; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2", className)}>
      {items.map(([label, value]) => (
        <div key={label} className="flex flex-col gap-0.5">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd>{value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A record's response and resolution clocks, with the time used against the target. */
export async function SlaClocks({ clocks }: { clocks: SlaClockView[] }) {
  const t = await getTranslations("itsm.sla");
  const format = await getFormatter();
  const text = await textPicker();
  if (!clocks.length) return <p className="text-sm text-muted-foreground">{t("none")}</p>;
  const duration = (minutes: number) => {
    const m = Math.abs(Math.round(minutes));
    const h = Math.floor(m / 60);
    return h ? t("hoursMinutes", { hours: h, minutes: m % 60 }) : t("minutes", { minutes: m });
  };
  return (
    <ul className="flex flex-col gap-4">
      {clocks.map((c) => {
        const state = c.breached ? "breached" : c.stopped ? "met" : c.paused ? "paused" : c.atRisk ? "atRisk" : "running";
        const variant = state === "breached" ? "destructive" : state === "met" ? "success" : state === "atRisk" ? "warning" : state === "paused" ? "outline" : "accent";
        const share = Math.min(100, Math.max(0, Math.round(c.share * 100)));
        return (
          <li key={c.kind} className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="font-medium">
                {t(`kind.${c.kind}`)} <span className="text-xs font-normal text-muted-foreground">({text(c.policyName)})</span>
              </span>
              <Badge variant={variant}>{t(`state.${state}`)}</Badge>
            </div>
            <div
              role="meter"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={share}
              aria-label={t("used", { kind: t(`kind.${c.kind}`) })}
              className="h-2 overflow-hidden rounded-full bg-muted"
            >
              <div
                className={cn("h-full rounded-full", c.breached ? "bg-destructive" : c.atRisk ? "bg-[#c26a1a]" : c.stopped ? "bg-success" : "bg-primary")}
                style={{ width: `${share}%` }}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              {t("usage", { used: duration(c.elapsedMinutes), target: duration(c.targetMinutes) })}
              {" · "}
              {c.businessHours ? t("businessHours") : t("roundTheClock")}
              {!c.stopped && c.breachAt && !c.paused ? (
                <>
                  {" · "}
                  {c.breached ? t("breachedAt") : t("dueAt")} {format.dateTime(new Date(c.breachAt), { dateStyle: "medium", timeStyle: "short" })}
                </>
              ) : null}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

/** The record's history: comments, work notes, status changes and system entries. */
export async function ActivityFeed({ items }: { items: ActivityView[] }) {
  const t = await getTranslations("itsm.activity");
  const format = await getFormatter();
  if (!items.length) return <p className="text-sm text-muted-foreground">{t("empty")}</p>;
  const known = ["comment", "work_note", "status", "assignment", "update", "sla", "system", "major", "approval", "cab", "exception_requested"];
  return (
    <ol className="flex flex-col gap-3">
      {[...items].reverse().map((a) => {
        const from = typeof a.data?.from === "string" ? a.data.from : null;
        const to = typeof a.data?.to === "string" ? a.data.to : null;
        return (
          <li key={a.id} className={cn("rounded-md border border-border p-3 text-sm", a.kind === "work_note" && "border-gold-600/50 bg-warning-bg/50")}>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <Badge variant={a.kind === "work_note" ? "warning" : "muted"}>{known.includes(a.kind) ? t(`kind.${a.kind}`) : a.kind}</Badge>
              {a.authorName ? <bdi>{a.authorName}</bdi> : <span>{t("system")}</span>}
              <time dateTime={a.at}>{format.dateTime(new Date(a.at), { dateStyle: "medium", timeStyle: "short" })}</time>
            </div>
            {to ? (
              <p className="mt-1 text-xs">
                {from ? (
                  <>
                    <bdi>{from}</bdi> ← <bdi>{to}</bdi>
                  </>
                ) : (
                  <bdi>{to}</bdi>
                )}
              </p>
            ) : null}
            {a.body ? (
              <p className="mt-1 whitespace-pre-line" dir="auto">
                {a.body}
              </p>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

/** Controls a record is evidence for, linking to each control's maturity page. */
export async function ControlTags({ tags }: { tags: ControlTagView[] }) {
  const t = await getTranslations("itsm.bridge");
  const text = await textPicker();
  if (!tags.length) return <p className="text-sm text-muted-foreground">{t("noTags")}</p>;
  return (
    <ul className="flex flex-col gap-2 text-sm">
      {tags.map((tag) => (
        <li key={tag.controlId} className="flex flex-wrap items-center gap-2">
          <Link href={`/maturity/controls/${tag.controlId}`} className="text-accent hover:underline">
            <bdi className="tabular-nums">
              {tag.frameworkCode} {tag.code}
            </bdi>
            {text(tag.title) ? <span className="ms-1">{text(tag.title)}</span> : null}
          </Link>
          <Badge variant={tag.origin === "rule" ? "muted" : "outline"}>{t(`origin.${tag.origin}`)}</Badge>
        </li>
      ))}
    </ul>
  );
}

/** A section box with a heading, for the detail pages. */
export function Section({ title, children, actions, className }: { title: string; children: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-lg border border-border bg-surface p-4 sm:p-5", className)} aria-label={title}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-navy-900">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

/** A collapsible form panel. */
export function Panel({ title, children, open }: { title: string; children: ReactNode; open?: boolean }) {
  return (
    <details className="rounded-md border border-border p-3" open={open}>
      <summary className="cursor-pointer text-sm font-medium">{title}</summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}

/** A back link above a detail page's header. */
export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <nav aria-label={label} className="mb-2 text-sm">
      <Link href={href} className="text-accent hover:underline">
        ← {label}
      </Link>
    </nav>
  );
}

/** Filter chips that link to the same page with a query parameter. */
export function FilterChips({ label, items }: { label: string; items: Array<{ href: string; label: string; current: boolean }> }) {
  return (
    <nav aria-label={label} className="mb-4 flex flex-wrap gap-1">
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={item.current ? "page" : undefined}
          className={cn(
            "rounded-full border px-3 py-1 text-sm",
            item.current ? "border-gold-800 bg-gold-50 text-gold-900" : "border-border text-muted-foreground hover:text-navy-900",
          )}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

/** Previous/next links for a paged list; `href(page)` builds each page's URL. */
export async function Pager({ page, pageSize, total, href }: { page: number; pageSize: number; total: number; href: (page: number) => string }) {
  const t = await getTranslations("itsm.pager");
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <nav aria-label={t("label")} className="mt-4 flex items-center justify-between gap-2 text-sm">
      {page > 1 ? (
        <Link href={href(page - 1)} className="text-accent hover:underline">
          {t("previous")}
        </Link>
      ) : (
        <span />
      )}
      <span className="text-muted-foreground">{t("page", { page, pages })}</span>
      {page < pages ? (
        <Link href={href(page + 1)} className="text-accent hover:underline">
          {t("next")}
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}

/** A query string from the non-empty values. */
export function qs(params: Record<string, string | number | undefined | null>): string {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "");
  return entries.length ? `?${new URLSearchParams(entries.map(([k, v]) => [k, String(v)])).toString()}` : "";
}
