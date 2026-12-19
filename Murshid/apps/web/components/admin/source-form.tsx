"use client";
import { Alert, Button, Card, CardContent, CardHeader, CardTitle, FieldHint, Input, Label, Select, Textarea } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { createSourceAction } from "@/app/(app)/admin/knowledge/actions";

const LICENCES = ["internal", "public", "licensed", "summary_only"] as const;

export function SourceForm() {
  const t = useTranslations("knowledge");
  const tc = useTranslations("common");
  const router = useRouter();
  const [f, setF] = useState({ code: "", titleAr: "", titleEn: "", pubAr: "", pubEn: "", licence: "internal" as (typeof LICENCES)[number], frameworks: "", url: "", note: "" });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("newSource")}</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              setError(null);
              const r = await createSourceAction({
                code: f.code,
                title: { ar: f.titleAr, en: f.titleEn },
                publisher: f.pubAr || f.pubEn ? { ar: f.pubAr, en: f.pubEn } : null,
                licence: f.licence,
                frameworkCodes: f.frameworks.split(/[,،\s]+/).map((x) => x.trim()).filter(Boolean),
                url: f.url || null,
                note: f.note || null,
              });
              if (r.ok) router.push(`/admin/knowledge/${r.data}`);
              else setError(r.message || tc("error"));
            });
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="src-code">{t("code")}</Label>
            <Input id="src-code" dir="ltr" value={f.code} onChange={set("code")} required maxLength={60} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="src-title-ar">{t("titleAr")}</Label>
              <Input id="src-title-ar" dir="rtl" lang="ar" value={f.titleAr} onChange={set("titleAr")} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="src-title-en">{t("titleEn")}</Label>
              <Input id="src-title-en" dir="ltr" lang="en" value={f.titleEn} onChange={set("titleEn")} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="src-pub-ar">{t("publisherAr")}</Label>
              <Input id="src-pub-ar" dir="rtl" lang="ar" value={f.pubAr} onChange={set("pubAr")} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="src-pub-en">{t("publisherEn")}</Label>
              <Input id="src-pub-en" dir="ltr" lang="en" value={f.pubEn} onChange={set("pubEn")} />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="src-licence">{t("licence")}</Label>
            <Select id="src-licence" value={f.licence} onChange={set("licence")}>
              {LICENCES.map((l) => (
                <option key={l} value={l}>
                  {t(`licences.${l}`)}
                </option>
              ))}
            </Select>
            <FieldHint>{t(`licenceHint.${f.licence}`)}</FieldHint>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="src-fw">{t("frameworkCodes")}</Label>
            <Input id="src-fw" dir="ltr" value={f.frameworks} onChange={set("frameworks")} placeholder="SAMA-ITGF" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="src-url">{t("url")}</Label>
            <Input id="src-url" dir="ltr" type="url" value={f.url} onChange={set("url")} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="src-note">{t("note")}</Label>
            <Textarea id="src-note" value={f.note} onChange={set("note")} maxLength={1000} />
          </div>
          {error ? <Alert tone="error">{error}</Alert> : null}
          <div>
            <Button type="submit" variant="accent" disabled={pending || !f.code || (!f.titleAr && !f.titleEn)}>
              {pending ? tc("loading") : t("createSource")}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
