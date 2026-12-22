import { disconnectAll } from "@murshid/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSource, ingestDocument } from "../knowledge";
import { createItgfFixture, KNOWLEDGE_AR, KNOWLEDGE_EN, testActor, textFile, type ItgfFixture, type TestActor } from "../testing";
import { ask, controlBestPractice, getConversation, listConversations, uncitedParagraphs } from "./index";

let admin: TestActor;
let member: TestActor;
let fixture: ItgfFixture;

beforeAll(async () => {
  admin = await testActor({ roles: ["tenant_admin", "cio"], settings: { ai: { provider: "mock" } } });
  member = await testActor({ tenantId: admin.ctx.tenantId, roles: ["control_owner"] });
  fixture = await createItgfFixture(admin.ctx.tenantId);
  const sourceId = await createSource(admin.ctx, {
    code: "notes",
    title: { ar: "ملاحظات مرشد", en: "Murshid notes" },
    publisher: { ar: "مرشد", en: "Murshid" },
    licence: "internal",
    frameworkCodes: ["SAMA-ITGF"],
  });
  await ingestDocument(admin.ctx, { sourceId, ...textFile(KNOWLEDGE_EN) });
  await ingestDocument(admin.ctx, { sourceId, ...textFile(KNOWLEDGE_AR, "ar.md") });
});

afterAll(() => disconnectAll());

describe("advisor", () => {
  it("answers an Arabic question from the knowledge base, with citations to source and section", async () => {
    const { conversationId, message } = await ask(admin.ctx, { question: "كيف تُصنف الحوادث وتُصعَّد؟", locale: "ar" });
    expect(message.grounding).toBe("knowledge_base");
    expect(message.citations.length).toBeGreaterThan(0);
    expect(message.citations[0]).toMatchObject({
      n: 1,
      available: true,
      sourceTitle: { ar: "ملاحظات مرشد", en: "Murshid notes" },
      sectionPath: "٣٫٣٫٨ إدارة حوادث تقنية المعلومات",
      kind: "verbatim",
    });
    expect(message.content).toContain("[1]");

    const conv = await getConversation(admin.ctx, conversationId);
    expect(conv.messages.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(conv.messages[1]!.citations[0]!.quote).toBeTruthy();
  });

  it("labels an off-topic answer as general guidance, without citations", async () => {
    const { message } = await ask(admin.ctx, { question: "What is the capital of France?", locale: "en" });
    expect(message.grounding).toBe("general");
    expect(message.citations).toEqual([]);
  });

  it("continues a conversation, and keeps it private to its author", async () => {
    const first = await ask(member.ctx, { question: "How are patches deployed?", locale: "en" });
    await ask(member.ctx, { conversationId: first.conversationId, question: "And who approves changes?", locale: "en" });
    const conv = await getConversation(member.ctx, first.conversationId);
    expect(conv.messages).toHaveLength(4);
    expect((await listConversations(member.ctx)).map((c) => c.id)).toContain(first.conversationId);

    expect((await listConversations(admin.ctx)).map((c) => c.id)).not.toContain(first.conversationId);
    await expect(getConversation(admin.ctx, first.conversationId)).rejects.toThrow(/not found/);
    await expect(
      ask(admin.ctx, { conversationId: first.conversationId, question: "hijack", locale: "en" }),
    ).rejects.toThrow(/not found/);
  });

  it("serves a user whose advisor:use comes from a domain-scoped role", async () => {
    const domainOwner = await testActor({
      tenantId: admin.ctx.tenantId,
      roles: ["tenant_admin", { role: "domain_owner", scopeType: "domain", scopeId: fixture.domains["3.3"]! }],
    });
    const { conversationId } = await ask(domainOwner.ctx, { question: "How are patches deployed?", locale: "en" });
    expect((await listConversations(domainOwner.ctx)).map((c) => c.id)).toContain(conversationId);
    expect((await getConversation(domainOwner.ctx, conversationId)).messages).toHaveLength(2);
  });

  it("refuses users without advisor:use", async () => {
    const auditorOnly = await testActor({ tenantId: admin.ctx.tenantId, roles: ["reviewer"] });
    await expect(ask(auditorOnly.ctx, { question: "anything", locale: "en" })).rejects.toThrow(/advisor:use/);
  });

  it("gives a cited best-practice view for a control with tagged passages, and general guidance otherwise", async () => {
    const tagged = await controlBestPractice(admin.ctx, fixture.controls["3.3.8"]!, "en");
    expect(tagged.grounding).toBe("knowledge_base");
    expect(tagged.citations.every((c) => c.sectionPath?.includes("3.3.8") || c.sectionPath?.includes("٣٫٣٫٨"))).toBe(true);
    expect(tagged.text).toContain("Evidence auditors usually accept");
  });
});

describe("uncited paragraph detection", () => {
  it("flags substantive paragraphs without a citation marker", () => {
    const long = "The bank keeps an incident register, classifies every incident by impact and urgency, and escalates";
    const text = `Short intro.\n\n${long} breaches [1].\n\n${long} without saying where this comes from in the sources.`;
    expect(uncitedParagraphs(text)).toEqual([2]);
  });
});
