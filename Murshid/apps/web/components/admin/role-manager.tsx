"use client";
import { Alert, Badge, Button, FieldHint, Label, Select, Textarea } from "@murshid/ui";
import { Dialog, DialogContent, DialogTrigger } from "@murshid/ui/dialog";
import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { assignRoleAction, revokeRoleAction } from "@/app/(app)/admin/actions";

interface Props {
  member: {
    membershipId: string;
    name: string;
    roles: Array<{ assignmentId: string; name: string; scope: string }>;
  };
  roles: Array<{ id: string; name: string; key: string }>;
}

export function RoleManager({ member, roles }: Props) {
  const t = useTranslations("admin.users");
  const tc = useTranslations("common");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [roleId, setRoleId] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const run = (fn: () => Promise<{ ok: boolean; message?: string }>) =>
    start(async () => {
      setError(null);
      const result = await fn();
      if (!result.ok) setError(result.message ?? tc("error"));
      else {
        setReason("");
        setRoleId("");
        router.refresh();
      }
    });

  const reasonOk = reason.trim().length >= 5;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          {t("manageRoles")}
        </Button>
      </DialogTrigger>
      <DialogContent title={`${t("manageRoles")}: ${member.name}`} closeLabel={tc("close")}>
        <div className="flex flex-col gap-4">
          <ul className="flex flex-wrap gap-2">
            {member.roles.map((r) => (
              <li key={r.assignmentId}>
                <Badge variant="default" className="gap-1 pe-1">
                  {r.name}
                  {r.scope !== "tenant" ? ` · ${r.scope}` : ""}
                  <button
                    type="button"
                    className="rounded-sm p-0.5 hover:bg-row-hover disabled:opacity-40"
                    aria-label={t("removeRole", { role: r.name })}
                    disabled={!reasonOk || pending}
                    onClick={() => run(() => revokeRoleAction({ assignmentId: r.assignmentId, reason }))}
                  >
                    <X className="size-3" />
                  </button>
                </Badge>
              </li>
            ))}
          </ul>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="role">{t("addRole")}</Label>
            <Select id="role" value={roleId} onChange={(e) => setRoleId(e.target.value)}>
              <option value="">—</option>
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="reason">{tc("reason")}</Label>
            <Textarea
              id="reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
              minLength={5}
            />
            <FieldHint>{tc("reasonHint")}</FieldHint>
          </div>
          {error ? <Alert tone="error">{error}</Alert> : null}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>
              {tc("close")}
            </Button>
            <Button
              disabled={!roleId || !reasonOk || pending}
              onClick={() =>
                run(() => assignRoleAction({ membershipId: member.membershipId, roleId, reason }))
              }
            >
              {t("addRole")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
