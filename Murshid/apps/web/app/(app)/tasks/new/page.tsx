import { taskFormOptions } from "@murshid/core/tasks";
import { canInSomeScope } from "@murshid/shared";
import { Card, CardContent, PageHeader } from "@murshid/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { NewTaskForm } from "@/components/tasks/new-task-form";
import { requirePage } from "@/lib/context";
import { currentLocale, textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("tasks"))("new.title") };
}

export default async function NewTaskPage() {
  const { ctx } = await requirePage("task:read");
  if (!canInSomeScope(ctx.subject, "task:create")) redirect("/forbidden");
  const t = await getTranslations("tasks");
  const text = await textPicker();
  const locale = await currentLocale();
  const options = await taskFormOptions(ctx);
  return (
    <>
      <nav aria-label={t("detail.back")} className="mb-2 text-sm">
        <Link href="/tasks" className="text-accent hover:underline">
          ← {t("detail.back")}
        </Link>
      </nav>
      <PageHeader title={t("new.title")} description={t("new.subtitle")} />
      <Card className="max-w-3xl">
        <CardContent className="pt-6">
          <NewTaskForm
            locale={locale}
            controls={options.controls.map((c) => ({ id: c.id, label: `${c.label} · ${text(c.title)}` }))}
            groups={options.groups.map((g) => ({ id: g.id, label: text(g.name) }))}
          />
        </CardContent>
      </Card>
    </>
  );
}
