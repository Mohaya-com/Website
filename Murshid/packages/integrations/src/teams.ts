import { request, type HttpPolicy } from "./http";

/**
 * Microsoft Teams channel (docs/ARCHITECTURE.md §15). A tenant connects a channel through a
 * Teams Workflows webhook ("When a Teams webhook request is received"), and Murshid posts an
 * Adaptive Card there that mentions the recipient. Without a connection the stub only logs what
 * it would send.
 */
export interface TeamsMessage {
  title: string;
  text: string;
  link: string;
  /** Lay the card out right to left (Arabic). */
  rtl?: boolean;
  /** Label of the button that opens Murshid. */
  actionLabel?: string;
  /** Display name for the mention; the email is the id. */
  recipientName?: string;
}

export interface TeamsChannel {
  readonly mode: "stub" | "webhook";
  send(recipientEmail: string, message: TeamsMessage): Promise<{ id: string }>;
}

export function createTeamsStub(log: (entry: Record<string, unknown>, msg: string) => void): TeamsChannel {
  let count = 0;
  return {
    mode: "stub",
    async send(recipientEmail, message) {
      count += 1;
      log({ to: recipientEmail, title: message.title, link: message.link }, "teams stub: message not sent");
      return { id: `teams-stub-${count}` };
    },
  };
}

/** The webhook body: one Adaptive Card (1.5, for right-to-left) mentioning the recipient. */
export function adaptiveCardPayload(recipientEmail: string, message: TeamsMessage): unknown {
  const name = message.recipientName ?? recipientEmail;
  const mention = `<at>${name}</at>`;
  return {
    type: "message",
    attachments: [
      {
        contentType: "application/vnd.microsoft.card.adaptive",
        contentUrl: null,
        content: {
          $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
          type: "AdaptiveCard",
          version: "1.5",
          rtl: message.rtl ?? false,
          body: [
            { type: "TextBlock", text: mention, wrap: true, isSubtle: true },
            { type: "TextBlock", text: message.title, weight: "Bolder", size: "Medium", wrap: true },
            { type: "TextBlock", text: message.text, wrap: true },
          ],
          actions: [{ type: "Action.OpenUrl", title: message.actionLabel ?? "Open in QUPETra", url: message.link }],
          msteams: {
            width: "Full",
            entities: [{ type: "mention", text: mention, mentioned: { id: recipientEmail, name } }],
          },
        },
      },
    ],
  };
}

export function createTeamsWebhookChannel(webhookUrl: string, policy: HttpPolicy): TeamsChannel {
  let count = 0;
  return {
    mode: "webhook",
    async send(recipientEmail, message) {
      await request(webhookUrl, { method: "POST", json: adaptiveCardPayload(recipientEmail, message), retries: 2 }, policy);
      count += 1;
      return { id: `teams-webhook-${Date.now()}-${count}` };
    },
  };
}
