import { hasPermission } from "@murshid/core";
import { listMembers, listRoles, scopeLabels } from "@murshid/core/identity";
import { Badge, EmptyState, Input, PageHeader, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import { ShieldCheck, Users } from "lucide-react";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { RoleManager } from "@/components/admin/role-manager";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("admin.users"))("title") };
}

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  const { ctx } = await requirePage("user:read");
  const { q, page } = await searchParams;
  const t = await getTranslations("admin.users");
  const tc = await getTranslations("common");
  const format = await getFormatter();
  const text = await textPicker();
  const take = 50;
  const skip = Math.max(0, (Number(page ?? 1) - 1) * take);
  const { rows, total } = await listMembers(ctx, { q, take, skip });
  const canManage = hasPermission(ctx, "role:manage");
  const roles = canManage ? await listRoles(ctx) : [];
  const scopes = await scopeLabels(
    ctx,
    rows.flatMap((m) => m.roles),
  );
  const scopeName = (r: { scopeType: string; scopeId: string | null }) =>
    r.scopeId && scopes[r.scopeId] ? text(scopes[r.scopeId]) : r.scopeType;

  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <form className="mb-4 flex max-w-md items-center gap-2" role="search">
        <label htmlFor="q" className="sr-only">
          {tc("search")}
        </label>
        <Input id="q" name="q" defaultValue={q} placeholder={t("searchPlaceholder")} type="search" />
      </form>
      <p className="mb-2 text-sm text-muted-foreground" aria-live="polite">
        {t("results", { count: total })}
      </p>
      {rows.length === 0 ? (
        <EmptyState icon={<Users />} title={t("results", { count: 0 })} />
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>{t("name")}</TH>
              <TH>{t("department")}</TH>
              <TH>{t("roles")}</TH>
              <TH>{t("mfa")}</TH>
              {canManage ? (
                <TH>
                  <span className="sr-only">{tc("actions")}</span>
                </TH>
              ) : null}
            </TR>
          </THead>
          <TBody>
            {rows.map((m) => (
              <TR key={m.membershipId}>
                <TD>
                  <div className="flex flex-col">
                    <span className="font-medium">{m.name}</span>
                    <span className="text-xs text-muted-foreground" dir="ltr">
                      {m.email}
                    </span>
                    {m.jobTitle ? (
                      <span className="text-xs text-muted-foreground">{text(m.jobTitle)}</span>
                    ) : null}
                  </div>
                </TD>
                <TD>{m.department ? text(m.department.name) : "—"}</TD>
                <TD>
                  <ul className="flex flex-wrap gap-1">
                    {m.roles.map((r) => (
                      <li key={r.assignmentId}>
                        <Badge variant={r.scopeType === "tenant" ? "default" : "accent"}>
                          {text(r.roleName)}
                          {r.scopeType !== "tenant" ? ` · ${scopeName(r)}` : ""}
                          {r.source === "sso" ? ` · ${t("sso")}` : ""}
                        </Badge>
                      </li>
                    ))}
                    {m.isExternal ? (
                      <li>
                        <Badge variant="muted">{t("external")}</Badge>
                      </li>
                    ) : null}
                    {m.status !== "active" ? (
                      <li>
                        <Badge variant="warning">
                          {m.status === "suspended" ? t("suspended") : t("invited")}
                        </Badge>
                      </li>
                    ) : null}
                  </ul>
                </TD>
                <TD>
                  {m.twoFactorEnabled ? (
                    <ShieldCheck aria-label={tc("yes")} className="size-4 text-success" />
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TD>
                {canManage ? (
                  <TD className="text-end">
                    {m.membershipId === ctx.membershipId ? (
                      <span className="text-xs text-muted-foreground">{t("cannotEditSelf")}</span>
                    ) : (
                      <RoleManager
                        member={{
                          membershipId: m.membershipId,
                          name: m.name,
                          roles: m.roles.map((r) => ({
                            assignmentId: r.assignmentId,
                            name: text(r.roleName),
                            scope: r.scopeType === "tenant" ? "tenant" : scopeName(r),
                          })),
                        }}
                        roles={roles.map((r) => ({ id: r.id, name: text(r.name), key: r.key }))}
                      />
                    )}
                  </TD>
                ) : null}
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      {total > take ? (
        <nav className="mt-4 flex gap-2 text-sm" aria-label="pagination">
          {skip > 0 ? (
            <a
              className="underline"
              href={`?${new URLSearchParams({ ...(q ? { q } : {}), page: String(skip / take) })}`}
            >
              {tc("previous")}
            </a>
          ) : null}
          {skip + take < total ? (
            <a
              className="underline"
              href={`?${new URLSearchParams({ ...(q ? { q } : {}), page: String(skip / take + 2) })}`}
            >
              {tc("next")}
            </a>
          ) : null}
          <span className="text-muted-foreground">
            {format.number(skip + 1)}–{format.number(Math.min(skip + take, total))}
          </span>
        </nav>
      ) : null}
    </>
  );
}
