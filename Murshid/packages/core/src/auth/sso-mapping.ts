/**
 * Maps IdP group claims to Murshid role keys for just-in-time provisioning. Entra ID sends
 * group object ids in "groups"; AD FS sends one or several values. Unknown groups are ignored.
 */
export function rolesFromGroups(
  groups: unknown,
  map: Record<string, string>,
  defaultRoleKey: string | null,
): string[] {
  const values = (Array.isArray(groups) ? groups : groups == null ? [] : [groups])
    .filter((g): g is string | number => typeof g === "string" || typeof g === "number")
    .map(String);
  const roles = new Set<string>();
  for (const g of values) {
    const role = map[g];
    if (role) roles.add(role);
  }
  if (roles.size === 0 && defaultRoleKey) roles.add(defaultRoleKey);
  return [...roles].sort();
}

/** True when the email's domain is one of the tenant's SSO domains (case-insensitive). */
export function emailInDomains(email: string, domains: readonly string[]): boolean {
  const at = email.lastIndexOf("@");
  if (at < 0) return false;
  const domain = email.slice(at + 1).toLowerCase();
  return domains.some((d) => d.toLowerCase() === domain);
}
