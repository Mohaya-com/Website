import type { MapEdge, MapNode } from "@murshid/core/itsm";
import Link from "next/link";
import { getTranslations } from "next-intl/server";

const NODE_W = 160;
const NODE_H = 44;
const GAP_X = 24;
const GAP_Y = 56;

const FILL: Record<string, string> = { critical: "#fbe3dc", high: "#fbe9c4", medium: "#e4e9f3", low: "#fef5ee" };

function clip(name: string, max = 22): string {
  return name.length > max ? `${name.slice(0, max - 1)}…` : name;
}

/**
 * The CI's dependency map, drawn top to bottom so it reads the same in both directions:
 * what it depends on above, the CI in the middle, what depends on it below. The drawing is
 * decorative; the list under it carries the same links for keyboard and screen reader users.
 */
export async function DependencyMap({ centreId, nodes, edges }: { centreId: string; nodes: MapNode[]; edges: MapEdge[] }) {
  const t = await getTranslations("itsm.cmdb");
  if (nodes.length <= 1) return <p className="text-sm text-muted-foreground">{t("map.empty")}</p>;
  const levels = [...new Set(nodes.map((n) => n.level))].sort((a, b) => a - b);
  const rows = levels.map((level) => nodes.filter((n) => n.level === level).sort((a, b) => a.name.localeCompare(b.name)));
  const widest = Math.max(...rows.map((r) => r.length));
  const width = widest * NODE_W + (widest - 1) * GAP_X + 16;
  const height = rows.length * NODE_H + (rows.length - 1) * GAP_Y + 16;
  const pos = new Map<string, { x: number; y: number }>();
  rows.forEach((row, r) => {
    const rowWidth = row.length * NODE_W + (row.length - 1) * GAP_X;
    const start = (width - rowWidth) / 2;
    row.forEach((n, i) => pos.set(n.id, { x: start + i * (NODE_W + GAP_X), y: 8 + r * (NODE_H + GAP_Y) }));
  });
  return (
    <div className="flex flex-col gap-3">
      <div className="relative overflow-x-auto rounded-md border border-border bg-surface p-2" tabIndex={0} role="region" aria-label={t("map.scroll")}>
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={t("map.label", { count: nodes.length })} className="mx-auto block">
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#6d7ea3" />
            </marker>
          </defs>
          {edges.map((e, i) => {
            const a = pos.get(e.fromId);
            const b = pos.get(e.toId);
            if (!a || !b) return null;
            // An edge points from the dependant to what it depends on, so it runs upwards.
            const down = b.y > a.y;
            const x1 = a.x + NODE_W / 2;
            const y1 = down ? a.y + NODE_H : a.y;
            const x2 = b.x + NODE_W / 2;
            const y2 = down ? b.y : b.y + NODE_H;
            return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#6d7ea3" strokeWidth={1.5} markerEnd="url(#arrow)" />;
          })}
          {nodes.map((n) => {
            const p = pos.get(n.id)!;
            const centre = n.id === centreId;
            return (
              <g key={n.id}>
                <rect
                  x={p.x}
                  y={p.y}
                  width={NODE_W}
                  height={NODE_H}
                  rx={6}
                  fill={FILL[n.criticality] ?? "#fef5ee"}
                  stroke={centre ? "#b5761a" : n.status === "retired" ? "#becae0" : "#6d7ea3"}
                  strokeWidth={centre ? 3 : 1}
                  strokeDasharray={n.status === "retired" ? "4 3" : undefined}
                />
                <text x={p.x + NODE_W / 2} y={p.y + 18} textAnchor="middle" fontSize={12} fontWeight={600} fill="#00143c" style={{ unicodeBidi: "plaintext" }}>
                  {clip(n.name)}
                </text>
                <text x={p.x + NODE_W / 2} y={p.y + 34} textAnchor="middle" fontSize={10} fill="#3d4b6c">
                  {t(`class.${n.ciClass}`)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <p className="text-xs text-muted-foreground">{t("map.legend")}</p>
      <details className="text-sm">
        <summary className="cursor-pointer">{t("map.list")}</summary>
        <ol className="mt-2 flex flex-col gap-2">
          {rows.map((row, r) => (
            <li key={levels[r]}>
              <span className="text-xs text-muted-foreground">
                {levels[r]! < 0 ? t("map.upstream", { hops: -levels[r]! }) : levels[r]! > 0 ? t("map.downstream", { hops: levels[r]! }) : t("map.this")}
              </span>
              <ul className="flex flex-wrap gap-x-3">
                {row.map((n) => (
                  <li key={n.id}>
                    <Link href={`/itsm/cmdb/${n.id}`} className="text-accent hover:underline">
                      <bdi>{n.name}</bdi>
                    </Link>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </details>
    </div>
  );
}
