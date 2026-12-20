import type { ItsmOptions } from "@murshid/core/itsm";
import { pickText, type Locale } from "@murshid/shared";
import type { FieldOption } from "./action-form";

/** Choices for ActionForm selects, built on the server from itsmOptions(). */
export function formOptions(o: ItsmOptions, locale: Locale) {
  const groupsOf = (...kinds: string[]): FieldOption[] =>
    o.groups.filter((g) => kinds.includes(g.kind)).map((g) => ({ value: g.id, label: `${pickText(g.name, locale) || g.code} (${g.code})` }));
  return {
    groups: groupsOf("assignment_group"),
    cabs: groupsOf("cab"),
    people: o.people.map((p) => ({ value: p.id, label: p.name })),
    services: o.services.map((s) => ({ value: s.id, label: s.name })),
    /** group id → its members, for filtering an assignee select by the chosen group. */
    members: Object.fromEntries(o.groups.map((g) => [g.id, g.memberIds])) as Record<string, string[]>,
  };
}

/** Options for an enum, labelled by a translation function and key prefix. */
export function enumOptions(values: readonly (string | number)[], label: (key: string) => string): FieldOption[] {
  return values.map((v) => ({ value: String(v), label: label(String(v)) }));
}
