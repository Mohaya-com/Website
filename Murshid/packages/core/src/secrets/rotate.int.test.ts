import { db, disconnectAll } from "@murshid/db";
import { createTenant, uid } from "@murshid/db/testing";
import { afterAll, describe, expect, it } from "vitest";
import { open, parseKeyRing, seal } from "./index";
import { rotateSecrets } from "./rotate";

/** Key rotation (docs/ops/KEY-ROTATION.md): data keys move to the active key; values survive. */

const k = (n: number) => Buffer.alloc(32, n).toString("base64");
const OLD = parseKeyRing(`old:${k(41)}`, "old");
const BOTH = parseKeyRing(`old:${k(41)},new:${k(42)}`, "new");
const NEW_ONLY = parseKeyRing(`new:${k(42)}`, "new");

afterAll(async () => {
  await disconnectAll();
});

describe("rotateSecrets", () => {
  it("re-wraps every secret under the active key and leaves the value readable without the old key", async () => {
    const tenant = await createTenant("rotate");
    const ids = [uid(), uid()];
    const aad = (id: string) => `integration:${tenant.id}:${id}`;
    await db("owner").integrationConnection.createMany({
      data: [
        { id: ids[0]!, tenantId: tenant.id, kind: "servicenow", name: "SN", secret: seal({ value: "pw-1" }, aad(ids[0]!), OLD), secretKeyId: "old" },
        { id: ids[1]!, tenantId: tenant.id, kind: "teams_webhook", name: "Teams", secret: seal({ value: "https://hook" }, aad(ids[1]!), OLD), secretKeyId: "old" },
      ],
    });

    const first = await rotateSecrets(BOTH);
    expect(first.active).toBe("new");
    const rows = await db("owner").integrationConnection.findMany({ where: { tenantId: tenant.id }, orderBy: { kind: "asc" } });
    expect(rows.map((r) => r.secretKeyId)).toEqual(["new", "new"]);
    expect(open<{ value: string }>(rows.find((r) => r.id === ids[0])!.secret, aad(ids[0]!), NEW_ONLY).value).toBe("pw-1");
    expect(open<{ value: string }>(rows.find((r) => r.id === ids[1])!.secret, aad(ids[1]!), NEW_ONLY).value).toBe("https://hook");

    // Running it again changes nothing for these; the audit log records the reason, not the secret.
    const second = await rotateSecrets(BOTH);
    expect(second.failed.filter((f) => f.tenantId === tenant.id)).toEqual([]);
    const log = await db("owner").auditLog.findMany({ where: { tenantId: tenant.id, entityType: "integration_connection", action: "integration_connection.update" } });
    expect(log).toHaveLength(2);
    const text = JSON.stringify(log, (_k, v: unknown) => (typeof v === "bigint" ? String(v) : v));
    expect(text).not.toContain("pw-1");
    expect(text).toContain("re-wrapped under key new");
  });
});
