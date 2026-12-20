import { describe, expect, it } from "vitest";
import { checkUrl, hostAllowed, IntegrationHttpError, request, zonedStamp, type HttpPolicy } from "./http";
import { adaptiveCardPayload } from "./teams";

const open: HttpPolicy = { allowHttp: false, allowedHosts: [], sleep: async () => {} };

describe("integration HTTP policy", () => {
  it("allows only HTTPS, allowed hosts and no credentials in the URL", () => {
    expect(checkUrl("https://bank.service-now.com", open).host).toBe("bank.service-now.com");
    expect(() => checkUrl("http://bank.service-now.com", open)).toThrow(IntegrationHttpError);
    expect(checkUrl("http://127.0.0.1:4010/sn", { ...open, allowHttp: true }).port).toBe("4010");
    expect(() => checkUrl("https://user:pw@jira.example", open)).toThrow(/credentials/);
    expect(() => checkUrl("not a url", open)).toThrow(/valid URL/);
    expect(hostAllowed("demobank.atlassian.net", [".atlassian.net"])).toBe(true);
    expect(hostAllowed("atlassian.net", [".atlassian.net"])).toBe(true);
    expect(hostAllowed("evil-atlassian.net", [".atlassian.net"])).toBe(false);
    expect(hostAllowed("169.254.169.254", ["servicenow.bank.example"])).toBe(false);
    expect(() => checkUrl("https://169.254.169.254/latest", { ...open, allowedHosts: ["sn.bank.example"] })).toThrow(/INTEGRATIONS_ALLOWED_HOSTS/);
  });

  it("retries 429 and 503, then gives up with a code; never follows redirects", async () => {
    const statuses = [429, 503, 200];
    let calls = 0;
    const fetch = (async () => {
      const status = statuses[calls++]!;
      return new Response(status === 200 ? '{"ok":true}' : "busy", { status, headers: { "retry-after": "0" } });
    }) as typeof globalThis.fetch;
    const res = await request<{ ok: boolean }>("https://x.example/a", {}, { ...open, fetch });
    expect(res.body.ok).toBe(true);
    expect(calls).toBe(3);

    const unauthorized = (async () => new Response("no", { status: 401 })) as typeof globalThis.fetch;
    await expect(request("https://x.example/a", {}, { ...open, fetch: unauthorized })).rejects.toMatchObject({ code: "unauthorized", status: 401 });

    const redirect = (async () => new Response(null, { status: 302, headers: { location: "https://elsewhere.example" } })) as typeof globalThis.fetch;
    await expect(request("https://x.example/a", {}, { ...open, fetch: redirect })).rejects.toMatchObject({ code: "bad_response" });

    let tries = 0;
    const down = (async () => {
      tries++;
      throw new TypeError("fetch failed");
    }) as typeof globalThis.fetch;
    await expect(request("https://x.example/a", { retries: 2 }, { ...open, fetch: down })).rejects.toMatchObject({ code: "unreachable" });
    expect(tries).toBe(3);
  });

  it("writes query dates in the integration user's time zone", () => {
    const d = new Date("2027-03-01T21:30:15Z");
    expect(zonedStamp(d, "UTC", "servicenow")).toBe("2027-03-01 21:30:15");
    expect(zonedStamp(d, "Asia/Riyadh", "servicenow")).toBe("2027-03-02 00:30:15");
    expect(zonedStamp(d, "Asia/Riyadh", "jql")).toBe("2027/03/02 00:30");
  });
});

describe("Teams Adaptive Card", () => {
  it("mentions the recipient, links to Murshid and lays Arabic out right to left", () => {
    const card = adaptiveCardPayload("lama@demobank.example", { title: "مهمة جديدة", text: "أسندت إليك", link: "https://m.example/tasks/1", rtl: true, recipientName: "لمى" }) as {
      attachments: Array<{ content: { rtl: boolean; actions: Array<{ url: string }>; msteams: { entities: Array<{ mentioned: { id: string } }> }; body: Array<{ text: string }> } }>;
    };
    const content = card.attachments[0]!.content;
    expect(content.rtl).toBe(true);
    expect(content.actions[0]!.url).toBe("https://m.example/tasks/1");
    expect(content.msteams.entities[0]!.mentioned.id).toBe("lama@demobank.example");
    expect(content.body[0]!.text).toBe("<at>لمى</at>");
  });
});
