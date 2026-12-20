import { config } from "@murshid/core";
import { listScimTokens } from "@murshid/core/scim";
import { Badge, Card, CardContent, CardHeader, CardTitle, EmptyState, PageHeader, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import { UserCog } from "lucide-react";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { RevokeScimToken, ScimTokenForm } from "@/components/admin/scim-tokens";
import { requirePage } from "@/lib/context";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("admin.scim"))("title") };
}

export default async function ScimPage() {
  const { ctx } = await requirePage("user:manage", { tenantWide: true });
  const t = await getTranslations("admin.scim");
  const format = await getFormatter();
  const tokens = await listScimTokens(ctx);
  const when = (d: Date) => format.dateTime(d, { dateStyle: "medium", timeStyle: "short" });
  const base = `${config().APP_URL.replace(/\/$/, "")}/api/scim/v2`;

  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <Card className="mb-6">
        <CardHeader>
          <CardTitle>{t("endpoint")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm">
          <span className="block break-all font-mono text-xs">
            <bdi>{base}</bdi>
          </span>
          <p className="text-muted-foreground">{t("endpointHint")}</p>
          <ul className="list-disc ps-5 text-muted-foreground">
            <li>{t("ruleDeactivate")}</li>
            <li>{t("ruleRoles")}</li>
            <li>{t("ruleEmail")}</li>
          </ul>
        </CardContent>
      </Card>
      <Card className="mb-6">
        <CardHeader>
          <CardTitle>{t("newToken")}</CardTitle>
        </CardHeader>
        <CardContent>
          <ScimTokenForm />
        </CardContent>
      </Card>
      {tokens.length === 0 ? (
        <EmptyState icon={<UserCog />} title={t("empty")} />
      ) : (
        <Table scrollLabel={t("tokens")}>
          <THead>
            <TR>
              <TH>{t("tokenName")}</TH>
              <TH>{t("prefix")}</TH>
              <TH>{t("created")}</TH>
              <TH>{t("lastUsed")}</TH>
              <TH>{t("status")}</TH>
              <TH>
                <span className="sr-only">{t("actions")}</span>
              </TH>
            </TR>
          </THead>
          <TBody>
            {tokens.map((k) => (
              <TR key={k.id}>
                <TD>
                  <bdi>{k.name}</bdi>
                </TD>
                <TD>
                  <code className="text-xs">
                    <bdi>{k.prefix}…</bdi>
                  </code>
                </TD>
                <TD>{when(k.createdAt)}</TD>
                <TD>{k.lastUsedAt ? when(k.lastUsedAt) : t("never")}</TD>
                <TD>{k.revokedAt ? <Badge variant="muted">{t("revoked")}</Badge> : <Badge variant="success">{t("active")}</Badge>}</TD>
                <TD>{k.revokedAt ? null : <RevokeScimToken id={k.id} label={k.name} />}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </>
  );
}
