/**
 * Microsoft Teams channel (docs/ARCHITECTURE.md §15). Phase 3 ships a stub that records what it
 * would send; the real adapter (incoming webhook or Graph) arrives in Phase 6 behind the same
 * interface.
 */
export interface TeamsMessage {
  title: string;
  text: string;
  link: string;
}

export interface TeamsChannel {
  readonly mode: "stub";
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
