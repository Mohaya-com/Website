"use client";
import type { NotificationSettingsView } from "@murshid/core/notifications";
import { NOTIFICATION_TYPES, type ExternalChannel, type NotificationType } from "@murshid/shared";
import { Alert, Button, FieldHint, Input, Label, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useState, useTransition } from "react";
import { saveNotificationSettingsAction, sendDigestPreviewAction } from "@/app/(app)/notifications/actions";

const toTime = (minutes: number | null) =>
  minutes === null ? "" : `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const toMinutes = (value: string) => {
  const m = /^(\d{2}):(\d{2})$/.exec(value);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** Channels per event, quiet hours and the weekly digest. In-app notifications are always on. */
export function NotificationSettingsForm({ settings }: { settings: NotificationSettingsView }) {
  const t = useTranslations("notificationSettings");
  const tc = useTranslations("common");
  const router = useRouter();
  const id = useId();
  const [channels, setChannels] = useState(settings.channels);
  const [quietStart, setQuietStart] = useState(toTime(settings.quietStart));
  const [quietEnd, setQuietEnd] = useState(toTime(settings.quietEnd));
  const [digest, setDigest] = useState(settings.weeklyDigest);
  const [message, setMessage] = useState<{ tone: "error" | "success" | "info"; text: string } | null>(null);
  const [pending, start] = useTransition();
  const external: ExternalChannel[] = settings.teamsMode === "off" ? ["email"] : ["email", "teams"];

  const toggle = (type: NotificationType, channel: ExternalChannel) =>
    setChannels((current) => {
      const list = current[type];
      return { ...current, [type]: list.includes(channel) ? list.filter((c) => c !== channel) : [...list, channel] };
    });

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setMessage(null);
          const result = await saveNotificationSettingsAction({
            channels,
            quietStart: toMinutes(quietStart),
            quietEnd: toMinutes(quietEnd),
            weeklyDigest: digest,
          });
          if (!result.ok) setMessage({ tone: "error", text: result.message || tc("error") });
          else {
            setMessage({ tone: "success", text: t("saved") });
            router.refresh();
          }
        });
      }}
    >
      {!settings.emailConfigured ? <Alert tone="info">{t("emailOff")}</Alert> : null}
      {settings.teamsMode === "stub" ? <FieldHint>{t("teamsStub")}</FieldHint> : null}
      <Table scrollLabel={t("tableLabel")}>
        <THead>
          <tr>
            <TH>{t("type")}</TH>
            <TH className="text-center">{t("inApp")}</TH>
            {external.map((c) => (
              <TH key={c} className="text-center">
                {t(c)}
              </TH>
            ))}
          </tr>
        </THead>
        <TBody>
          {NOTIFICATION_TYPES.map((type) => (
            <TR key={type}>
              <TD>{t(`types.${type}`)}</TD>
              <TD className="text-center">
                <input type="checkbox" className="size-4" checked disabled aria-label={`${t(`types.${type}`)}: ${t("inApp")}`} />
              </TD>
              {external.map((c) => (
                <TD key={c} className="text-center">
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={channels[type].includes(c)}
                    onChange={() => toggle(type, c)}
                    aria-label={`${t(`types.${type}`)}: ${t(c)}`}
                  />
                </TD>
              ))}
            </TR>
          ))}
        </TBody>
      </Table>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">{t("quietHours")}</legend>
        <FieldHint>{t("quietHint")}</FieldHint>
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-from`}>{t("from")}</Label>
            <Input id={`${id}-from`} type="time" value={quietStart} onChange={(e) => setQuietStart(e.target.value)} className="w-32" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-to`}>{t("to")}</Label>
            <Input id={`${id}-to`} type="time" value={quietEnd} onChange={(e) => setQuietEnd(e.target.value)} className="w-32" />
          </div>
        </div>
      </fieldset>

      <div className="flex flex-col gap-1">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" className="size-4" checked={digest} onChange={(e) => setDigest(e.target.checked)} aria-describedby={`${id}-digest`} />
          {t("digest")}
        </label>
        <FieldHint id={`${id}-digest`}>{t("digestHint")}</FieldHint>
      </div>

      <div aria-live="polite">{message ? <Alert tone={message.tone}>{message.text}</Alert> : null}</div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="accent" disabled={pending}>
          {t("save")}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setMessage(null);
              const result = await sendDigestPreviewAction();
              if (!result.ok) setMessage({ tone: "error", text: result.message || tc("error") });
              else if (result.data === "sent" || result.data === "already_sent") setMessage({ tone: "success", text: t("previewSent") });
              else if (result.data === "skipped") setMessage({ tone: "info", text: t("previewSkipped") });
              else setMessage({ tone: "error", text: t("previewFailed") });
            })
          }
        >
          {t("preview")}
        </Button>
      </div>
    </form>
  );
}
