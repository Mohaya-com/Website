import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@murshid/ui";
import { ScrollText, ShieldCheck, UserRound } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { DashboardModel } from "./model";

/** Roles, security and the audit trail: the same three cards close both looks. */
export async function AccountCards({ m }: { m: DashboardModel }) {
  const t = await getTranslations("dashboard");
  const tr = await getTranslations("admin.users");
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <UserRound aria-hidden className="size-4 text-gold-800" />
            {t("yourRoles")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-wrap gap-2">
            {m.roles.map((role) => (
              <li key={role.key}>
                <Badge variant={role.scoped ? "accent" : "default"} className="whitespace-normal text-start">
                  {role.label}
                </Badge>
              </li>
            ))}
            {m.roles.length === 0 ? <li className="text-sm text-muted-foreground">{tr("roles")}: —</li> : null}
          </ul>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck aria-hidden className="size-4 text-gold-800" />
            {t("security")}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <div className="flex items-center justify-between gap-2">
            <span>{m.mfa ? t("mfaOn") : t("mfaOff")}</span>
            {m.mfa ? (
              <Badge variant="success">✓</Badge>
            ) : (
              <Button asChild size="sm" variant="outline">
                <Link href="/mfa/setup">{t("setUpMfa")}</Link>
              </Button>
            )}
          </div>
          <div className="flex items-center justify-between gap-2 text-muted-foreground">
            <span>{t("lastSignIn")}</span>
            <span>{m.sessionStarted}</span>
          </div>
        </CardContent>
      </Card>
      {m.canAudit ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ScrollText aria-hidden className="size-4 text-gold-800" />
              {t("auditCard")}
            </CardTitle>
            <CardDescription>{t("auditBody")}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild variant="outline">
              <Link href="/admin/audit">{t("openAudit")}</Link>
            </Button>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

/** A progress ring (0–1), drawn left to right whatever the text direction. */
export function Ring({
  value,
  size = 148,
  stroke = 12,
  color,
  track,
  label,
  labelClassName,
}: {
  value: number | null;
  size?: number;
  stroke?: number;
  color: string;
  track: string;
  label: string;
  labelClassName?: string;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const share = Math.max(0, Math.min(1, value ?? 0));
  return (
    <svg aria-hidden width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ direction: "ltr" }}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={color}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={`${(c * share).toFixed(1)} ${c.toFixed(1)}`}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" className={labelClassName}>
        {label}
      </text>
    </svg>
  );
}
