"use client";
import { Alert, Button, FieldHint, Input, Label, Select, Textarea } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useState, useTransition } from "react";
import { uploadEvidenceAction } from "@/app/(app)/evidence/actions";

const ACCEPT = ".pdf,.docx,.xlsx,.pptx,.csv,.txt,.md,.html,.json,.xml,.log,.png,.jpg,.jpeg";

/**
 * Uploads evidence (a file, a link or a system reference) for a task's required item, or as a new
 * version of an existing record; the coach runs straight away and the user lands on the result.
 */
export function EvidenceUploadForm({
  taskId,
  requiredItems = [],
  defaultKey,
  previousId,
  defaultTitle,
}: {
  taskId?: string;
  requiredItems?: Array<{ key: string; title: string }>;
  defaultKey?: string;
  previousId?: string;
  defaultTitle?: string;
}) {
  const t = useTranslations("evidence.upload");
  const tk = useTranslations("evidence.kind");
  const tc = useTranslations("common");
  const router = useRouter();
  const id = useId();
  const [kind, setKind] = useState<"file" | "link" | "system_record">("file");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        start(async () => {
          setError(null);
          const result = await uploadEvidenceAction(form);
          if (!result.ok) setError(result.message || tc("error"));
          else router.push(`/evidence/${result.data}`);
        });
      }}
    >
      {taskId ? <input type="hidden" name="taskId" value={taskId} /> : null}
      {previousId ? <input type="hidden" name="previousId" value={previousId} /> : null}
      {!previousId && requiredItems.length ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-key`}>{t("requiredItem")}</Label>
          <Select id={`${id}-key`} name="requiredKey" defaultValue={defaultKey ?? requiredItems[0]?.key}>
            {requiredItems.map((item) => (
              <option key={item.key} value={item.key}>
                {item.title}
              </option>
            ))}
            <option value="">{t("supporting")}</option>
          </Select>
        </div>
      ) : null}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-title`}>{t("titleLabel")}</Label>
        <Input id={`${id}-title`} name="title" required maxLength={300} defaultValue={defaultTitle} dir="auto" />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-kind`}>{t("kind")}</Label>
        <Select id={`${id}-kind`} name="kind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
          {(["file", "link", "system_record"] as const).map((k) => (
            <option key={k} value={k}>
              {tk(k)}
            </option>
          ))}
        </Select>
      </div>
      {kind === "file" ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-file`}>{t("file")}</Label>
          <Input id={`${id}-file`} name="file" type="file" accept={ACCEPT} required aria-describedby={`${id}-file-hint`} />
          <FieldHint id={`${id}-file-hint`}>{t("fileHint")}</FieldHint>
        </div>
      ) : kind === "link" ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-url`}>{t("url")}</Label>
          <Input id={`${id}-url`} name="url" type="url" required dir="ltr" placeholder="https://" />
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-ref`}>{t("reference")}</Label>
          <Input id={`${id}-ref`} name="reference" required maxLength={200} dir="auto" />
        </div>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-from`}>{t("periodStart")}</Label>
          <Input id={`${id}-from`} name="periodStart" type="date" />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-to`}>{t("periodEnd")}</Label>
          <Input id={`${id}-to`} name="periodEnd" type="date" />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-valid`}>{t("validUntil")}</Label>
          <Input id={`${id}-valid`} name="validUntil" type="date" aria-describedby={`${id}-valid-hint`} />
          <FieldHint id={`${id}-valid-hint`}>{t("validUntilHint")}</FieldHint>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-desc`}>{t("description")}</Label>
        <Textarea id={`${id}-desc`} name="description" rows={2} maxLength={4000} dir="auto" />
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div>
        <Button type="submit" variant="accent" disabled={pending} aria-busy={pending || undefined}>
          {pending ? t("uploading") : t("submit")}
        </Button>
      </div>
    </form>
  );
}
