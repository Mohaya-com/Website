"use client";
import { BENCHMARK_SEGMENTS, type BenchmarkSegment } from "@murshid/shared";
import { Alert, Button, Label, Select } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { setParticipationAction } from "@/app/(app)/benchmark/actions";
import { useHydrated } from "@/lib/use-hydrated";

export function ParticipationForm({ participating, segment }: { participating: boolean; segment: BenchmarkSegment }) {
  const t = useTranslations("benchmark");
  const tc = useTranslations("common");
  const router = useRouter();
  const hydrated = useHydrated();
  const [band, setBand] = useState<BenchmarkSegment>(segment);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const submit = (participate: boolean) =>
    start(async () => {
      setError(null);
      if (!participate && !window.confirm(t("leaveConfirm"))) return;
      const r = await setParticipationAction({ participate, segment: band });
      if (!r.ok) setError(r.message || tc("error"));
      else router.refresh();
    });

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit(true);
      }}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="bench-segment">{t("segment")}</Label>
        <Select id="bench-segment" value={band} onChange={(e) => setBand(e.target.value as BenchmarkSegment)} className="max-w-xs">
          {BENCHMARK_SEGMENTS.map((s) => (
            <option key={s} value={s}>
              {t(`segments.${s}`)}
            </option>
          ))}
        </Select>
        <p className="text-xs text-muted-foreground">{t("segmentHint")}</p>
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!hydrated || pending}>
          {participating ? t("saveBand") : t("join")}
        </Button>
        {participating ? (
          <Button type="button" variant="outline" disabled={!hydrated || pending} onClick={() => submit(false)}>
            {t("leave")}
          </Button>
        ) : null}
      </div>
    </form>
  );
}
