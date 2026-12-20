"use client";
import { Alert, Button, FieldHint, Input, Label } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useState, useTransition } from "react";
import { createScimTokenAction, revokeScimTokenAction } from "@/app/(app)/admin/scim/actions";
import { useHydrated } from "@/lib/use-hydrated";

/** Creates a token and shows it once, with a copy button. */
export function ScimTokenForm() {
  const t = useTranslations("admin.scim");
  const router = useRouter();
  const hydrated = useHydrated();
  const id = useId();
  const [name, setName] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await createScimTokenAction(name);
      if (!r.ok) return setError(r.message);
      setToken(r.data.token);
      setName("");
      setCopied(false);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <form method="post" onSubmit={submit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Label htmlFor={`${id}-name`}>{t("tokenName")}</Label>
          <Input id={`${id}-name`} value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={120} />
          <FieldHint>{t("tokenNameHint")}</FieldHint>
        </div>
        <Button type="submit" disabled={!hydrated || pending} className="shrink-0">
          {pending ? t("creating") : t("create")}
        </Button>
      </form>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {token ? (
        <Alert tone="warning">
          <p className="mb-2 font-medium">{t("shownOnce")}</p>
          <span className="block break-all font-mono text-xs">
            <bdi>{token}</bdi>
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-2"
            onClick={async () => {
              await navigator.clipboard?.writeText(token);
              setCopied(true);
            }}
          >
            {copied ? t("copied") : t("copy")}
          </Button>
        </Alert>
      ) : null}
    </div>
  );
}

export function RevokeScimToken({ id, label }: { id: string; label: string }) {
  const t = useTranslations("admin.scim");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={() => {
          if (!window.confirm(t("revokeConfirm"))) return;
          start(async () => {
            const r = await revokeScimTokenAction(id);
            if (!r.ok) setError(r.message);
            else router.refresh();
          });
        }}
      >
        {t("revoke")}
        <span className="sr-only">
          {" "}
          <bdi>{label}</bdi>
        </span>
      </Button>
      {error ? <span className="text-xs text-destructive">{error}</span> : null}
    </div>
  );
}
