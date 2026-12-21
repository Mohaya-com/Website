import { listFrameworks, type FrameworkSummary } from "@murshid/core/frameworks";
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  PageHeader,
} from "@murshid/ui";
import { BookOpen } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("frameworks"))("title") };
}

export default async function FrameworksPage() {
  const { ctx } = await requirePage("framework:read");
  const t = await getTranslations("frameworks");
  const tc = await getTranslations("common");
  const format = await getFormatter();
  const text = await textPicker();
  const frameworks = await listFrameworks(ctx);
  const loaded = frameworks.filter((f) => !f.isStub);
  const stubs = frameworks.filter((f) => f.isStub);

  const card = (f: FrameworkSummary) => (
    <li key={f.id}>
      <Link
        href={`/frameworks/${f.id}`}
        className="block h-full rounded-lg focus-visible:outline-2 focus-visible:outline-ring"
      >
        <Card className="h-full transition-colors hover:border-gold-800">
          <CardHeader>
            <div className="flex flex-wrap items-center gap-2">
              <code className="text-xs text-muted-foreground">{f.code}</code>
              <Badge variant="outline">
                {t("version")} <span className="ltr">{f.version}</span>
              </Badge>
              <Badge variant={f.scope === "global" ? "muted" : "accent"}>
                {f.scope === "global" ? tc("global") : tc("tenantOwned")}
              </Badge>
              {f.isStub ? <Badge variant="warning">{t("stub")}</Badge> : null}
            </div>
            <CardTitle className="text-lg">{text(f.name)}</CardTitle>
            <CardDescription>{text(f.issuer)}</CardDescription>
          </CardHeader>
          {f.isStub ? null : (
            <CardContent className="flex flex-wrap gap-4 text-sm">
              <span>
                {t("domains")}: <strong className="tabular-nums">{format.number(f.domainCount)}</strong>
              </span>
              <span>
                {t("controls")}: <strong className="tabular-nums">{format.number(f.controlCount)}</strong>
              </span>
              {f.pendingTitles > 0 ? (
                <Badge variant="warning">{t("pendingCount", { count: f.pendingTitles })}</Badge>
              ) : null}
            </CardContent>
          )}
        </Card>
      </Link>
    </li>
  );

  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      {frameworks.length === 0 ? <EmptyState icon={<BookOpen />} title={t("empty")} /> : null}
      <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{loaded.map(card)}</ul>
      {stubs.length > 0 ? (
        <section className="mt-10">
          <h2 className="mb-3 text-sm font-semibold text-muted-foreground">{t("stubsTitle")}</h2>
          <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{stubs.map(card)}</ul>
        </section>
      ) : null}
    </>
  );
}
