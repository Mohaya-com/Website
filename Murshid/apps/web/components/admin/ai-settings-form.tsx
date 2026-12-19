"use client";
import { Alert, Button, FieldHint, Input, Label, Select } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { updateAiSettingsAction } from "@/app/(app)/admin/ai/actions";

type Provider = "anthropic" | "openai-compatible" | "mock" | "disabled";

export function AiSettingsForm({
  current,
  availability,
}: {
  current: { provider: Provider; model: string | null; redactPii: boolean; monthlyTokenQuota: number | null; acknowledged: boolean };
  availability: Record<Provider, boolean>;
}) {
  const t = useTranslations("admin.ai");
  const tc = useTranslations("common");
  const router = useRouter();
  const [provider, setProvider] = useState<Provider>(current.provider);
  const [model, setModel] = useState(current.model ?? "");
  const [redact, setRedact] = useState(current.redactPii);
  const [quota, setQuota] = useState(current.monthlyTokenQuota ? String(current.monthlyTokenQuota) : "");
  const [ack, setAck] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const external = provider === "anthropic";
  const needsAck = external && !(current.acknowledged && current.provider === provider);

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          setSaved(false);
          const r = await updateAiSettingsAction({
            provider,
            model: model || null,
            redactPii: redact,
            monthlyTokenQuota: quota ? Number(quota) : null,
            acknowledgeExternal: ack,
          });
          if (!r.ok) setError(r.message || tc("error"));
          else {
            setSaved(true);
            setAck(false);
            router.refresh();
          }
        });
      }}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="ai-provider">{t("provider")}</Label>
        <Select id="ai-provider" value={provider} onChange={(e) => setProvider(e.target.value as Provider)}>
          {(["disabled", "mock", "openai-compatible", "anthropic"] as const).map((p) => (
            <option key={p} value={p} disabled={!availability[p] && p !== current.provider}>
              {t(`providers.${p}`)}
              {availability[p] ? "" : ` (${t("notConfigured")})`}
            </option>
          ))}
        </Select>
        <FieldHint>{t(`providerHint.${provider}`)}</FieldHint>
      </div>
      {provider === "anthropic" || provider === "openai-compatible" ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ai-model">{t("model")}</Label>
          <Input id="ai-model" dir="ltr" value={model} onChange={(e) => setModel(e.target.value)} placeholder={t("modelPlaceholder")} maxLength={100} />
        </div>
      ) : null}
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5 size-4 accent-teal-700" checked={redact} onChange={(e) => setRedact(e.target.checked)} />
        <span>
          {t("redact")}
          <span className="block text-xs text-muted-foreground">{t("redactHint")}</span>
        </span>
      </label>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="ai-quota">{t("quota")}</Label>
        <Input id="ai-quota" type="number" min={1000} step={1000} value={quota} onChange={(e) => setQuota(e.target.value)} />
        <FieldHint>{t("quotaHint")}</FieldHint>
      </div>
      {needsAck ? (
        <Alert tone="warning" className="flex flex-col gap-2">
          <p>{t("externalWarning")}</p>
          <label className="flex items-start gap-2 font-medium">
            <input type="checkbox" className="mt-0.5 size-4 accent-teal-700" checked={ack} onChange={(e) => setAck(e.target.checked)} />
            {t("acknowledge")}
          </label>
        </Alert>
      ) : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {saved ? <Alert tone="success">{t("saved")}</Alert> : null}
      <div>
        <Button type="submit" disabled={pending || (needsAck && !ack)}>
          {pending ? tc("loading") : tc("save")}
        </Button>
      </div>
    </form>
  );
}
