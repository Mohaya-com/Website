"use client";
import { Alert, Badge, Button, buttonVariants, cn, FieldHint, Label, Select } from "@murshid/ui";
import { CircleCheck, FileUp, LoaderCircle, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useId, useRef, useState, useTransition } from "react";
import { classifyAction, uploadDocumentAction } from "@/app/(app)/setup/actions";

export interface BulkControl {
  id: string;
  label: string;
  /** The domain it belongs to, for the option groups. */
  group: string;
  /** The document types it asks for, with QuPetra's general guidance on each (not official text). */
  types: Array<{ key: string; label: string; tip: string | null }>;
}

type RowStatus = "reading" | "ready" | "saving" | "saved" | "error";

interface Row {
  key: string;
  file: File;
  status: RowStatus;
  controlId: string;
  documentType: string;
  confidence: "high" | "medium" | "low" | null;
  reason: { ar: string; en: string } | null;
  source: "model" | "rules" | null;
  error: string | null;
}

const ACCEPT = ".pdf,.docx,.xlsx,.pptx,.csv,.txt,.md,.html,.json,.xml,.log,.png,.jpg,.jpeg";

function size(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Step 3, «All at once»: the admin picks many files; each is read on the server and gets a
 * suggested control and document type, which the admin confirms or corrects before saving.
 * Files are sent one at a time (each action carries one file, under the 20 MB limit).
 */
export function BulkUpload({ controls }: { controls: BulkControl[] }) {
  const t = useTranslations("setup.documents");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>([]);
  const [saving, startSaving] = useTransition();
  const [, startReading] = useTransition();
  const idPrefix = useId();
  const counter = useRef(0);

  const groups = [...new Set(controls.map((c) => c.group))];
  const controlOf = (id: string) => controls.find((c) => c.id === id);
  const update = (key: string, patch: Partial<Row>) => setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const savable = rows.filter((r) => r.status === "ready" && r.controlId && r.documentType);

  const addFiles = (files: FileList) => {
    const added: Row[] = [...files].map((file) => ({
      // Element ids come from this key, so it holds no file name.
      key: `${idPrefix}f${(counter.current += 1)}`,
      file,
      status: "reading",
      controlId: "",
      documentType: "",
      confidence: null,
      reason: null,
      source: null,
      error: null,
    }));
    setRows((prev) => [...prev, ...added]);
    startReading(async () => {
      for (const row of added) {
        const form = new FormData();
        form.set("file", row.file);
        const r = await classifyAction(form);
        if (!r.ok) {
          update(row.key, { status: "error", error: r.message || tc("error") });
          continue;
        }
        update(row.key, {
          status: "ready",
          controlId: r.data.controlId ?? "",
          documentType: r.data.documentType ?? "",
          confidence: r.data.confidence,
          reason: r.data.reason,
          source: r.data.source,
        });
      }
    });
  };

  const saveAll = () =>
    startSaving(async () => {
      for (const row of savable) {
        update(row.key, { status: "saving", error: null });
        const form = new FormData();
        form.set("file", row.file);
        form.set("controlId", row.controlId);
        form.set("documentType", row.documentType);
        const r = await uploadDocumentAction(form);
        update(row.key, r.ok ? { status: "saved" } : { status: "ready", error: r.message || tc("error") });
      }
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-start gap-3 rounded-card border-2 border-dashed border-border bg-surface p-6">
        <p className="text-sm">{t("bulkHint")}</p>
        <label className={cn(buttonVariants(), "relative cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring")}>
          <FileUp className="size-4" aria-hidden />
          {t("chooseFiles")}
          <input
            type="file"
            multiple
            accept={ACCEPT}
            className="sr-only"
            onChange={(e) => {
              if (e.target.files?.length) addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
        <p className="text-xs text-muted-foreground">{t("accepted")}</p>
      </div>

      {rows.length ? (
        <ul aria-label={t("fileList")} className="flex flex-col divide-y divide-border rounded-card border border-border bg-surface shadow-card">
          {rows.map((row) => {
            const control = controlOf(row.controlId);
            const locked = row.status === "saving" || row.status === "saved";
            return (
              <li key={row.key} className="grid gap-3 p-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1.3fr)_minmax(0,1fr)_auto] lg:items-end">
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="truncate text-sm font-medium" dir="auto">
                    {row.file.name}
                  </span>
                  <span className="text-xs text-muted-foreground">{size(row.file.size)}</span>
                  {row.status === "reading" ? (
                    <span className="flex items-center gap-1 text-xs text-muted-foreground">
                      <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
                      {t("reading")}
                    </span>
                  ) : null}
                  {row.confidence ? (
                    <span className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={row.confidence === "high" ? "success" : row.confidence === "medium" ? "accent" : "muted"}>
                        {t(`confidence.${row.confidence}`)}
                      </Badge>
                      <span className="text-xs text-muted-foreground">{row.source === "model" ? t("byModel") : t("byRules")}</span>
                    </span>
                  ) : null}
                  {row.reason ? (
                    <span className="text-xs text-muted-foreground" dir="auto">
                      {locale === "ar" ? row.reason.ar : row.reason.en}
                    </span>
                  ) : null}
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`ctl-${row.key}`}>{t("control")}</Label>
                  <Select
                    id={`ctl-${row.key}`}
                    value={row.controlId}
                    disabled={locked || row.status === "reading"}
                    onChange={(e) => {
                      const next = controlOf(e.target.value);
                      update(row.key, {
                        controlId: e.target.value,
                        documentType: next?.types.some((x) => x.key === row.documentType) ? row.documentType : "",
                      });
                    }}
                  >
                    <option value="">{t("choose")}</option>
                    {groups.map((g) => (
                      <optgroup key={g} label={g}>
                        {controls
                          .filter((c) => c.group === g)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label}
                            </option>
                          ))}
                      </optgroup>
                    ))}
                  </Select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`type-${row.key}`}>{t("type")}</Label>
                  <Select
                    id={`type-${row.key}`}
                    value={row.documentType}
                    disabled={locked || !control}
                    onChange={(e) => update(row.key, { documentType: e.target.value })}
                  >
                    <option value="">{t("choose")}</option>
                    {(control?.types ?? []).map((x) => (
                      <option key={x.key} value={x.key}>
                        {x.label}
                      </option>
                    ))}
                  </Select>
                  {control?.types.find((x) => x.key === row.documentType)?.tip ? (
                    <FieldHint>{control.types.find((x) => x.key === row.documentType)!.tip}</FieldHint>
                  ) : null}
                </div>
                <div className="flex items-center gap-2 lg:justify-end">
                  {row.status === "saved" ? (
                    <span className="flex items-center gap-1 text-sm text-success">
                      <CircleCheck className="size-4" aria-hidden />
                      {t("saved")}
                    </span>
                  ) : row.status === "saving" ? (
                    <LoaderCircle className="size-4 animate-spin" aria-label={t("uploading")} />
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setRows((prev) => prev.filter((r) => r.key !== row.key))}
                    >
                      <X className="size-4" aria-hidden />
                      <span className="sr-only">{t("removeFile", { file: row.file.name })}</span>
                    </Button>
                  )}
                </div>
                {row.error ? (
                  <Alert tone="error" className="lg:col-span-4">
                    {row.error}
                  </Alert>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {rows.length ? (
        <div>
          <Button type="button" onClick={saveAll} disabled={saving || savable.length === 0}>
            {saving ? t("uploading") : t("saveAll", { count: savable.length })}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
