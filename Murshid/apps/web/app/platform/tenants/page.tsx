import { platformListTenants } from "@murshid/core/platform";
import { Badge, PageHeader, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { BreakGlassForm } from "@/components/admin/break-glass-form";
import { currentSession } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("platform"))("title") };
}

export default async function PlatformTenantsPage() {
  const session = (await currentSession())!;
  const t = await getTranslations("platform");
  const format = await getFormatter();
  const text = await textPicker();
  const tenants = await platformListTenants(session.userId);
  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <Table>
        <THead>
          <TR>
            <TH>{t("name")}</TH>
            <TH>{t("slug")}</TH>
            <TH>{t("members")}</TH>
            <TH>{t("created")}</TH>
            <TH>{t("breakGlass")}</TH>
          </TR>
        </THead>
        <TBody>
          {tenants.map((tenant) => (
            <TR key={tenant.id} className="align-top">
              <TD className="font-medium">
                {text(tenant.name)}
                {tenant.status !== "active" ? (
                  <Badge variant="warning" className="ms-2">
                    {tenant.status}
                  </Badge>
                ) : null}
              </TD>
              <TD>
                <code className="text-xs" dir="ltr">
                  {tenant.slug}
                </code>
              </TD>
              <TD className="tabular-nums">{format.number(tenant.memberCount)}</TD>
              <TD className="whitespace-nowrap">
                {format.dateTime(tenant.createdAt, { dateStyle: "medium" })}
              </TD>
              <TD>
                <BreakGlassForm tenantId={tenant.id} tenantName={text(tenant.name)} />
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </>
  );
}
