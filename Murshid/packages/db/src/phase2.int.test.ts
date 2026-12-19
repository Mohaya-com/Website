import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { disconnectAll } from "./client";
import { withTenant } from "./tenant";
import { createMembership, createTenant, createUser, uid } from "./testing";

afterAll(() => disconnectAll());

let tenant: { id: string };
let alice: { id: string };
let bob: { id: string };
let aliceMember: string;

beforeAll(async () => {
  tenant = await createTenant("p2");
  alice = await createUser("alice");
  bob = await createUser("bob");
  aliceMember = await createMembership(tenant.id, alice.id);
  await createMembership(tenant.id, bob.id);
});

async function source(licence: "public" | "summary_only") {
  const sourceId = uid();
  const documentId = uid();
  await withTenant({ tenantId: tenant.id }, async (tx) => {
    await tx.referenceSource.create({
      data: { id: sourceId, tenantId: tenant.id, code: `SRC-${sourceId.slice(-6)}`, title: { ar: "م", en: "S" }, licence },
    });
    await tx.sourceDocument.create({
      data: {
        id: documentId,
        tenantId: tenant.id,
        sourceId,
        title: "Doc",
        fileName: "doc.txt",
        mimeType: "text/plain",
        language: "en",
        sha256: sourceId,
        sizeBytes: 10,
      },
    });
  });
  return { sourceId, documentId };
}

const chunk = (s: { sourceId: string; documentId: string }, kind: "verbatim" | "summary", text: string) => ({
  id: uid(),
  tenantId: tenant.id,
  sourceId: s.sourceId,
  documentId: s.documentId,
  ordinal: Math.floor(Math.random() * 1e6),
  sectionPath: "1",
  content: text,
  kind,
  language: "en",
  tokenCount: 3,
  searchText: text,
});

describe("knowledge chunks", () => {
  it("fills the full-text vector from the search text in Arabic and English", async () => {
    const s = await source("public");
    const c = chunk(s, "verbatim", "change management approvals إدارة التغيير");
    await withTenant({ tenantId: tenant.id }, (tx) => tx.knowledgeChunk.create({ data: c }));
    const rows = await withTenant({ tenantId: tenant.id }, (tx) =>
      tx.$queryRaw<Array<{ hit_en: boolean; hit_ar: boolean }>>`
        SELECT tsv @@ websearch_to_tsquery('english', 'approval') AS hit_en,
               tsv @@ websearch_to_tsquery('arabic', 'التغيير') AS hit_ar
          FROM app.knowledge_chunk WHERE id = ${c.id}::uuid`,
    );
    expect(rows[0]).toEqual({ hit_en: true, hit_ar: true });
  });

  it("refuses verbatim text from a summary_only source", async () => {
    const s = await source("summary_only");
    await expect(
      withTenant({ tenantId: tenant.id }, (tx) => tx.knowledgeChunk.create({ data: chunk(s, "verbatim", "copied text") })),
    ).rejects.toThrow(/summary_only/);
    await withTenant({ tenantId: tenant.id }, (tx) =>
      tx.knowledgeChunk.create({ data: chunk(s, "summary", "our own summary") }),
    );
  });

  it("will not mark a source summary_only while it holds verbatim chunks", async () => {
    const s = await source("public");
    await withTenant({ tenantId: tenant.id }, (tx) => tx.knowledgeChunk.create({ data: chunk(s, "verbatim", "text") }));
    await expect(
      withTenant({ tenantId: tenant.id }, (tx) =>
        tx.referenceSource.update({ where: { id: s.sourceId }, data: { licence: "summary_only" } }),
      ),
    ).rejects.toThrow(/verbatim/);
  });
});

describe("advisor conversations", () => {
  it("are visible only to the person who holds them", async () => {
    const id = uid();
    await withTenant({ tenantId: tenant.id, userId: alice.id }, async (tx) => {
      await tx.advisorConversation.create({ data: { id, tenantId: tenant.id, membershipId: aliceMember, title: "Q" } });
      await tx.advisorMessage.create({
        data: { id: uid(), tenantId: tenant.id, conversationId: id, role: "user", content: "hello" },
      });
    });
    const asAlice = await withTenant({ tenantId: tenant.id, userId: alice.id }, (tx) =>
      tx.advisorMessage.count({ where: { conversationId: id } }),
    );
    const asBob = await withTenant({ tenantId: tenant.id, userId: bob.id }, async (tx) => ({
      conversations: await tx.advisorConversation.count({ where: { id } }),
      messages: await tx.advisorMessage.count({ where: { conversationId: id } }),
    }));
    expect(asAlice).toBe(1);
    expect(asBob).toEqual({ conversations: 0, messages: 0 });
    // Bob cannot write into Alice's conversation either.
    await expect(
      withTenant({ tenantId: tenant.id, userId: bob.id }, (tx) =>
        tx.advisorMessage.create({
          data: { id: uid(), tenantId: tenant.id, conversationId: id, role: "user", content: "intrusion" },
        }),
      ),
    ).rejects.toThrow();
  });
});

describe("append-only records", () => {
  it("lets the app role record a human decision on an AI interaction but not rewrite its output", async () => {
    const id = uid();
    const base = {
      id,
      tenantId: tenant.id,
      feature: "test",
      provider: "mock",
      model: "mock",
      promptId: "p",
      promptVersion: 1,
      inputHash: "h",
      latencyMs: 1,
      outcome: "ok" as const,
      output: { level: 2 },
    };
    await withTenant({ tenantId: tenant.id }, (tx) => tx.aiInteraction.create({ data: base }));
    await withTenant({ tenantId: tenant.id }, (tx) =>
      tx.aiInteraction.update({ where: { id }, data: { humanDecision: "accepted", decidedAt: new Date() } }),
    );
    await expect(
      withTenant({ tenantId: tenant.id }, (tx) => tx.aiInteraction.update({ where: { id }, data: { output: { level: 5 } } })),
    ).rejects.toThrow(/permission denied/);
    await expect(
      withTenant({ tenantId: tenant.id }, (tx) => tx.aiInteraction.delete({ where: { id } })),
    ).rejects.toThrow(/permission denied/);
  });
});
