"use client";
import { Alert, Button, FieldHint, Input, Label, Select, Textarea } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { registerSsoAction } from "@/app/(app)/admin/actions";
import { useHydrated } from "@/lib/use-hydrated";

export function SsoRegisterForm({ roles }: { roles: Array<{ key: string; name: string }> }) {
  const t = useTranslations("admin.sso");
  const tc = useTranslations("common");
  const router = useRouter();
  const [pending, start] = useTransition();
  const hydrated = useHydrated();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const f = new FormData(form);
    const get = (k: string) => String(f.get(k) ?? "");
    start(async () => {
      const r = await registerSsoAction({
        displayNameAr: get("displayNameAr"),
        displayNameEn: get("displayNameEn"),
        issuer: get("issuer"),
        discoveryEndpoint: get("discoveryEndpoint"),
        clientId: get("clientId"),
        clientSecret: get("clientSecret"),
        domains: get("domains"),
        groupMap: get("groupMap"),
        defaultRole: get("defaultRole"),
      });
      if (r.ok) {
        setResult({ ok: true, message: `${t("registered")} ${r.data.providerId}` });
        form.reset();
        router.refresh();
      } else setResult({ ok: false, message: r.message });
    });
  }

  const field = (
    name: string,
    label: string,
    props: React.ComponentProps<typeof Input> = {},
    hint?: string,
  ) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={name}>{label}</Label>
      <Input id={name} name={name} {...props} />
      {hint ? <FieldHint>{hint}</FieldHint> : null}
    </div>
  );

  return (
    <form method="post" onSubmit={onSubmit} className="grid gap-4 md:grid-cols-2">
      {field("displayNameAr", t("displayNameAr"), { required: true, dir: "rtl" })}
      {field("displayNameEn", t("displayNameEn"), { required: true, dir: "ltr" })}
      {field("issuer", t("issuer"), {
        required: true,
        type: "url",
        dir: "ltr",
        placeholder: "https://login.microsoftonline.com/<tenant>/v2.0",
      })}
      {field("discoveryEndpoint", t("discovery"), { type: "url", dir: "ltr" })}
      {field("clientId", t("clientId"), { required: true, dir: "ltr", autoComplete: "off" })}
      {field("clientSecret", t("clientSecret"), {
        required: true,
        type: "password",
        dir: "ltr",
        autoComplete: "new-password",
      })}
      {field("domains", t("domains"), { required: true, dir: "ltr" }, t("domainsHint"))}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="defaultRole">{t("defaultRole")}</Label>
        <Select id="defaultRole" name="defaultRole" defaultValue="task_executor">
          <option value="">{tc("none")}</option>
          {roles.map((r) => (
            <option key={r.key} value={r.key}>
              {r.name}
            </option>
          ))}
        </Select>
      </div>
      <div className="flex flex-col gap-1.5 md:col-span-2">
        <Label htmlFor="groupMap">{t("groupMap")}</Label>
        <Textarea id="groupMap" name="groupMap" dir="ltr" rows={4} />
        <FieldHint>{t("groupMapHint")}</FieldHint>
      </div>
      {result ? (
        <Alert tone={result.ok ? "success" : "error"} className="md:col-span-2">
          {result.message}
        </Alert>
      ) : null}
      <div className="md:col-span-2">
        <Button type="submit" disabled={pending || !hydrated}>
          {t("register")}
        </Button>
      </div>
    </form>
  );
}
