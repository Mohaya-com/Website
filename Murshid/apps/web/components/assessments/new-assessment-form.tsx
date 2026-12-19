"use client";
import { Alert, Button, Card, CardContent, CardHeader, CardTitle, FieldHint, Input, Label, Select } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { createAssessmentAction } from "@/app/(app)/assessments/actions";

interface FrameworkOption {
  id: string;
  label: string;
  domains: Array<{ code: string; label: string }>;
}

export function NewAssessmentForm({ frameworks }: { frameworks: FrameworkOption[] }) {
  const t = useTranslations("assessments");
  const tc = useTranslations("common");
  const router = useRouter();
  const [frameworkId, setFrameworkId] = useState(frameworks[0]?.id ?? "");
  const [ar, setAr] = useState("");
  const [en, setEn] = useState("");
  const [domains, setDomains] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const framework = frameworks.find((f) => f.id === frameworkId);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("new")}</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              setError(null);
              const r = await createAssessmentAction({ frameworkId, title: { ar, en }, domainCodes: domains });
              if (r.ok) router.push(`/assessments/${r.data}`);
              else setError(r.message || tc("error"));
            });
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="framework">{t("framework")}</Label>
            <Select
              id="framework"
              value={frameworkId}
              onChange={(e) => {
                setFrameworkId(e.target.value);
                setDomains([]);
              }}
            >
              {frameworks.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="title-ar">{t("titleAr")}</Label>
              <Input id="title-ar" dir="rtl" lang="ar" value={ar} onChange={(e) => setAr(e.target.value)} maxLength={300} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="title-en">{t("titleEn")}</Label>
              <Input id="title-en" dir="ltr" lang="en" value={en} onChange={(e) => setEn(e.target.value)} maxLength={300} />
            </div>
          </div>
          {framework && framework.domains.length > 0 ? (
            <fieldset className="flex flex-col gap-2">
              <legend className="text-sm font-medium">{t("domains")}</legend>
              <FieldHint>{t("domainsHint")}</FieldHint>
              <div className="grid gap-1 sm:grid-cols-2">
                {framework.domains.map((d) => (
                  <label key={d.code} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-4 accent-teal-700"
                      checked={domains.includes(d.code)}
                      onChange={(e) =>
                        setDomains((prev) => (e.target.checked ? [...prev, d.code] : prev.filter((x) => x !== d.code)))
                      }
                    />
                    <code className="text-xs">{d.code}</code>
                    <span>{d.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}
          {error ? <Alert tone="error">{error}</Alert> : null}
          <div>
            <Button type="submit" variant="accent" disabled={pending || !frameworkId || (!ar.trim() && !en.trim())}>
              {pending ? tc("loading") : t("create")}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
