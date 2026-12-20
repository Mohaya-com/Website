import { auditEntityLabel, recordHistory } from "@murshid/core/audit";
import { EmptyState, PageHeader } from "@murshid/ui";
import { ScrollText } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AuditTable } from "@/components/admin/audit-table";
import { BackLink, qs } from "@/components/itsm/parts";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("admin.audit"))("recordTitle") };
}

/** A record's full history in the audit log, oldest first. */
export default async function AuditRecordPage({ searchParams }: { searchParams: Promise<{ type?: string; id?: string }> }) {
  const { ctx } = await requirePage("audit:read", { tenantWide: true });
  const sp = await searchParams;
  if (!sp.type || !sp.id || !/^[a-z_]{1,64}$/.test(sp.type) || sp.id.length > 100) notFound();
  const t = await getTranslations("admin.audit");
  const text = await textPicker();
  const entries = await recordHistory(ctx, sp.type, sp.id);
  const label = auditEntityLabel(sp.type);
  return (
    <>
      <BackLink href={`/admin/audit${qs({ type: sp.type, id: sp.id })}`} label={t("title")} />
      <PageHeader
        title={t("recordTitle")}
        description={
          <>
            {label ? text(label) : sp.type} · <bdi dir="ltr">{sp.id}</bdi> · {t("recordCount", { count: entries.length })}
          </>
        }
      />
      {entries.length === 0 ? <EmptyState icon={<ScrollText />} title={t("empty")} /> : <AuditTable entries={entries} label={t("recordTitle")} showRecord={false} />}
    </>
  );
}
