import { Badge } from "@murshid/ui";
import { BookCheck, Lightbulb } from "lucide-react";
import { useTranslations } from "next-intl";

/** ARCHITECTURE §10: every AI answer says whether it rests on the knowledge base. */
export function GroundingBadge({ grounding }: { grounding: "knowledge_base" | "general" | "none" | null }) {
  const t = useTranslations("ai");
  if (grounding === "knowledge_base")
    return (
      <Badge variant="success">
        <BookCheck aria-hidden className="size-3" />
        {t("groundedKb")}
      </Badge>
    );
  return (
    <Badge variant="warning">
      <Lightbulb aria-hidden className="size-3" />
      {t("groundedGeneral")}
    </Badge>
  );
}
