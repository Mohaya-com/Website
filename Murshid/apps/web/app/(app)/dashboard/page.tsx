import { hasPermission } from "@murshid/core";
import { listFrameworks } from "@murshid/core/frameworks";
import { scopeLabels } from "@murshid/core/identity";
import { pickText, SYSTEM_ROLES } from "@murshid/shared";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  PageHeader,
  Stat,
} from "@murshid/ui";
import { BookOpen, ScrollText, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { pageContext } from "@/lib/context";
import { currentLocale } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("dashboard"))("title") };
}

export default async function DashboardPage() {
  const { ctx, session } = await pageContext();
  const t = await getTranslations("dashboard");
  const tr = await getTranslations("admin.users");
  const format = await getFormatter();
  const locale = await currentLocale();
  const frameworks = hasPermission(ctx, "framework:read") ? await listFrameworks(ctx) : [];
  const loaded = frameworks.filter((f) => !f.isStub);
  const controls = loaded.reduce((n, f) => n + f.controlCount, 0);
  const pending = loaded.reduce((n, f) => n + f.pendingTitles, 0);
  const scopes = await scopeLabels(ctx, ctx.subject.assignments);

  return (
    <>
      <PageHeader title={t("welcome", { name: session.user.name })} description={t("subtitle")} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <BookOpen aria-hidden className="size-4 text-teal-700" />
              {t("frameworksCard")}
            </CardTitle>
            <CardDescription>{t("frameworksLoaded", { count: loaded.length })}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <Stat label={t("frameworksCard")} value={format.number(frameworks.length)} />
              <Stat label={t("controls")} value={format.number(controls)} />
              <Stat label={t("pendingTitles")} value={format.number(pending)} />
            </div>
            {hasPermission(ctx, "framework:read") ? (
              <div>
                <Button asChild variant="accent">
                  <Link href="/frameworks">{t("browse")}</Link>
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t("yourRoles")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-wrap gap-2">
              {ctx.subject.assignments.map((a, i) => {
                const name =
                  a.roleKey in SYSTEM_ROLES
                    ? pickText(SYSTEM_ROLES[a.roleKey as keyof typeof SYSTEM_ROLES].name, locale)
                    : a.roleKey;
                return (
                  <li key={`${a.roleKey}-${i}`}>
                    <Badge variant={a.scopeType === "tenant" ? "default" : "accent"}>
                      {name}
                      {a.scopeType !== "tenant"
                        ? ` · ${t("scopedTo", { scope: a.scopeId && scopes[a.scopeId] ? pickText(scopes[a.scopeId], locale) : a.scopeType })}`
                        : ""}
                    </Badge>
                  </li>
                );
              })}
              {ctx.subject.assignments.length === 0 ? (
                <li className="text-sm text-muted-foreground">{tr("roles")}: —</li>
              ) : null}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck aria-hidden className="size-4 text-teal-700" />
              {t("security")}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span>{session.user.twoFactorEnabled ? t("mfaOn") : t("mfaOff")}</span>
              {session.user.twoFactorEnabled ? (
                <Badge variant="success">✓</Badge>
              ) : (
                <Button asChild size="sm" variant="outline">
                  <Link href="/mfa/setup">{t("setUpMfa")}</Link>
                </Button>
              )}
            </div>
            <div className="flex items-center justify-between gap-2 text-muted-foreground">
              <span>{t("lastSignIn")}</span>
              <span>{format.dateTime(session.createdAt, { dateStyle: "medium", timeStyle: "short" })}</span>
            </div>
          </CardContent>
        </Card>
        {hasPermission(ctx, "audit:read") ? (
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ScrollText aria-hidden className="size-4 text-teal-700" />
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
    </>
  );
}
