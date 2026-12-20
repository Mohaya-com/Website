import { approvalHistory, approvalInbox, type ApprovalRequestView } from "@murshid/core/approvals";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, PageHeader, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import { Stamp } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { DecisionForm } from "@/components/approvals/decision-form";
import { ApprovalSteps } from "@/components/approvals/steps";
import { APPROVAL_STATUS_VARIANT } from "@/components/roadmaps/labels";
import { pageContext } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("approvals"))("title") };
}

function subjectHref(r: ApprovalRequestView): string {
  switch (r.subjectType) {
    case "roadmap":
      return `/roadmaps/${r.subjectId}`;
    case "service_request":
      return `/itsm/requests/${r.subjectId}`;
    case "document":
      return `/studio/documents/${r.subjectId}`;
    case "inspection":
      return `/inspections/${r.subjectId}`;
    case "regulatory_update":
      return `/regulatory/${r.subjectId}`;
    default:
      return "#";
  }
}

export default async function ApprovalsPage() {
  const { ctx } = await pageContext();
  const t = await getTranslations("approvals");
  const format = await getFormatter();
  const text = await textPicker();
  const [inbox, history] = await Promise.all([approvalInbox(ctx), approvalHistory(ctx)]);
  const date = (d: Date) => format.dateTime(d, { dateStyle: "medium" });

  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <section aria-labelledby="inbox" className="mb-8 flex flex-col gap-4">
        <h2 id="inbox" className="text-lg font-semibold text-navy-900">
          {t("inbox", { count: inbox.length })}
        </h2>
        {inbox.length === 0 ? <EmptyState icon={<Stamp />} title={t("empty")} /> : null}
        {inbox.map((r) => (
          <Card key={r.id} aria-labelledby={`request-${r.id}`}>
            <CardHeader>
              <CardTitle id={`request-${r.id}`}>
                <Link href={subjectHref(r)} className="text-accent hover:underline">
                  {text(r.title)}
                </Link>
              </CardTitle>
              <CardDescription>
                {t(`subject.${r.subjectType}`)} · {t("requestedBy", { name: r.requestedByName, date: date(r.createdAt) })}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <ApprovalSteps request={r} />
              <DecisionForm requestId={r.id} subjectType={r.subjectType} repeatApprover={r.repeatApprover} />
            </CardContent>
          </Card>
        ))}
      </section>
      <section aria-labelledby="history" className="flex flex-col gap-3">
        <h2 id="history" className="text-lg font-semibold text-navy-900">
          {t("history")}
        </h2>
        {history.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noHistory")}</p>
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>{t("request")}</TH>
                <TH>{t("type")}</TH>
                <TH>{t("status")}</TH>
                <TH>{t("requested")}</TH>
                <TH>{t("decided")}</TH>
              </tr>
            </THead>
            <TBody>
              {history.map((r) => (
                <TR key={r.id}>
                  <TD>
                    <Link href={subjectHref(r)} className="text-accent hover:underline">
                      {text(r.title)}
                    </Link>
                  </TD>
                  <TD>{t(`subject.${r.subjectType}`)}</TD>
                  <TD>
                    <Badge variant={APPROVAL_STATUS_VARIANT[r.status]}>{t(`statusName.${r.status}`)}</Badge>
                  </TD>
                  <TD>{date(r.createdAt)}</TD>
                  <TD>{r.decidedAt ? date(r.decidedAt) : "—"}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </section>
    </>
  );
}
