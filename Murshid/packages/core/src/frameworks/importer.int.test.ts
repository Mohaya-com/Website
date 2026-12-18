import { randomUUID } from "node:crypto";
import { db, disconnectAll, withTenant } from "@murshid/db";
import { createTenant } from "@murshid/db/testing";
import { afterAll, describe, expect, it } from "vitest";
import { ConflictError } from "../errors";
import { importFrameworkPack } from "./importer";
import { parsePack } from "./parse";

const code = (prefix = "IT") => `${prefix}-${randomUUID().slice(0, 8).toUpperCase()}`;

function pack(
  fw: string,
  options: { version?: string; title11?: string; withSecond?: boolean; mappings?: string[] } = {},
) {
  const { version = "1.0", title11 = "First", withSecond = true, mappings = [] } = options;
  return parsePack(
    `schema: murshid.framework/v1
code: ${fw}
version: "${version}"
issuer: { en: "Issuer" }
name: { ar: "إطار", en: "Framework" }
maturityModel:
  levels: [{ level: 3, name: { en: "Level 3" } }]
  criteria: [{ level: 3, code: L3-A, text: { en: "Criterion" }, evidence: [policy] }]
domains:
  - code: "1"
    title: { en: "One" }
    controls:
      - code: "1.1"
        title: { en: "${title11}" }
        requirements: [{ code: R1, text: { en: "Requirement" } }]
${withSecond ? '      - { code: "1.2", title: { en: "Second" } }\n' : ""}mappings:
${mappings.map((m) => `  - { from: "${fw}:1.1", to: "${m}", relation: partial }`).join("\n") || "  []"}
`,
    `${fw}.yaml`,
  );
}

const global = { kind: "global" } as const;
const fileName = "test.yaml";

async function countAudit(entityType: string) {
  return db("owner").auditLog.count({ where: { tenantId: null, entityType } });
}

describe("framework pack importer", () => {
  it("creates a global framework that every tenant can read but not change", async () => {
    const fw = code();
    const result = await importFrameworkPack(pack(fw), { scope: global, fileName });
    expect(result.mode).toBe("create");
    expect(result.diff.added.filter((d) => d.kind === "control").map((d) => d.key)).toEqual(["1.1", "1.2"]);

    const [a, b] = [await createTenant("fw-a"), await createTenant("fw-b")];
    for (const t of [a, b]) {
      const seen = await withTenant({ tenantId: t.id }, (tx) =>
        tx.control.count({ where: { framework: { code: fw } } }),
      );
      expect(seen).toBe(2);
    }
    const changed = await withTenant({ tenantId: a.id }, (tx) =>
      tx.control.updateMany({ where: { framework: { code: fw } }, data: { titleStatus: "official" } }),
    );
    expect(changed.count).toBe(0);

    const audit = await db("owner").auditLog.findFirstOrThrow({
      where: { tenantId: null, entityType: "framework", entityId: result.frameworkId },
    });
    expect(audit.actorType).toBe("platform");
    expect(audit.reason).toBe(`framework import: ${fileName}`);
  });

  it("is idempotent: re-importing the same content changes nothing", async () => {
    const fw = code();
    await importFrameworkPack(pack(fw), { scope: global, fileName });
    const before = await countAudit("control");
    const again = await importFrameworkPack(pack(fw), { scope: global, fileName });
    expect(again.mode).toBe("unchanged");
    expect(await countAudit("control")).toBe(before);
    expect(await db("owner").framework.count({ where: { code: fw } })).toBe(1);
  });

  it("updates text in place for the same version and records the diff", async () => {
    const fw = code();
    const first = await importFrameworkPack(pack(fw), { scope: global, fileName });
    const updated = await importFrameworkPack(pack(fw, { title11: "First (official)" }), {
      scope: global,
      fileName,
    });
    expect(updated.mode).toBe("update");
    expect(updated.frameworkId).toBe(first.frameworkId);
    expect(updated.diff.changed).toEqual([{ kind: "control", key: "1.1", fields: ["title"] }]);
    const control = await db("owner").control.findFirstOrThrow({
      where: { frameworkId: first.frameworkId!, code: "1.1" },
    });
    expect(control.title).toEqual({ ar: "", en: "First (official)" });
    const imports = await db("owner").frameworkImport.findMany({
      where: { code: fw },
      orderBy: { createdAt: "asc" },
    });
    expect(imports.map((i) => (i.diff as { mode: string }).mode)).toEqual(["create", "update"]);
  });

  it("refuses to remove controls in place", async () => {
    const fw = code();
    await importFrameworkPack(pack(fw), { scope: global, fileName });
    await expect(
      importFrameworkPack(pack(fw, { withSecond: false }), { scope: global, fileName }),
    ).rejects.toThrow(ConflictError);
    expect(await db("owner").control.count({ where: { framework: { code: fw } } })).toBe(2);
  });

  it("does not write anything on a dry run", async () => {
    const fw = code();
    const result = await importFrameworkPack(pack(fw), { scope: global, fileName, dryRun: true });
    expect(result).toMatchObject({ mode: "create", dryRun: true, frameworkId: null });
    expect(await db("owner").framework.count({ where: { code: fw } })).toBe(0);
    expect(await db("owner").frameworkImport.count({ where: { code: fw } })).toBe(0);
  });

  it("imports a new version that supersedes and retires the previous one", async () => {
    const fw = code();
    const v1 = await importFrameworkPack(pack(fw), { scope: global, fileName });
    const v2 = await importFrameworkPack(pack(fw, { version: "2.0", withSecond: false }), {
      scope: global,
      fileName,
    });
    expect(v2.mode).toBe("new_version");
    expect(v2.baseVersion).toBe("1.0");
    expect(v2.diff.removed).toEqual([{ kind: "control", key: "1.2" }]);
    const rows = await db("owner").framework.findMany({ where: { code: fw }, orderBy: { createdAt: "asc" } });
    expect(rows.map((r) => [r.version, r.status])).toEqual([
      ["1.0", "retired"],
      ["2.0", "published"],
    ]);
    expect(rows[1]!.supersedesId).toBe(v1.frameworkId);
  });

  it("keeps mappings to unloaded frameworks pending and links them when the target arrives", async () => {
    const source = code("SRC");
    const target = code("TGT");
    const first = await importFrameworkPack(pack(source, { mappings: [`${target}:1.2`] }), {
      scope: global,
      fileName,
    });
    expect(first.pendingMappings).toEqual([`${target}:1.2`]);
    const mapping = () => db("owner").controlMapping.findFirstOrThrow({ where: { toRef: `${target}:1.2` } });
    expect((await mapping()).toControlId).toBeNull();

    const t1 = await importFrameworkPack(pack(target), { scope: global, fileName });
    const c12v1 = await db("owner").control.findFirstOrThrow({
      where: { frameworkId: t1.frameworkId!, code: "1.2" },
    });
    expect((await mapping()).toControlId).toBe(c12v1.id);

    // A new target version without 1.2 makes the mapping pending again.
    await importFrameworkPack(pack(target, { version: "2.0", withSecond: false }), {
      scope: global,
      fileName,
    });
    expect((await mapping()).toControlId).toBeNull();
  });

  it("keeps tenant packs inside their tenant", async () => {
    const fw = code("TEN");
    const [a, b] = [await createTenant("pack-a"), await createTenant("pack-b")];
    const result = await importFrameworkPack(pack(fw), {
      scope: { kind: "tenant", tenantId: a.id },
      fileName,
    });
    expect(result.mode).toBe("create");
    const seenA = await withTenant({ tenantId: a.id }, (tx) => tx.framework.count({ where: { code: fw } }));
    const seenB = await withTenant({ tenantId: b.id }, (tx) => tx.framework.count({ where: { code: fw } }));
    expect([seenA, seenB]).toEqual([1, 0]);
    const audit = await db("owner").auditLog.count({ where: { tenantId: a.id, entityType: "control" } });
    expect(audit).toBe(2);
  });
});

afterAll(async () => {
  await disconnectAll();
});
