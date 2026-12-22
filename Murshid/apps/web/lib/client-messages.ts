// The message namespaces client components read. The root layout passes only these to
// NextIntlClientProvider: the whole catalogue is about 120 KB of JSON, and the provider would
// otherwise serialize it into every page twice (HTML and RSC payload). Server components read
// messages on the server and need nothing here. lib/client-messages.test.ts walks the client
// module graph and fails if a client component uses a namespace this list leaves out.
export const CLIENT_MESSAGE_NAMESPACES = [
  "admin.ai",
  "admin.frameworks",
  "admin.integrations",
  "admin.scim",
  "admin.sso",
  "admin.users",
  "advisor",
  "ai",
  "approvals",
  "assessments",
  "auth",
  "benchmark",
  "common",
  "evidence",
  "knowledge",
  "maturity",
  "nav",
  "notificationSettings",
  "platform",
  "roadmaps",
  "roadmapTasks",
  "setup",
  "tasks",
] as const;

type Messages = Record<string, unknown>;

/** The part of the catalogue named by CLIENT_MESSAGE_NAMESPACES (dotted paths keep their nesting). */
export function pickClientMessages(messages: Messages): Messages {
  const picked: Messages = {};
  for (const namespace of CLIENT_MESSAGE_NAMESPACES) {
    const keys = namespace.split(".");
    let from: unknown = messages;
    let to = picked;
    keys.forEach((key, i) => {
      from = (from as Messages | undefined)?.[key];
      if (from === undefined) return;
      if (i === keys.length - 1) to[key] = from;
      else to = (to[key] ??= {}) as Messages;
    });
  }
  return picked;
}
