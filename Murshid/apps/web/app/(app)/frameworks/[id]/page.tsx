import { NotFoundError } from "@murshid/core";
import { getFrameworkTree, type ControlNode, type FrameworkTree } from "@murshid/core/frameworks";
import { Badge, Card, CardContent, CardHeader, CardTitle, EmptyState, PageHeader } from "@murshid/ui";
import { ChevronDown } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { TextStatusBadge } from "@/components/text-status";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

async function load(id: string): Promise<FrameworkTree> {
  const { ctx } = await requirePage("framework:read");
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  try {
    return await getFrameworkTree(ctx, id);
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const tree = await load((await params).id);
  return { title: (await textPicker())(tree.framework.name) };
}

export default async function FrameworkPage({ params }: { params: Promise<{ id: string }> }) {
  const tree = await load((await params).id);
  const t = await getTranslations("frameworks");
  const tc = await getTranslations("common");
  const text = await textPicker();
  const f = tree.framework;
  const generic = tree.criteria.filter((c) => c.controlCode === null);
  const levelName = (level: number) => {
    const l = tree.levels.find((x) => x.level === level);
    return l ? text(l.name) : t("level", { level });
  };

  const titleOf = (title: unknown) => text(title) || tc("untitled");

  const controlItem = async (c: ControlNode) => {
    const specific = tree.criteria.filter((x) => x.controlCode === c.code);
    return (
      <li key={c.id} id={`control-${c.code}`} className="scroll-mt-20">
        <details className="group rounded-md border border-border bg-surface open:border-gold-600">
          <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
            <code className="min-w-14 text-sm font-semibold text-navy-900">{c.code}</code>
            <span className="flex-1 font-medium">{titleOf(c.title)}</span>
            <TextStatusBadge status={c.titleStatus} />
            <ChevronDown
              aria-hidden
              className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
            />
          </summary>
          <div className="flex flex-col gap-4 border-t border-border px-4 py-4 text-sm">
            {c.principle && text(c.principle) ? (
              <p>
                <strong>{t("principle")}: </strong>
                {text(c.principle)}
              </p>
            ) : null}
            {c.objective && text(c.objective) ? (
              <p>
                <strong>{t("objective")}: </strong>
                {text(c.objective)}
              </p>
            ) : null}
            <section>
              <h4 className="mb-2 font-semibold">{t("requirements")}</h4>
              {c.requirements.length === 0 ? (
                <p className="text-muted-foreground">{t("noRequirements")}</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {c.requirements.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-start gap-2">
                      <code className="text-xs text-muted-foreground">{r.code}</code>
                      <Badge variant="muted">{r.type}</Badge>
                      <span className="flex-1">{text(r.text)}</span>
                      <TextStatusBadge status={r.textStatus} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section>
              <h4 className="mb-2 font-semibold">{t("criteriaForControl")}</h4>
              <ul className="flex flex-col gap-2">
                {[...generic, ...specific].map((cr) => (
                  <li key={cr.code} className="flex flex-wrap items-start gap-2">
                    <Badge variant="accent">{levelName(cr.level)}</Badge>
                    <span className="flex-1">{text(cr.text)}</span>
                    <TextStatusBadge status={cr.textStatus} />
                  </li>
                ))}
              </ul>
            </section>
            {c.mappings.length > 0 ? (
              <section>
                <h4 className="mb-2 font-semibold">{t("mappings")}</h4>
                <ul className="flex flex-wrap gap-2">
                  {c.mappings.map((m) => (
                    <li key={m.toRef}>
                      <Badge variant={m.resolved ? "outline" : "warning"}>
                        <code>{m.toRef}</code> · {m.relation}
                        {m.resolved ? "" : ` · ${t("pendingMapping")}`}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {c.children.length > 0 ? (
              <ul className="flex flex-col gap-2">{await Promise.all(c.children.map(controlItem))}</ul>
            ) : null}
          </div>
        </details>
      </li>
    );
  };

  return (
    <>
      <PageHeader
        title={text(f.name)}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span>{text(f.issuer)}</span>
            <code className="text-xs">{f.code}</code>
            <Badge variant="outline">
              {t("version")} <span className="ltr">{f.version}</span>
            </Badge>
            {f.isStub ? <Badge variant="warning">{t("stub")}</Badge> : null}
          </span>
        }
      />
      {f.sourceNote ? (
        <p className="mb-6 max-w-3xl rounded-md bg-muted px-4 py-3 text-sm text-muted-foreground">
          <strong>{t("sourceNote")}: </strong>
          <span lang="en" dir="ltr" className="inline-block">
            {f.sourceNote}
          </span>
        </p>
      ) : null}
      <div className="grid gap-6 xl:grid-cols-[1fr_20rem]">
        <div className="flex flex-col gap-6">
          {tree.domains.length === 0 ? <EmptyState title={t("stub")} /> : null}
          {await Promise.all(
            tree.domains.map(async (d) => (
              <section key={d.id} aria-labelledby={`domain-${d.code}`}>
                <h2
                  id={`domain-${d.code}`}
                  className="mb-3 flex flex-wrap items-center gap-3 text-lg font-semibold text-navy-900"
                >
                  <code>{d.code}</code>
                  <span>{titleOf(d.title)}</span>
                  <TextStatusBadge status={d.titleStatus} />
                </h2>
                <ul className="flex flex-col gap-2">{await Promise.all(d.controls.map(controlItem))}</ul>
              </section>
            )),
          )}
        </div>
        {tree.levels.length > 0 ? (
          <aside className="flex flex-col gap-4">
            <Card>
              <CardHeader>
                <CardTitle>{t("maturityModel")}</CardTitle>
              </CardHeader>
              <CardContent>
                <ol className="flex flex-col gap-1 text-sm">
                  {tree.levels.map((l) => (
                    <li key={l.level} className="flex items-center justify-between gap-2">
                      <span>{text(l.name)}</span>
                      <TextStatusBadge status={l.textStatus} />
                    </li>
                  ))}
                </ol>
              </CardContent>
            </Card>
            {generic.length > 0 ? (
              <Card>
                <CardHeader>
                  <CardTitle>{t("genericCriteria")}</CardTitle>
                </CardHeader>
                <CardContent>
                  <ul className="flex flex-col gap-3 text-sm">
                    {generic.map((c) => (
                      <li key={c.code} className="flex flex-col gap-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <Badge variant="accent">{levelName(c.level)}</Badge>
                          <TextStatusBadge status={c.textStatus} />
                        </span>
                        <span>{text(c.text)}</span>
                        {c.evidenceTypes.length > 0 ? (
                          <span className="text-xs text-muted-foreground">
                            {t("evidence")}: <span className="ltr">{c.evidenceTypes.join(", ")}</span>
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            ) : null}
          </aside>
        ) : null}
      </div>
    </>
  );
}
