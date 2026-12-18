import { listGroups } from "@murshid/core/identity";
import { Badge, PageHeader, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("admin.groups"))("title") };
}

export default async function GroupsPage() {
  const { ctx } = await requirePage("user:read");
  const t = await getTranslations("admin.groups");
  const format = await getFormatter();
  const text = await textPicker();
  const groups = await listGroups(ctx);
  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <Table>
        <THead>
          <TR>
            <TH>{t("code")}</TH>
            <TH>{t("name")}</TH>
            <TH>{t("kind")}</TH>
            <TH>{t("members")}</TH>
            <TH>{t("leads")}</TH>
          </TR>
        </THead>
        <TBody>
          {groups.map((g) => (
            <TR key={g.id}>
              <TD>
                <code className="text-xs">{g.code}</code>
              </TD>
              <TD className="font-medium">{text(g.name)}</TD>
              <TD>
                <Badge variant="muted">{t(`kinds.${g.kind}`)}</Badge>
              </TD>
              <TD className="tabular-nums">{format.number(g.memberCount)}</TD>
              <TD>{g.leads.join("، ") || "—"}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </>
  );
}
