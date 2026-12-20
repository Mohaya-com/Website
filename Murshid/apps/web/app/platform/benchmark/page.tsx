import { platformBenchmark } from "@murshid/core/benchmarking";
import { Alert, Button, Label, PageHeader, Select, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { currentSession } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("platform.benchmark"))("title") };
}

const UUID = /^[0-9a-f-]{36}$/i;

/** The operator sees the same aggregates as a bank, over every participant, and no bank's level. */
export default async function PlatformBenchmarkPage({ searchParams }: { searchParams: Promise<{ framework?: string }> }) {
  const session = (await currentSession())!;
  const sp = await searchParams;
  const t = await getTranslations("platform.benchmark");
  const tb = await getTranslations("benchmark");
  const format = await getFormatter();
  const text = await textPicker();
  const view = await platformBenchmark(session.userId, sp.framework && UUID.test(sp.framework) ? sp.framework : undefined);
  const lvl = (n: number | undefined) => (n == null ? "—" : format.number(n, { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle", { min: view.minPeers })} />
      {view.framework ? (
        <form method="get" className="mb-4 flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="pb-framework">{tb("framework")}</Label>
            <Select id="pb-framework" name="framework" defaultValue={view.framework.id} className="min-w-56">
              {view.frameworks.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.code} · {text(f.name)}
                </option>
              ))}
            </Select>
          </div>
          <Button type="submit" variant="outline">
            {tb("show")}
          </Button>
        </form>
      ) : null}
      <Alert tone="info" className="mb-4">
        {t("participants", { count: view.participants })}
      </Alert>
      <Table scrollLabel={tb("comparison")}>
        <THead>
          <TR>
            <TH>{tb("domain")}</TH>
            <TH>{t("banks")}</TH>
            <TH>{tb("p25")}</TH>
            <TH>{tb("median")}</TH>
            <TH>{tb("p75")}</TH>
          </TR>
        </THead>
        <TBody>
          {view.rows.map((r) => (
            <TR key={`${r.scope}:${r.id}`}>
              <TD>{r.scope === "framework" ? tb("overall") : `${r.code} · ${text(r.title)}`}</TD>
              <TD className="tabular-nums">{r.cohort ? r.cohort.peers : tb("notEnough", { min: view.minPeers })}</TD>
              <TD className="tabular-nums">{lvl(r.cohort?.p25)}</TD>
              <TD className="tabular-nums">{lvl(r.cohort?.median)}</TD>
              <TD className="tabular-nums">{lvl(r.cohort?.p75)}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </>
  );
}
