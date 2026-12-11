import { useLocation } from "react-router";
import { useTranslation } from "react-i18next";
import { Hourglass } from "lucide-react";
import { AppShell, useNavItems } from "@/layouts/app-shell";
import type { LoginRole } from "@/features/auth/schemas";

/** Shown for modules scheduled for a later phase (see docs/PROGRESS.md). Removed as each phase lands. */
export default function LaterPage({ role }: { role: LoginRole }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const items = useNavItems(role);
  const title = items.find((i) => !i.end && pathname.startsWith(i.to))?.label ?? "";
  return (
    <AppShell role={role} title={title}>
      <div className="mx-auto grid max-w-md justify-items-center gap-3 py-16 text-center">
        <Hourglass aria-hidden="true" className="size-10 text-gold" strokeWidth={1.5} />
        <p className="text-muted">{t("app.later")}</p>
      </div>
    </AppShell>
  );
}
