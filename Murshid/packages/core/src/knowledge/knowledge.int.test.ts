import { db, disconnectAll, withTenant } from "@murshid/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { toDbContext } from "../context";
import { createItgfFixture, KNOWLEDGE_AR, KNOWLEDGE_EN, testActor, textFile, type TestActor } from "../testing";
import {
  confirmDocumentTags,
  createSource,
  getDocument,
  ingestDocument,
  listSources,
  retrieve,
  setChunkTags,
  updateSourceLicence,
} from "./index";

const ENGLISH = KNOWLEDGE_EN;
const ARABIC = KNOWLEDGE_AR;
const file = textFile;

let admin: TestActor;

const search = (text: string, extra: Parameters<typeof retrieve>[1] extends infer Q ? Partial<Q> : never = {}) =>
  withTenant(toDbContext(admin.ctx), (tx) => retrieve(tx, { text, ...extra }));

beforeAll(async () => {
  admin = await testActor({ roles: ["tenant_admin"], settings: { ai: { provider: "mock" } } });
  await createItgfFixture(admin.ctx.tenantId);
  const sourceId = await createSource(admin.ctx, {
    code: "demo-notes",
    title: { ar: "ملاحظات", en: "Demo notes" },
    publisher: { ar: "مرشد", en: "Murshid" },
    licence: "internal",
    frameworkCodes: ["SAMA-ITGF"],
  });
  const en = await ingestDocument(admin.ctx, { sourceId, title: "Notes (EN)", ...file(ENGLISH) });
  const ar = await ingestDocument(admin.ctx, { sourceId, title: "ملاحظات", ...file(ARABIC, "ar.md") });
  expect([en.status, ar.status]).toEqual(["ready", "ready"]);
});

afterAll(() => disconnectAll());

describe("ingestion", () => {
  it("stores one chunk per clause with its section path, language and rule tags", async () => {
    const sources = await listSources(admin.ctx);
    const source = sources.find((s) => s.code === "demo-notes")!;
    expect(source).toMatchObject({ scope: "tenant", documentCount: 2, chunkCount: 6 });
    const chunks = await db("owner").knowledgeChunk.findMany({ where: { sourceId: source.id }, orderBy: [{ language: "asc" }, { ordinal: "asc" }] });
    expect(chunks.map((c) => [c.language, c.controlKeys])).toEqual([
      ["ar", ["SAMA-ITGF:3.3.8"]],
      ["ar", ["SAMA-ITGF:3.4.9"]],
      ["en", ["SAMA-ITGF:3.3.8"]],
      ["en", ["SAMA-ITGF:3.3.9"]],
      ["en", ["SAMA-ITGF:3.4.9"]],
      ["en", ["SAMA-ITGF:3.4.1"]],
    ]);
    expect(chunks.find((c) => c.controlKeys[0] === "SAMA-ITGF:3.3.9")?.sectionPath).toBe(
      "Murshid demo notes › 3.3 IT Operations Management › 3.3.9 Problem Management",
    );
    expect(chunks.every((c) => c.tagStatus === "suggested" && c.kind === "verbatim")).toBe(true);
    const [{ n }] = await db("owner").$queryRaw<[{ n: number }]>`
      SELECT count(*)::int AS n FROM app.knowledge_chunk WHERE source_id = ${source.id}::uuid AND embedding IS NOT NULL AND tsv IS NOT NULL`;
    expect(n).toBe(6);
  });

  it("refuses the same file twice and records unreadable files as failed", async () => {
    const source = (await listSources(admin.ctx)).find((s) => s.code === "demo-notes")!;
    await expect(ingestDocument(admin.ctx, { sourceId: source.id, ...file(ENGLISH) })).rejects.toThrow(/already/);
    const empty = await ingestDocument(admin.ctx, { sourceId: source.id, ...file("\n\n   \n", "blank.md") });
    expect(empty).toMatchObject({ status: "failed" });
    expect(empty.error).toMatch(/No text/);
  });

  it("lets an admin correct and confirm tags, rejecting unknown controls", async () => {
    const chunk = await db("owner").knowledgeChunk.findFirstOrThrow({
      where: { tenantId: admin.ctx.tenantId, controlKeys: { has: "SAMA-ITGF:3.4.1" } },
    });
    await expect(setChunkTags(admin.ctx, chunk.id, ["SAMA-ITGF:9.9.9"])).rejects.toThrow(/Unknown controls/);
    await setChunkTags(admin.ctx, chunk.id, ["SAMA-ITGF:3.4.1", "SAMA-ITGF:3.4.9"]);
    const { chunks } = await getDocument(admin.ctx, chunk.documentId);
    expect(chunks.find((c) => c.id === chunk.id)).toMatchObject({
      controlKeys: ["SAMA-ITGF:3.4.1", "SAMA-ITGF:3.4.9"],
      tagStatus: "confirmed",
    });
    expect(await confirmDocumentTags(admin.ctx, chunk.documentId)).toBe(3);
  });
});

describe("hybrid retrieval", () => {
  it.each([
    ["How should incidents be classified and escalated?", "3.3.8 IT Incident Management"],
    ["patch deployment timelines", "3.4.9 Patch Management"],
    ["root cause of recurring incidents", "3.3.9 Problem Management"],
    ["who approves changes to production?", "3.4.1 Change approval"],
    ["كيف تُصنف الحوادث وتُصعَّد؟", "٣٫٣٫٨ إدارة حوادث تقنية المعلومات"],
    ["اختبار التحديثات الأمنية قبل النشر", "٣٫٤٫٩ إدارة التحديثات"],
  ])("ranks the right clause first for %s", async (question, heading) => {
    const results = await search(question);
    expect(results[0]?.heading).toBe(heading);
  });

  it.each(["What is the capital of France?", "ما هو أفضل مطعم في الرياض؟", "Tell me a joke about cats"])(
    "returns nothing relevant for an off-topic question: %s",
    async (question) => {
      expect(await search(question)).toEqual([]);
    },
  );

  it("filters by control and boosts tagged chunks", async () => {
    const onlyPatch = await search("incidents and patches", { requireControlKeys: ["SAMA-ITGF:3.4.9"] });
    expect(onlyPatch.length).toBeGreaterThan(0);
    expect(onlyPatch.every((c) => c.controlKeys.includes("SAMA-ITGF:3.4.9"))).toBe(true);
    const boosted = await search("incidents and patches", { boostControlKeys: ["SAMA-ITGF:3.4.9"] });
    expect(boosted[0]?.controlKeys).toContain("SAMA-ITGF:3.4.9");
  });

  it("never returns another tenant's chunks", async () => {
    const other = await testActor({ roles: ["tenant_admin"] });
    const results = await withTenant(toDbContext(other.ctx), (tx) =>
      retrieve(tx, { text: "How should incidents be classified and escalated?" }),
    );
    expect(results).toEqual([]);
  });
});

describe("licence gate", () => {
  it("stores only summaries for a summary_only source, and none of the original wording", async () => {
    const sourceId = await createSource(admin.ctx, {
      code: "licensed-standard",
      title: { ar: "", en: "Licensed standard" },
      licence: "summary_only",
      frameworkCodes: ["SAMA-ITGF"],
    });
    const result = await ingestDocument(admin.ctx, { sourceId, ...file(ENGLISH, "standard.md") });
    expect(result.status).toBe("ready");
    const chunks = await db("owner").knowledgeChunk.findMany({ where: { sourceId } });
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks.every((c) => c.kind === "summary")).toBe(true);
    for (const sentence of ["classified by impact and urgency", "tested in a staging environment"])
      expect(chunks.some((c) => c.content.includes(sentence))).toBe(false);
    // Tags still come from the original clause numbers.
    expect(chunks.flatMap((c) => c.controlKeys)).toContain("SAMA-ITGF:3.3.8");
    // Summaries are retrievable like any chunk, and marked as summaries.
    const results = await search("incident escalation impact urgency", { sourceIds: [sourceId] });
    expect(results.every((r) => r.kind === "summary")).toBe(true);

    await expect(updateSourceLicence(admin.ctx, sourceId, "licensed")).resolves.toBeUndefined();
    const fullText = (await listSources(admin.ctx)).find((s) => s.code === "demo-notes")!;
    await expect(updateSourceLicence(admin.ctx, fullText.id, "summary_only")).rejects.toThrow(/summaries/);
  });

  it("refuses a summary_only upload while AI is off", async () => {
    const noAi = await testActor({ roles: ["tenant_admin"] });
    const sourceId = await createSource(noAi.ctx, {
      code: "no-ai-source",
      title: { ar: "", en: "No AI" },
      licence: "summary_only",
    });
    const result = await ingestDocument(noAi.ctx, { sourceId, ...file(ENGLISH) });
    expect(result.status).toBe("failed");
    expect(result.error).toMatch(/AI provider/);
    expect(await db("owner").knowledgeChunk.count({ where: { sourceId } })).toBe(0);
  });
});
