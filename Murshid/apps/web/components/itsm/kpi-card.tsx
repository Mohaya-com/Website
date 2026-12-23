import type { KpiView } from "@murshid/core/itsm";
import { Badge } from "@murshid/ui";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { textPicker } from "@/lib/i18n";
import { KPI_STATUS_VARIANT } from "./labels";

/** Formats a KPI value in its unit. */
export async function kpiFormatter() {
  const t = await getTranslations("itsm.kpi");
  const format = await getFormatter();
  return (value: number | null, unit: string) => {
    if (value === null) return "—";
    const n = format.number(value, { maximumFractionDigits: 1 });
    return unit === "percent" ? t("unit.percent", { value: n }) : unit === "count" ? n : t(`unit.${unit}`, { value: n });
  };
}

/** One KPI: the month's value against its target, and the last months as a small bar chart. */
export async function KpiCard({ kpi, children }: { kpi: KpiView; children?: ReactNode }) {
  const t = await getTranslations("itsm.kpi");
  const text = await textPicker();
  const fmt = await kpiFormatter();
  const values = kpi.series.map((p) => p.value);
  const max = Math.max(1, ...values.map((v) => v ?? 0), kpi.target ?? 0);
  const W = 120;
  const H = 32;
  const bar = W / Math.max(1, values.length);
  const summary = kpi.series.map((p) => `${p.month}: ${fmt(p.value, kpi.unit)}`).join("، ");
  const c = kpi.current;
  return (
    <article className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4" aria-labelledby={`kpi-${kpi.id}`}>
      <div className="flex items-start justify-between gap-2">
        <h3 id={`kpi-${kpi.id}`} className="text-sm font-medium">
          {text(kpi.name)}
        </h3>
        <Badge variant={KPI_STATUS_VARIANT[c.status]}>{t(`status.${c.status}`)}</Badge>
      </div>
      <div className="flex items-end justify-between gap-3">
        <p className="text-2xl font-semibold tabular-nums">{fmt(c.value, kpi.unit)}</p>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t("trend", { summary })}>
          {kpi.target !== null ? <line x1={0} x2={W} y1={H - (kpi.target / max) * H} y2={H - (kpi.target / max) * H} stroke="#b5761a" strokeDasharray="3 2" /> : null}
          {values.map((v, i) =>
            v === null ? null : (
              <rect
                key={i}
                x={i * bar + 2}
                width={bar - 4}
                y={H - Math.max(1, (v / max) * H)}
                height={Math.max(1, (v / max) * H)}
                rx={1}
                fill={i === values.length - 1 ? "#0b2457" : "#7d8bab"}
              />
            ),
          )}
        </svg>
      </div>
      <p className="text-xs text-muted-foreground">
        {kpi.target !== null ? t(kpi.direction === "higher" ? "targetAtLeast" : "targetAtMost", { target: fmt(kpi.target, kpi.unit) }) : t("noTarget")}
        {c.numerator !== null && c.denominator !== null ? ` · ${t("ratio", { numerator: c.numerator, denominator: c.denominator })}` : null}
        {" · "}
        {c.source === "manual" ? t("manual") : kpi.automatic ? t("automatic") : t("manualOnly")}
      </p>
      {kpi.controls.length ? (
        <p className="text-xs text-muted-foreground">
          {t("controls")}{" "}
          {kpi.controls.map((x, i) => (
            <span key={x.id}>
              {i ? "، " : ""}
              <Link href={`/maturity/controls/${x.id}`} className="text-accent hover:underline">
                <bdi>{x.code}</bdi>
              </Link>
            </span>
          ))}
        </p>
      ) : null}
      {children}
    </article>
  );
}
