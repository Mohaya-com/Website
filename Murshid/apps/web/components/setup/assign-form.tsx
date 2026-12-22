"use client";
import { Alert, Badge, Button, Input, Label, Select } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { assignGapsAction } from "@/app/(app)/setup/actions";

interface Proposal {
  controlId: string;
  label: string;
  title: string;
  documentTypes: Array<{ key: string; label: string }>;
  groupId: string | null;
  ownerId: string | null;
}

interface Option {
  id: string;
  label: string;
}

interface Choice {
  selected: boolean;
  groupId: string;
  ownerId: string;
  dueDate: string;
}

/**
 * Step 6: the proposed tasks as rows that wrap on small screens. Each row has its team, person and
 * due date; «For the selected rows» sets them on several rows at once.
 */
export function AssignForm({ proposals, groups, members }: { proposals: Proposal[]; groups: Option[]; members: Option[] }) {
  const t = useTranslations("setup.assign");
  const tt = useTranslations("setup.teams");
  const tc = useTranslations("common");
  const router = useRouter();
  const [choices, setChoices] = useState<Map<string, Choice>>(
    () => new Map(proposals.map((p) => [p.controlId, { selected: true, groupId: p.groupId ?? "", ownerId: p.ownerId ?? "", dueDate: "" }])),
  );
  const [bulk, setBulk] = useState({ groupId: "", ownerId: "", dueDate: "" });
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [pending, start] = useTransition();

  const get = (id: string) => choices.get(id) ?? { selected: false, groupId: "", ownerId: "", dueDate: "" };
  const set = (id: string, patch: Partial<Choice>) => setChoices((prev) => new Map(prev).set(id, { ...get(id), ...patch }));
  const selected = proposals.filter((p) => get(p.controlId).selected);
  const allSelected = proposals.length > 0 && selected.length === proposals.length;

  if (!proposals.length) return <Alert tone="success">{t("nothing")}</Alert>;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={(e) => setChoices((prev) => new Map([...prev].map(([k, v]) => [k, { ...v, selected: e.target.checked }])))}
            />
            {t("selectAll")}
          </label>
          <p className="text-sm font-medium">{t("forSelected")}</p>
        </div>
        <div className="grid gap-3 md:grid-cols-[repeat(3,minmax(0,1fr))_auto] md:items-end">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="bulk-team">{tt("team")}</Label>
            <Select id="bulk-team" value={bulk.groupId} onChange={(e) => setBulk({ ...bulk, groupId: e.target.value })}>
              <option value="">{tt("none")}</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="bulk-owner">{tt("owner")}</Label>
            <Select id="bulk-owner" value={bulk.ownerId} onChange={(e) => setBulk({ ...bulk, ownerId: e.target.value })}>
              <option value="">{tt("none")}</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="bulk-due">{t("due")}</Label>
            <Input id="bulk-due" type="date" value={bulk.dueDate} onChange={(e) => setBulk({ ...bulk, dueDate: e.target.value })} />
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={selected.length === 0}
            onClick={() =>
              setChoices((prev) => new Map([...prev].map(([k, v]) => [k, v.selected ? { ...v, ...bulk } : v])))
            }
          >
            {t("apply")}
          </Button>
        </div>
      </div>

      <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-surface shadow-card">
        {proposals.map((p) => {
          const c = get(p.controlId);
          const key = p.controlId;
          return (
            <li key={key} className="grid gap-3 p-4 lg:grid-cols-[auto_minmax(0,1.5fr)_repeat(3,minmax(0,1fr))] lg:items-end">
              <input
                type="checkbox"
                className="mt-1 size-4 self-start lg:self-center"
                aria-label={t("selectRow", { control: p.label })}
                checked={c.selected}
                onChange={(e) => set(key, { selected: e.target.checked })}
              />
              <div className="flex min-w-0 flex-col gap-1.5">
                <span className="text-sm font-medium" dir="auto">
                  <bdi>{p.label}</bdi> {p.title}
                </span>
                <span className="sr-only">{t("documents")}:</span>
                <span className="flex flex-wrap gap-1">
                  {p.documentTypes.map((d) => (
                    <Badge key={d.key} variant="destructive">
                      {d.label}
                    </Badge>
                  ))}
                </span>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`team-${key}`}>
                  {tt("team")}
                  <span className="sr-only">: {t("teamFor", { control: p.label })}</span>
                </Label>
                <Select id={`team-${key}`} value={c.groupId} onChange={(e) => set(key, { groupId: e.target.value })}>
                  <option value="">{tt("none")}</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.label}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`owner-${key}`}>
                  {tt("owner")}
                  <span className="sr-only">: {t("ownerFor", { control: p.label })}</span>
                </Label>
                <Select id={`owner-${key}`} value={c.ownerId} onChange={(e) => set(key, { ownerId: e.target.value })}>
                  <option value="">{tt("none")}</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`due-${key}`}>
                  {t("due")}
                  <span className="sr-only">: {t("dueFor", { control: p.label })}</span>
                </Label>
                <Input id={`due-${key}`} type="date" value={c.dueDate} onChange={(e) => set(key, { dueDate: e.target.value })} />
              </div>
            </li>
          );
        })}
      </ul>

      {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
      <div>
        <Button
          type="button"
          disabled={pending || selected.length === 0}
          onClick={() =>
            start(async () => {
              setMessage(null);
              const r = await assignGapsAction(
                selected.map((p) => {
                  const c = get(p.controlId);
                  return {
                    controlId: p.controlId,
                    documentTypes: p.documentTypes.map((d) => d.key),
                    groupId: c.groupId || null,
                    ownerId: c.ownerId || null,
                    dueDate: c.dueDate || null,
                  };
                }),
              );
              if (!r.ok) {
                setMessage({ tone: "error", text: r.message || tc("error") });
                return;
              }
              setMessage({ tone: "success", text: t("created", { count: r.data }) });
              router.refresh();
            })
          }
        >
          {pending ? tc("loading") : t("create", { count: selected.length })}
        </Button>
      </div>
    </div>
  );
}
