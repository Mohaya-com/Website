"use client";
import { Alert, Button, Input, Label, Select } from "@murshid/ui";
import { Dialog, DialogContent } from "@murshid/ui/dialog";
import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { createTeamAction, saveTeamsAction } from "@/app/(app)/setup/actions";
import { StepNav } from "./step-nav";

interface DomainRow {
  frameworkCode: string;
  domainCode: string;
  title: string;
  controlCount: number;
  groupId: string | null;
  ownerId: string | null;
}

interface Option {
  id: string;
  label: string;
  hint?: string;
}

const keyOf = (d: { frameworkCode: string; domainCode: string }) => `${d.frameworkCode}|${d.domainCode}`;

/**
 * Step 2: a team and an owner per domain, as a list of rows that wrap on small screens (no table,
 * so nothing scrolls sideways). «New team» creates a team and picks it for that row.
 */
export function TeamsForm({
  frameworks,
  domains,
  groups: initialGroups,
  members,
}: {
  frameworks: Array<{ code: string; name: string }>;
  domains: DomainRow[];
  groups: Option[];
  members: Option[];
}) {
  const t = useTranslations("setup.teams");
  const [groups, setGroups] = useState(initialGroups);
  const [rows, setRows] = useState(() => new Map(domains.map((d) => [keyOf(d), { groupId: d.groupId, ownerId: d.ownerId }])));
  const [creatingFor, setCreatingFor] = useState<DomainRow | null>(null);

  const set = (key: string, patch: Partial<{ groupId: string | null; ownerId: string | null }>) =>
    setRows((prev) => new Map(prev).set(key, { ...prev.get(key)!, ...patch }));

  return (
    <>
      {frameworks.map((f) => {
        const list = domains.filter((d) => d.frameworkCode === f.code);
        return (
          <div key={f.code} className="flex flex-col gap-3">
            <h3 className="text-base font-semibold" dir="auto">
              {f.name}
            </h3>
            {list.length === 0 ? (
              <Alert tone="warning">{t("noDomains")}</Alert>
            ) : (
              <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-surface shadow-card">
                {list.map((d) => {
                  const key = keyOf(d);
                  const row = rows.get(key)!;
                  const label = d.title ? `${d.domainCode} ${d.title}` : d.domainCode;
                  return (
                    <li key={key} className="grid gap-3 p-4 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)] md:items-end">
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <span className="font-medium" dir="auto">
                          <bdi>{d.domainCode}</bdi> {d.title || <span className="text-muted-foreground">{t("titlePending")}</span>}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {t("controls")}: {d.controlCount}
                        </span>
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor={`team-${key}`}>
                          {t("team")}
                          <span className="sr-only">: {t("teamFor", { domain: label })}</span>
                        </Label>
                        <div className="flex gap-2">
                          <Select
                            id={`team-${key}`}
                            className="min-w-0 flex-1"
                            value={row.groupId ?? ""}
                            onChange={(e) => set(key, { groupId: e.target.value || null })}
                          >
                            <option value="">{t("none")}</option>
                            {groups.map((g) => (
                              <option key={g.id} value={g.id}>
                                {g.label}
                              </option>
                            ))}
                          </Select>
                          <Button type="button" variant="outline" size="sm" className="h-10 shrink-0" onClick={() => setCreatingFor(d)}>
                            <Plus className="size-4" aria-hidden />
                            {/* One flex item, so the accessible name has no stray space before the colon. */}
                            <span>
                              <span className="sr-only md:not-sr-only">{t("newTeam")}</span>
                              <span className="sr-only">: {label}</span>
                            </span>
                          </Button>
                        </div>
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor={`owner-${key}`}>
                          {t("owner")}
                          <span className="sr-only">: {t("ownerFor", { domain: label })}</span>
                        </Label>
                        <Select id={`owner-${key}`} value={row.ownerId ?? ""} onChange={(e) => set(key, { ownerId: e.target.value || null })}>
                          <option value="">{t("none")}</option>
                          {members.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.hint ? `${m.label} · ${m.hint}` : m.label}
                            </option>
                          ))}
                        </Select>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
      <NewTeamDialog
        domain={creatingFor}
        members={members}
        onClose={() => setCreatingFor(null)}
        onCreated={(group) => {
          setGroups((prev) => [...prev, group]);
          if (creatingFor) set(keyOf(creatingFor), { groupId: group.id });
          setCreatingFor(null);
        }}
      />
      <StepNav
        back="/setup/frameworks"
        next="/setup/documents"
        onNext={() =>
          saveTeamsAction(
            domains.map((d) => {
              const row = rows.get(keyOf(d))!;
              return { frameworkCode: d.frameworkCode, domainCode: d.domainCode, groupId: row.groupId, ownerId: row.ownerId };
            }),
          )
        }
      />
    </>
  );
}

function NewTeamDialog({
  domain,
  members,
  onClose,
  onCreated,
}: {
  domain: DomainRow | null;
  members: Option[];
  onClose: () => void;
  onCreated: (group: Option) => void;
}) {
  const t = useTranslations("setup.teams");
  const tc = useTranslations("common");
  const [nameAr, setNameAr] = useState("");
  const [nameEn, setNameEn] = useState("");
  const [memberIds, setMemberIds] = useState<Set<string>>(new Set());
  const [leadId, setLeadId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const reset = () => {
    setNameAr("");
    setNameEn("");
    setMemberIds(new Set());
    setLeadId("");
    setError(null);
  };

  return (
    <Dialog
      open={!!domain}
      onOpenChange={(open) => {
        if (!open) {
          reset();
          onClose();
        }
      }}
    >
      {domain ? (
        <DialogContent
          title={t("newTeamFor", { domain: domain.title ? `${domain.domainCode} ${domain.title}` : domain.domainCode })}
          description={t("newTeamHint")}
          closeLabel={tc("close")}
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        >
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              start(async () => {
                setError(null);
                const r = await createTeamAction({ nameAr, nameEn, memberIds: [...memberIds], leadId: leadId || null });
                if (!r.ok) {
                  setError(r.message || tc("error"));
                  return;
                }
                onCreated({ id: r.data, label: nameAr || nameEn });
                reset();
              });
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="team-name-ar">{t("nameAr")}</Label>
                <Input id="team-name-ar" dir="rtl" value={nameAr} onChange={(e) => setNameAr(e.target.value)} maxLength={120} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="team-name-en">{t("nameEn")}</Label>
                <Input id="team-name-en" dir="ltr" value={nameEn} onChange={(e) => setNameEn(e.target.value)} maxLength={120} />
              </div>
            </div>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">{t("members")}</legend>
              <ul className="flex max-h-52 flex-col gap-1 overflow-y-auto rounded-2xl border border-border p-2">
                {members.map((m) => (
                  <li key={m.id}>
                    <label className="flex items-center gap-2 rounded-xl px-2 py-1.5 text-sm hover:bg-muted">
                      <input
                        type="checkbox"
                        checked={memberIds.has(m.id)}
                        onChange={(e) =>
                          setMemberIds((prev) => {
                            const next = new Set(prev);
                            if (e.target.checked) next.add(m.id);
                            else next.delete(m.id);
                            return next;
                          })
                        }
                      />
                      <span className="min-w-0 truncate">{m.label}</span>
                      {m.hint ? <span className="min-w-0 truncate text-xs text-muted-foreground">{m.hint}</span> : null}
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="team-lead">{t("lead")}</Label>
              <Select id="team-lead" value={leadId} onChange={(e) => setLeadId(e.target.value)}>
                <option value="">{t("noLead")}</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </Select>
            </div>
            {error ? <Alert tone="error">{error}</Alert> : null}
            <div className="flex justify-end">
              <Button type="submit" disabled={pending || (nameAr.trim().length < 2 && nameEn.trim().length < 2)}>
                {pending ? tc("loading") : t("create")}
              </Button>
            </div>
          </form>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
