"use client";
import { Badge, cn, Label, Select } from "@murshid/ui";
import { Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { chooseFrameworksAction } from "@/app/(app)/setup/actions";
import { StepNav } from "./step-nav";

export interface FrameworkVersionOption {
  version: string;
  /** «2.0 (newest) · effective 1 Jan 2025», in the page's language. */
  label: string;
  isStub: boolean;
  domainCount: number;
  controlCount: number;
}

export interface FrameworkCard {
  code: string;
  name: string;
  issuer: string;
  description: string;
  /** The version in use. */
  version: string;
  newest: string;
  versions: FrameworkVersionOption[];
  selected: boolean;
}

/**
 * Step 1: one card per framework, chosen with its checkbox, and the version to work to. A version
 * other than the newest is saved with the choice; the newest is followed as new versions arrive.
 */
export function FrameworksForm({ choices }: { choices: FrameworkCard[] }) {
  const t = useTranslations("setup.frameworks");
  const [chosen, setChosen] = useState(() => new Set(choices.filter((c) => c.selected).map((c) => c.code)));
  const [versions, setVersions] = useState<Record<string, string>>(() => Object.fromEntries(choices.map((c) => [c.code, c.version])));

  return (
    <>
      <fieldset>
        <legend className="sr-only">{t("legend")}</legend>
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {choices.map((c) => {
            const on = chosen.has(c.code);
            const id = `fw-${c.code}`;
            const version = c.versions.find((v) => v.version === versions[c.code]) ?? c.versions[0];
            const isStub = version?.isStub ?? true;
            return (
              <li
                key={c.code}
                className={cn(
                  "flex h-full flex-col gap-3 rounded-card border bg-surface p-5 shadow-card transition-colors",
                  on ? "border-accent ring-2 ring-gold-700/40" : "border-border",
                )}
              >
                <label
                  htmlFor={id}
                  className="flex cursor-pointer flex-col gap-3 rounded-xl focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring"
                >
                  <span className="flex items-start justify-between gap-3">
                    <span className="flex min-w-0 flex-col gap-1">
                      <span className="text-base font-semibold" dir="auto">
                        {c.name}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        <bdi>{c.code}</bdi>
                      </span>
                    </span>
                    <input
                      id={id}
                      type="checkbox"
                      className="peer sr-only"
                      checked={on}
                      onChange={(e) =>
                        setChosen((prev) => {
                          const next = new Set(prev);
                          if (e.target.checked) next.add(c.code);
                          else next.delete(c.code);
                          return next;
                        })
                      }
                    />
                    <span
                      aria-hidden
                      className={cn(
                        "flex size-6 shrink-0 items-center justify-center rounded-full border",
                        on ? "border-accent bg-accent text-accent-foreground" : "border-border",
                      )}
                    >
                      {on ? <Check className="size-3.5" /> : null}
                    </span>
                  </span>
                  {c.issuer ? <span className="text-sm text-muted-foreground">{t("issuer", { issuer: c.issuer })}</span> : null}
                  {c.description ? (
                    <span className="line-clamp-3 text-sm" dir="auto">
                      {c.description}
                    </span>
                  ) : null}
                </label>
                <div className="mt-auto flex flex-col gap-3">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`${id}-version`}>
                      {t("versionLabel")}
                      <span className="sr-only">: {t("versionFor", { name: c.name })}</span>
                    </Label>
                    <Select
                      id={`${id}-version`}
                      value={versions[c.code] ?? c.version}
                      onChange={(e) => setVersions((prev) => ({ ...prev, [c.code]: e.target.value }))}
                    >
                      {c.versions.map((v) => (
                        <option key={v.version} value={v.version}>
                          {v.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                  {isStub ? (
                    <div className="flex flex-col gap-2">
                      <Badge variant="warning" className="self-start">
                        {t("pending")}
                      </Badge>
                      <span className="text-xs text-muted-foreground">{t("pendingHint")}</span>
                    </div>
                  ) : (
                    <Badge variant="success" className="self-start">
                      {t("ready", { domains: version?.domainCount ?? 0, controls: version?.controlCount ?? 0 })}
                    </Badge>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </fieldset>
      <p className="text-xs text-muted-foreground">{t("versionHint")}</p>
      {chosen.size === 0 ? <p className="text-sm text-muted-foreground">{t("chooseOne")}</p> : null}
      <StepNav
        next="/setup/teams"
        disabled={chosen.size === 0}
        onNext={() => {
          const codes = [...chosen];
          // Only a version other than the newest is saved; the newest is followed as packs arrive.
          const pinned = Object.fromEntries(
            codes.flatMap((code) => {
              const card = choices.find((c) => c.code === code);
              const v = versions[code];
              return card && v && v !== card.newest ? [[code, v]] : [];
            }),
          );
          return chooseFrameworksAction(codes, pinned);
        }}
      />
    </>
  );
}
