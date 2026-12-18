import { listRoles } from "@murshid/core/identity";
import { Badge, PageHeader, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("admin.roles"))("title") };
}

export default async function RolesPage() {
  const { ctx } = await requirePage("user:read");
  const t = await getTranslations("admin.roles");
  const format = await getFormatter();
  const text = await textPicker();
  const roles = await listRoles(ctx);
  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <Table>
        <THead>
          <TR>
            <TH>{t("name")}</TH>
            <TH>{t("permissions")}</TH>
            <TH>{t("assignments")}</TH>
          </TR>
        </THead>
        <TBody>
          {roles.map((r) => (
            <TR key={r.id}>
              <TD>
                <div className="flex flex-col gap-1">
                  <span className="flex flex-wrap items-center gap-2 font-medium">
                    {text(r.name)}
                    {r.isSystem ? <Badge variant="muted">{t("system")}</Badge> : null}
                    {r.privileged ? <Badge variant="warning">{t("privileged")}</Badge> : null}
                  </span>
                  <code className="text-xs text-muted-foreground">{r.key}</code>
                  {r.description ? (
                    <span className="text-xs text-muted-foreground">{text(r.description)}</span>
                  ) : null}
                </div>
              </TD>
              <TD>
                <details>
                  <summary className="cursor-pointer text-sm">
                    {t("showPermissions")} ({format.number(r.permissions.length)})
                  </summary>
                  <ul className="mt-2 flex max-w-xl flex-wrap gap-1" dir="ltr">
                    {r.permissions.map((p) => (
                      <li key={p}>
                        <code className="rounded-sm bg-muted px-1.5 py-0.5 text-xs">{p}</code>
                      </li>
                    ))}
                  </ul>
                </details>
              </TD>
              <TD className="tabular-nums">{format.number(r.assignmentCount)}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </>
  );
}
