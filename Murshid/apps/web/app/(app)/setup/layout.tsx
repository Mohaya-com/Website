import { setupState } from "@murshid/core/onboarding";
import { Alert, Button, PageHeader } from "@murshid/ui";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { SetupStepper } from "@/components/setup/stepper";
import { requirePage } from "@/lib/context";
import { setupLaterAction } from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("setup"))("title") };
}

/** The setup wizard (ADR 0031): six steps for a Tenant Admin, then the dashboard. */
export default async function SetupLayout({ children }: { children: ReactNode }) {
  const { ctx } = await requirePage("setup:run", { tenantWide: true });
  const t = await getTranslations("setup");
  const state = await setupState(ctx);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        className="mb-0"
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description")}
        actions={
          state.status === "completed" ? null : (
            <form action={setupLaterAction}>
              <Button type="submit" variant="ghost">
                {t("later")}
              </Button>
            </form>
          )
        }
      />
      {state.status === "completed" ? <Alert tone="info">{t("completedNote")}</Alert> : null}
      <SetupStepper reached={state.reached} />
      {children}
    </div>
  );
}
