import { listTenantSso } from "@murshid/core/auth";
import { listRoles } from "@murshid/core/identity";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  PageHeader,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@murshid/ui";
import { KeyRound } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SsoRegisterForm } from "@/components/admin/sso-register-form";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";
import { toggleSsoAction } from "../actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("admin.sso"))("title") };
}

export default async function SsoPage() {
  const { ctx } = await requirePage("sso:manage");
  const t = await getTranslations("admin.sso");
  const text = await textPicker();
  const [providers, roles] = await Promise.all([listTenantSso(ctx), listRoles(ctx)]);
  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      {providers.length === 0 ? (
        <EmptyState icon={<KeyRound />} title={t("empty")} className="mb-6" />
      ) : (
        <Table className="mb-6">
          <THead>
            <TR>
              <TH>{t("provider")}</TH>
              <TH>{t("protocol")}</TH>
              <TH>{t("domains")}</TH>
              <TH>{t("groupMap")}</TH>
              <TH>{t("enabled")}</TH>
            </TR>
          </THead>
          <TBody>
            {providers.map((p) => (
              <TR key={p.id}>
                <TD>
                  <div className="flex flex-col">
                    <span className="font-medium">{text(p.displayName)}</span>
                    <code className="text-xs text-muted-foreground" dir="ltr">
                      {p.providerId}
                    </code>
                  </div>
                </TD>
                <TD className="uppercase">{p.protocol}</TD>
                <TD dir="ltr" className="text-start">
                  {p.emailDomains.join(", ")}
                </TD>
                <TD>
                  <ul className="flex flex-col gap-0.5 text-xs" dir="ltr">
                    {Object.entries(p.groupRoleMap).map(([g, r]) => (
                      <li key={g}>
                        <code>{g}</code> → <code>{r}</code>
                      </li>
                    ))}
                    {p.jitDefaultRoleKey ? (
                      <li className="text-muted-foreground">
                        * → <code>{p.jitDefaultRoleKey}</code>
                      </li>
                    ) : null}
                  </ul>
                </TD>
                <TD>
                  <form action={toggleSsoAction} className="flex items-center gap-2">
                    <input type="hidden" name="id" value={p.id} />
                    <input type="hidden" name="enabled" value={p.enabled ? "false" : "true"} />
                    <Badge variant={p.enabled ? "success" : "muted"}>
                      {p.enabled ? t("enabled") : t("disabled")}
                    </Badge>
                    <Button size="sm" variant="outline" type="submit">
                      {p.enabled ? t("disable") : t("enable")}
                    </Button>
                  </form>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      <Card>
        <CardHeader>
          <CardTitle>{t("register")}</CardTitle>
        </CardHeader>
        <CardContent>
          <SsoRegisterForm roles={roles.map((r) => ({ key: r.key, name: text(r.name) }))} />
          <p className="mt-4 text-xs text-muted-foreground">{t("samlNote")}</p>
        </CardContent>
      </Card>
    </>
  );
}
