import type { PackageView } from "@murshid/core/itsm";
import { Badge, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { PACKAGE_STATUS_VARIANT } from "./labels";

/** Evidence packages with their files; every download is checked against its recorded hash. */
export async function PackagesTable({ packages, showControl = true }: { packages: PackageView[]; showControl?: boolean }) {
  const t = await getTranslations("itsm.package");
  const format = await getFormatter();
  if (!packages.length) return <p className="text-sm text-muted-foreground">{t("none")}</p>;
  const kinds = (p: PackageView) => [
    ...(p.files.some((f) => f.name.endsWith(".xlsx")) ? (["xlsx"] as const) : []),
    ...(p.files.some((f) => f.name.endsWith(".pdf")) ? (["pdf"] as const) : []),
    "manifest" as const,
  ];
  return (
    <Table scrollLabel={t("title")}>
      <THead>
        <tr>
          {showControl ? <TH>{t("control")}</TH> : null}
          <TH>{t("month")}</TH>
          <TH>{t("version")}</TH>
          <TH>{t("status.label")}</TH>
          <TH>{t("records")}</TH>
          <TH>{t("files")}</TH>
          <TH>{t("generated")}</TH>
        </tr>
      </THead>
      <TBody>
        {packages.map((p) => (
          <TR key={p.id}>
            {showControl ? (
              <TD className="whitespace-nowrap">
                <Link href={`/maturity/controls/${p.controlId}`} className="text-accent hover:underline">
                  <bdi>{`${p.frameworkCode} ${p.controlCode}`}</bdi>
                </Link>
              </TD>
            ) : null}
            <TD className="whitespace-nowrap tabular-nums">
              <bdi>{p.month}</bdi>
            </TD>
            <TD className="tabular-nums">v{p.version}</TD>
            <TD>
              <span className="flex flex-wrap items-center gap-1">
                <Badge variant={PACKAGE_STATUS_VARIANT[p.status] ?? "muted"}>{t(`status.${p.status}`)}</Badge>
                {p.evidenceId ? (
                  <Link href={`/evidence/${p.evidenceId}`} className="text-xs text-accent hover:underline">
                    {t("evidence")}
                  </Link>
                ) : null}
              </span>
            </TD>
            <TD className="tabular-nums">{p.records}</TD>
            <TD>
              <span className="flex flex-wrap gap-x-3 text-sm">
                {kinds(p).map((k) => (
                  <a key={k} href={`/api/v1/itsm/packages/${p.id}/${k}`} className="text-accent hover:underline" download>
                    {t(`file.${k}`)}
                    <span className="sr-only">
                      {" "}
                      {t("fileOf", { control: `${p.frameworkCode} ${p.controlCode}`, month: p.month, version: p.version })}
                    </span>
                  </a>
                ))}
              </span>
            </TD>
            <TD className="whitespace-nowrap text-sm">{format.dateTime(new Date(p.generatedAt), { dateStyle: "medium", timeStyle: "short" })}</TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}
