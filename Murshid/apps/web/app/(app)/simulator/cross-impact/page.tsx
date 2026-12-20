import { crossImpact } from "@murshid/core/simulation";
import { Badge, EmptyState, PageHeader, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import { Network } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { BackLink, Section } from "@/components/itsm/parts";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("crossImpact"))("title") };
}

/** PLAN 5.7: tasks that serve more than one framework through control mappings. */
export default async function CrossImpactPage() {
  const { ctx } = await requirePage("report:read", { tenantWide: true });
  const t = await getTranslations("crossImpact");
  const format = await getFormatter();
  const text = await textPicker();
  const data = await crossImpact(ctx);
  const day = (iso: string | null) => (iso ? format.dateTime(new Date(`${iso}T12:00:00Z`), { dateStyle: "medium", timeZone: "UTC" }) : "—");

  return (
    <>
      <BackLink href="/simulator" label={t("back")} />
      <PageHeader title={t("title")} description={t("subtitle")} />
      <Section title={t("frameworks")} className="mb-6">
        <ul className="flex flex-wrap gap-2">
          {data.frameworks.map((f) => (
            <li key={f.code}>
              <Badge variant={f.isStub ? "muted" : "default"}>
                <bdi>{f.code}</bdi> · {text(f.name)}
                {f.isStub ? ` · ${t("stub")}` : ""}
              </Badge>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm text-muted-foreground">{t("mappings", { count: data.mappings })}</p>
        {data.matrix.length ? (
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {data.matrix.map((m) => (
              <li key={`${m.from}-${m.to}`}>
                <bdi dir="ltr">
                  {m.from} → {m.to}
                </bdi>
                : {format.number(m.count)}
              </li>
            ))}
          </ul>
        ) : null}
      </Section>
      {data.tasks.length === 0 ? (
        <EmptyState icon={<Network />} title={t("empty")} description={t("emptyHint")} />
      ) : (
        <Table scrollLabel={t("title")}>
          <THead>
            <tr>
              <TH>{t("task")}</TH>
              <TH>{t("control")}</TH>
              <TH>{t("serves")}</TH>
              <TH>{t("due")}</TH>
            </tr>
          </THead>
          <TBody>
            {data.tasks.map((row) => (
              <TR key={row.id}>
                <TD>
                  <Link href={`/tasks/${row.id}`} className="text-accent hover:underline">
                    <bdi className="font-mono text-xs">{row.ref}</bdi> <span>{text(row.title)}</span>
                  </Link>
                </TD>
                <TD>
                  <bdi className="font-mono text-xs">
                    {row.frameworkCode}:{row.controlCode}
                  </bdi>
                </TD>
                <TD>
                  <div className="flex flex-wrap gap-1">
                    {row.frameworks.map((f) => (
                      <Badge key={f} variant="accent">
                        <bdi>{f}</bdi>
                      </Badge>
                    ))}
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground" dir="ltr">
                    {row.refs.map((r) => `${r.ref} (${r.relation})`).join(", ")}
                  </div>
                </TD>
                <TD className="whitespace-nowrap">{day(row.dueDate)}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </>
  );
}
