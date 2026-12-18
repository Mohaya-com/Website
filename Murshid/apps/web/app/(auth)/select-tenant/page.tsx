import { listUserTenants } from "@murshid/core";
import { pickText, isLocale } from "@murshid/shared";
import { Alert, Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@murshid/ui";
import { Building2 } from "lucide-react";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { switchTenantAction } from "@/app/actions";
import { currentSession } from "@/lib/context";

export default async function SelectTenantPage({
  searchParams,
}: {
  searchParams: Promise<{ invalid?: string }>;
}) {
  const session = await currentSession();
  if (!session) redirect("/sign-in");
  const t = await getTranslations("auth");
  const locale = await getLocale();
  const tenants = await listUserTenants(session.userId);
  const { invalid } = await searchParams;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">{t("selectTenantTitle")}</CardTitle>
        <CardDescription>{t("selectTenantSubtitle")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {invalid ? <Alert tone="warning">{t("invalidTenant")}</Alert> : null}
        {tenants.length === 0 ? <Alert>{t("noTenants")}</Alert> : null}
        {tenants.map((tenant) => (
          <form key={tenant.tenantId} action={switchTenantAction}>
            <input type="hidden" name="tenantId" value={tenant.tenantId} />
            <button
              type="submit"
              className="flex w-full items-center gap-3 rounded-md border border-border bg-surface px-4 py-3 text-start hover:border-teal-600 hover:bg-teal-50"
            >
              <Building2 aria-hidden className="size-5 text-navy-700" />
              <span className="flex-1 font-medium">
                {pickText(tenant.name, isLocale(locale) ? locale : "ar")}
              </span>
              {tenant.isDemo ? <Badge variant="warning">{t("demo")}</Badge> : null}
              {tenant.isExternal ? <Badge variant="muted">{t("external")}</Badge> : null}
            </button>
          </form>
        ))}
      </CardContent>
    </Card>
  );
}
