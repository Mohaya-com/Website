import { INCIDENT_CATEGORIES, INCIDENT_STATUSES, RESOLUTION_CODES } from "@murshid/shared";
import { z } from "zod";

/**
 * Settings and secrets per integration kind (ARCHITECTURE §14, §15). Settings are stored as
 * plain JSON and shown to admins; secrets are sealed (../secrets) and never read back to the UI.
 */

export const INTEGRATION_KINDS = ["servicenow", "jira_sm", "teams_webhook", "microsoft_graph"] as const;
export type IntegrationKind = (typeof INTEGRATION_KINDS)[number];
export const ITSM_KINDS: readonly IntegrationKind[] = ["servicenow", "jira_sm"];

/** Lower-cases and trims mapping keys, so "In Progress" and "in progress " match. */
const lookup = <T extends z.ZodType>(value: T) =>
  z
    .record(z.string().max(200), value)
    .default({})
    .transform((m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k.trim().toLowerCase(), v])) as Record<string, z.output<T>>);

const level = z.number().int().min(1).max(3);

/** How a tool's values become Murshid's (configurable per connection; defaults per kind). */
export const IncidentMappingSchema = z.object({
  status: lookup(z.enum(INCIDENT_STATUSES)),
  impact: lookup(level),
  urgency: lookup(level),
  category: lookup(z.enum(INCIDENT_CATEGORIES)),
  resolution: lookup(z.enum(RESOLUTION_CODES)),
  /** The tool's group name → a Murshid group code. */
  group: lookup(z.string().max(60)),
  defaultCategory: z.enum(INCIDENT_CATEGORIES).default("service"),
  defaultImpact: level.default(3),
  defaultUrgency: level.default(3),
});
export type IncidentMapping = z.output<typeof IncidentMappingSchema>;

const ScheduleSchema = z
  .object({
    enabled: z.boolean().default(true),
    everyMinutes: z.number().int().min(5).max(1440).default(15),
  })
  .prefault({});

const timeZone = z
  .string()
  .max(60)
  .default("UTC")
  .refine((tz) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "Unknown time zone");

export const SERVICENOW_DEFAULT_MAPPING = {
  status: { "1": "new", "2": "in_progress", "3": "on_hold", "6": "resolved", "7": "closed", "8": "cancelled" },
  impact: { "1": 1, "2": 2, "3": 3 },
  urgency: { "1": 1, "2": 2, "3": 3 },
  category: { hardware: "hardware", software: "software", network: "network", database: "database", inquiry: "service", access: "access", security: "security" },
  resolution: {
    "solved (permanently)": "fixed",
    "solved remotely (permanently)": "fixed",
    "solved (work around)": "workaround",
    "solved remotely (work around)": "workaround",
    "not solved (not reproducible)": "no_fault_found",
    "solution provided": "fixed",
    "resolved by change": "fixed",
    "workaround provided": "workaround",
    "known error": "known_error",
    duplicate: "duplicate",
    "user error": "user_error",
    "no resolution provided": "no_fault_found",
  },
  group: {},
} satisfies z.input<typeof IncidentMappingSchema>;

export const JIRA_DEFAULT_MAPPING = {
  status: {
    open: "new",
    "to do": "new",
    "waiting for support": "new",
    "in progress": "in_progress",
    "work in progress": "in_progress",
    pending: "on_hold",
    "waiting for customer": "on_hold",
    escalated: "in_progress",
    resolved: "resolved",
    done: "closed",
    closed: "closed",
    canceled: "cancelled",
    cancelled: "cancelled",
    declined: "cancelled",
  },
  impact: { "extensive / widespread": 1, "significant / large": 1, "moderate / limited": 2, "minor / localized": 3 },
  urgency: { critical: 1, high: 1, medium: 2, low: 3 },
  category: {},
  resolution: { done: "fixed", fixed: "fixed", workaround: "workaround", duplicate: "duplicate", "cannot reproduce": "no_fault_found", "known error": "known_error" },
  group: {},
} satisfies z.input<typeof IncidentMappingSchema>;

/**
 * A connection's mapping: each part it leaves out (status, impact, …) keeps the kind's default,
 * so a mapping that only adds groups still maps statuses. A part given, even empty, replaces it.
 */
function mappingWithDefaults(defaults: z.input<typeof IncidentMappingSchema>) {
  return z.preprocess((raw) => {
    const given = raw && typeof raw === "object" ? Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== undefined)) : {};
    return { ...defaults, ...given };
  }, IncidentMappingSchema);
}

export const ServiceNowSettingsSchema = z.object({
  authType: z.enum(["basic", "bearer"]).default("basic"),
  /** The integration user (basic auth); its password is the secret. */
  username: z.string().trim().max(200).default(""),
  table: z
    .string()
    .regex(/^[a-z0-9_]{1,80}$/)
    .default("incident"),
  pageSize: z.number().int().min(10).max(1000).default(200),
  timeZone,
  schedule: ScheduleSchema,
  mapping: mappingWithDefaults(SERVICENOW_DEFAULT_MAPPING),
});

export const JiraSettingsSchema = z.object({
  deployment: z.enum(["cloud", "datacenter"]).default("datacenter"),
  /** Cloud: account email + API token. Data Center: a personal access token (bearer). */
  authType: z.enum(["basic", "bearer"]).default("bearer"),
  email: z.string().trim().max(200).default(""),
  projectKey: z
    .string()
    .trim()
    .regex(/^[A-Z][A-Z0-9_]{0,19}$/, "A Jira project key, e.g. ITSM")
    .default("ITSM"),
  issueTypes: z.array(z.string().trim().min(1).max(60)).max(10).default(["Incident"]),
  /** Custom fields that hold Impact, Urgency, the team and the category (ids differ per site). */
  impactField: z.string().trim().max(60).default("customfield_10004"),
  urgencyField: z.string().trim().max(60).default("customfield_10005"),
  groupField: z.string().trim().max(60).default(""),
  categoryField: z.string().trim().max(60).default(""),
  pageSize: z.number().int().min(10).max(100).default(50),
  timeZone,
  schedule: ScheduleSchema,
  mapping: mappingWithDefaults(JIRA_DEFAULT_MAPPING),
});

export const TeamsSettingsSchema = z.object({
  /** Mention the recipient in the card (needs their email to be their Teams sign-in). */
  mention: z.boolean().default(true),
});

export const GraphSettingsSchema = z.object({
  directoryId: z.string().trim().min(1).max(200).default("common"),
  clientId: z.string().trim().max(100).default(""),
  authorityUrl: z.url().default("https://login.microsoftonline.com"),
  graphUrl: z.url().default("https://graph.microsoft.com"),
  syncTasks: z.boolean().default(true),
  syncCab: z.boolean().default(true),
  /** Only mailboxes in these domains are written to (empty: every member's email). */
  mailboxDomains: z.array(z.string().trim().toLowerCase().min(3).max(200)).max(10).default([]),
  /** A mailbox the connection test reads, to prove the calendar permission. */
  testMailbox: z.string().trim().max(200).default(""),
});

export const SETTINGS_SCHEMAS = {
  servicenow: ServiceNowSettingsSchema,
  jira_sm: JiraSettingsSchema,
  teams_webhook: TeamsSettingsSchema,
  microsoft_graph: GraphSettingsSchema,
} as const;

export type ServiceNowSettings = z.output<typeof ServiceNowSettingsSchema>;
export type JiraSettings = z.output<typeof JiraSettingsSchema>;
export type TeamsSettings = z.output<typeof TeamsSettingsSchema>;
export type GraphSettings = z.output<typeof GraphSettingsSchema>;
export type SettingsOf<K extends IntegrationKind> = z.output<(typeof SETTINGS_SCHEMAS)[K]>;

/** The secret each kind keeps sealed. One string: password, token, client secret or webhook URL. */
export const SecretSchema = z.object({ value: z.string().min(1).max(4000) });
export type IntegrationSecret = z.infer<typeof SecretSchema>;

/** Parses stored settings, filling defaults (settings written by older versions still parse). */
export function parseSettings<K extends IntegrationKind>(kind: K, raw: unknown): SettingsOf<K> {
  return SETTINGS_SCHEMAS[kind].parse(raw ?? {}) as SettingsOf<K>;
}
