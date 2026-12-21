import { hasPermission } from "@murshid/core";
import { auditEntityLabel, auditFilterOptions, listAuditEntries, verifyAuditChain } from "@murshid/core/audit";
import { Alert, Button, EmptyState, Input, Label, PageHeader, Select } from "@murshid/ui";
import { ScrollText } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { AuditTable } from "@/components/admin/audit-table";
import { qs, Section } from "@/components/itsm/parts";
import { ExportLinks } from "@/components/reports/export-links";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";
import { fullAuditCheckAction } from "../actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("admin.audit"))("title") };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

type Params = { action?: string; type?: string; id?: string; actor?: string; from?: string; to?: string; before?: string };

export default async function AuditPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { ctx } = await requirePage("audit:read", { tenantWide: true });
  const sp = await searchParams;
  const t = await getTranslations("admin.audit");
  const tc = await getTranslations("common");
  const text = await textPicker();
  const format = await getFormatter();
  const before = sp.before && /^\d+$/.test(sp.before) ? sp.before : undefined;
  const filter = {
    action: sp.action?.trim() || undefined,
    type: sp.type || undefined,
    id: sp.id?.trim() || undefined,
    actor: sp.actor || undefined,
    from: sp.from && DAY.test(sp.from) ? sp.from : undefined,
    to: sp.to && DAY.test(sp.to) ? sp.to : undefined,
  };
  const [{ entries, nextBefore }, chain, options] = await Promise.all([
    listAuditEntries(ctx, {
      before,
      action: filter.action,
      entityType: filter.type,
      entityId: filter.id,
      actorId: filter.actor,
      from: filter.from,
      to: filter.to,
      limit: 50,
    }),
    verifyAuditChain(ctx),
    auditFilterOptions(ctx),
  ]);
  const filtered = Object.values(filter).some(Boolean);

  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <Alert tone={chain.firstBrokenId ? "error" : "success"} className="mb-4" role="status">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="min-w-0">
            {chain.firstBrokenId
              ? t("chainBroken", { id: chain.firstBrokenId })
              : chain.fullCheckAt
                ? t("chainOkSince", {
                    count: chain.checked,
                    at: format.dateTime(chain.fullCheckAt, { dateStyle: "medium", timeStyle: "short", timeZone: ctx.settings.timeZone }),
                    recent: chain.recentChecked,
                  })
                : t("chainOk", { count: chain.checked })}
          </span>
          <form action={fullAuditCheckAction} className="shrink-0">
            <Button type="submit" variant="outline" size="sm">
              {t("fullCheck")}
            </Button>
          </form>
        </div>
      </Alert>
      <form className="mb-4 grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-4" role="search" aria-label={t("filters")}>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="actor">{t("filterActor")}</Label>
          <Select id="actor" name="actor" defaultValue={filter.actor ?? ""}>
            <option value="">{tc("all")}</option>
            {options.actors.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="type">{t("filterEntity")}</Label>
          <Select id="type" name="type" defaultValue={filter.type ?? ""}>
            <option value="">{tc("all")}</option>
            {options.entityTypes.map((e) => {
              const label = auditEntityLabel(e);
              return (
                <option key={e} value={e}>
                  {label ? `${text(label)} (${e})` : e}
                </option>
              );
            })}
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="action">{t("filterAction")}</Label>
          <Input id="action" name="action" defaultValue={filter.action} placeholder="auth." dir="ltr" />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="id">{t("filterId")}</Label>
          <Input id="id" name="id" defaultValue={filter.id} dir="ltr" />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="from">{t("filterFrom")}</Label>
          <Input id="from" name="from" type="date" defaultValue={filter.from} dir="ltr" />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="to">{t("filterTo")}</Label>
          <Input id="to" name="to" type="date" defaultValue={filter.to} dir="ltr" />
        </div>
        <div className="flex gap-2">
          <Button type="submit" variant="outline">
            {tc("apply")}
          </Button>
          {filtered ? (
            <Link href="/admin/audit" className="inline-flex items-center px-2 text-sm text-accent hover:underline">
              {t("clear")}
            </Link>
          ) : null}
        </div>
      </form>
      {hasPermission(ctx, "audit:export") ? (
        <Section title={t("export")} className="mb-4">
          <p className="mb-2 text-xs text-muted-foreground">{t("exportBody")}</p>
          <ExportLinks label={filtered ? t("exportFiltered") : t("exportAll")} base={`/api/v1/audit/export${qs(filter)}`} pdf={false} formats={["csv", "xlsx"]} />
        </Section>
      ) : null}
      {entries.length === 0 ? <EmptyState icon={<ScrollText />} title={t("empty")} /> : <AuditTable entries={entries} label={t("title")} />}
      <nav className="mt-4 flex gap-4 text-sm" aria-label={t("pages")}>
        {before ? (
          <Link className="underline" href={`/admin/audit${qs(filter)}`}>
            {t("newest")}
          </Link>
        ) : null}
        {nextBefore ? (
          <Link className="underline" href={`/admin/audit${qs({ ...filter, before: nextBefore })}`}>
            {t("older")}
          </Link>
        ) : null}
      </nav>
    </>
  );
}
