import { aiStatus, aiUnavailableText } from "@murshid/core/ai";
import type { RequestContext } from "@murshid/core";
import { Alert, Badge } from "@murshid/ui";
import { getTranslations } from "next-intl/server";
import { textPicker } from "@/lib/i18n";

/** Says when AI is off, and labels the demo and external providers so users know what they get. */
export async function AiStatusNote({ ctx }: { ctx: RequestContext }) {
  const status = aiStatus(ctx);
  const t = await getTranslations("ai");
  const text = await textPicker();
  if (!status.available)
    return <Alert tone="warning">{status.reason ? text(aiUnavailableText(status.reason)) : t("off")}</Alert>;
  if (status.provider === "mock") return <Alert tone="info">{t("mockNotice")}</Alert>;
  if (status.external)
    return (
      <p className="text-xs text-muted-foreground">
        <Badge variant="outline">{t("externalProvider", { model: status.model ?? status.provider })}</Badge>
      </p>
    );
  return null;
}
