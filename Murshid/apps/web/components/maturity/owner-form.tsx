"use client";
import { Alert, Button, Input, Label, Select } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { setOwnershipAction } from "@/app/(app)/assessments/actions";

export function OwnerForm({
  controlId,
  ownerId,
  target,
  members,
}: {
  controlId: string;
  ownerId: string | null;
  target: number;
  members: Array<{ id: string; name: string }>;
}) {
  const t = useTranslations("maturity");
  const tc = useTranslations("common");
  const router = useRouter();
  const [owner, setOwner] = useState(ownerId ?? "");
  const [level, setLevel] = useState(String(target));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const r = await setOwnershipAction(controlId, { ownerId: owner || null, targetLevel: level ? Number(level) : null });
          if (!r.ok) setError(r.message || tc("error"));
          else router.refresh();
        });
      }}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="owner">{t("owner")}</Label>
        <Select id="owner" value={owner} onChange={(e) => setOwner(e.target.value)}>
          <option value="">{tc("none")}</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </Select>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="target">{t("target")}</Label>
        <Input id="target" type="number" min={1} max={5} value={level} onChange={(e) => setLevel(e.target.value)} />
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? tc("loading") : tc("save")}
        </Button>
      </div>
    </form>
  );
}
