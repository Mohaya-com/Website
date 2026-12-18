"use client";
import type { ImportResult, PackIssue } from "@murshid/core/frameworks";
import { Alert, Badge, Button, Input, Label } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { importPackAction } from "@/app/(app)/admin/actions";

const MAX_BYTES = 5 * 1024 * 1024;

export function PackUpload() {
  const t = useTranslations("admin.frameworks");
  const tc = useTranslations("common");
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<{ message: string; issues?: PackIssue[] } | null>(null);
  const [pending, start] = useTransition();

  const run = (dryRun: boolean) =>
    start(async () => {
      if (!file) return;
      setError(null);
      setResult(null);
      if (file.size > MAX_BYTES) {
        setError({ message: "File is larger than 5 MB" });
        return;
      }
      const r = await importPackAction({ text: await file.text(), fileName: file.name, dryRun });
      if (r.ok) {
        setResult(r.data);
        router.refresh();
      } else setError({ message: r.message, issues: r.issues });
    });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="pack">{t("file")}</Label>
        <Input
          id="pack"
          type="file"
          accept=".yaml,.yml,.json,application/json,application/yaml"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setResult(null);
            setError(null);
          }}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={!file || pending} onClick={() => run(true)}>
          {t("dryRun")}
        </Button>
        <Button
          disabled={!file || pending || !result?.dryRun || result.mode === "unchanged"}
          onClick={() => run(false)}
        >
          {t("import")}
        </Button>
      </div>
      {error ? (
        <Alert tone="error">
          <p className="font-medium">{error.issues?.length ? t("invalid") : error.message}</p>
          {error.issues?.length ? (
            <ul className="mt-2 list-disc ps-5 text-sm" dir="ltr">
              {error.issues.slice(0, 50).map((i, n) => (
                <li key={n}>
                  {i.line ? `${i.line}:${i.column ?? 1} ` : ""}
                  <code>{i.path || "(root)"}</code> {i.message}
                </li>
              ))}
            </ul>
          ) : null}
        </Alert>
      ) : null}
      {result ? (
        <section aria-live="polite" className="rounded-md border border-border p-4">
          <h3 className="mb-2 flex flex-wrap items-center gap-2 font-semibold">
            {t("result")}: <Badge>{t(`mode.${result.mode}`)}</Badge>
            {result.dryRun ? <Badge variant="muted">{t("dryRunBadge")}</Badge> : null}
            <code className="text-xs text-muted-foreground" dir="ltr">
              {result.code} {result.baseVersion ? `${result.baseVersion} → ` : ""}
              {result.version}
            </code>
          </h3>
          <div className="grid gap-4 md:grid-cols-3">
            {(["added", "changed", "removed"] as const).map((k) => (
              <div key={k}>
                <h4 className="text-sm font-medium">
                  {t(k)} ({result.diff[k].length})
                </h4>
                <ul className="mt-1 max-h-48 overflow-auto text-xs" dir="ltr">
                  {result.diff[k].slice(0, 200).map((d) => (
                    <li key={`${d.kind}:${d.key}`}>
                      <span className="text-muted-foreground">{d.kind}</span> <code>{d.key}</code>
                      {d.fields?.length ? (
                        <span className="text-muted-foreground"> ({d.fields.join(", ")})</span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          {result.pendingMappings.length ? (
            <p className="mt-3 text-xs text-muted-foreground" dir="ltr">
              {t("pendingMappings")}: {result.pendingMappings.join(", ")}
            </p>
          ) : null}
        </section>
      ) : null}
      <span className="sr-only">{pending ? tc("loading") : ""}</span>
    </div>
  );
}
