"use client";
import { Alert, Button, buttonVariants } from "@murshid/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { completeSetupAction } from "@/app/(app)/setup/actions";

/** Back to step 5, or finish the wizard and open the dashboard. */
export function FinishSetup() {
  const t = useTranslations("setup");
  const tc = useTranslations("common");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-3">
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/setup/manual" className={buttonVariants({ variant: "outline" })}>
          {t("back")}
        </Link>
        <Button
          type="button"
          variant="accent"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setError(null);
              const r = await completeSetupAction();
              if (!r.ok) {
                setError(r.message || tc("error"));
                return;
              }
              router.push("/dashboard");
            })
          }
        >
          {pending ? t("saving") : t("assign.finish")}
        </Button>
      </div>
    </div>
  );
}
