import { db, withTenant } from "@murshid/db";
import { demoIncidents, demoJiraIssues, startIntegrationMocks, type IntegrationMocks } from "@murshid/integrations/mocks";
import { newId, type BenchmarkSegment, type LocalizedText } from "@murshid/shared";
import { setBenchmarkParticipation } from "../benchmarking";
import type { RequestContext } from "../context";
import { AppError } from "../errors";
import { saveConnection, syncNow, testConnection } from "../integrations";
import { ensureBridge, ensureSlaDefaults } from "../itsm";
import { keyRing } from "../secrets";
import { actAs } from "./phase2";

/**
 * Phase 6 demo data:
 * - seven fictional peer banks that take part in the benchmark, with recent ITGF levels. Domain
 *   3.4 has levels from only four of them, so it shows the "fewer than five banks" rule;
 * - Demo Bank taking part, in the medium band (five peers there, so the band comparison works);
 * - Demo Bank's integration connections to the local mock server (`pnpm mock:integrations`):
 *   ServiceNow and Jira switched on with automatic sync off (the demo syncs by hand), Teams and
 *   Outlook switched off, so nothing calls a server that isn't running. When the mock port is
 *   free, the seed starts the mocks itself and leaves a failed and a successful sync in the history.
 */

export interface Phase6Summary {
  peers: number;
  connections: string[];
  imported: number;
}

const SEED_REASON = "seed: fictional demo data";
const ADMIN = "fahad.alqahtani";

/** Fictional banks: no real bank's name, branding or data. */
const PEERS: Array<{ slug: string; name: LocalizedText; segment: BenchmarkSegment; levels: Record<string, number | null> }> = [
  { slug: "peer-bank-a", name: { ar: "بنك نظير وهمي (أ)", en: "Fictional Peer Bank A" }, segment: "medium", levels: { "3.1": 2.6, "3.2": 2.1, "3.3": 2.2, "3.4": 2.0 } },
  { slug: "peer-bank-b", name: { ar: "بنك نظير وهمي (ب)", en: "Fictional Peer Bank B" }, segment: "medium", levels: { "3.1": 1.9, "3.2": 1.6, "3.3": 1.6, "3.4": null } },
  { slug: "peer-bank-c", name: { ar: "بنك نظير وهمي (ج)", en: "Fictional Peer Bank C" }, segment: "medium", levels: { "3.1": 2.9, "3.2": 2.5, "3.3": 2.8, "3.4": 2.6 } },
  { slug: "peer-bank-d", name: { ar: "بنك نظير وهمي (د)", en: "Fictional Peer Bank D" }, segment: "medium", levels: { "3.1": 1.6, "3.2": 1.2, "3.3": 1.4, "3.4": null } },
  { slug: "peer-bank-e", name: { ar: "بنك نظير وهمي (هـ)", en: "Fictional Peer Bank E" }, segment: "medium", levels: { "3.1": 2.4, "3.2": 1.9, "3.3": 1.8, "3.4": 1.8 } },
  { slug: "peer-bank-f", name: { ar: "بنك نظير وهمي (و)", en: "Fictional Peer Bank F" }, segment: "large", levels: { "3.1": 3.2, "3.2": 2.9, "3.3": 3.0, "3.4": 3.0 } },
  { slug: "peer-bank-g", name: { ar: "بنك نظير وهمي (ز)", en: "Fictional Peer Bank G" }, segment: "large", levels: { "3.1": 2.0, "3.2": 2.2, "3.3": 2.5, "3.4": null } },
];

/** Assignment groups in the mock tools → Demo Bank's group codes. */
const GROUP_MAP = {
  "service desk": "AG-SD-L1",
  "network operations": "AG-NETWORK",
  infrastructure: "AG-SERVERS",
  "database administration": "AG-DBA",
  "application support": "AG-CORE-BANKING",
};

export async function seedDemoBankPhase6(input: {
  tenantId: string;
  userIds: Map<string, string>;
  createPeer: (slug: string, name: LocalizedText) => Promise<{ id: string; created: boolean }>;
  log: (message: string) => void;
}): Promise<Phase6Summary> {
  const { tenantId, userIds, log } = input;
  const admin = await actAs(tenantId, userIds.get(ADMIN), ADMIN);
  const summary: Phase6Summary = { peers: 0, connections: [], imported: 0 };

  // ── Benchmark peers ──────────────────────────────────────────────────────
  const itgf = await db("owner").framework.findFirst({
    where: { tenantId: null, code: "SAMA-ITGF", status: "published" },
    orderBy: { createdAt: "desc" },
    include: { domains: { select: { id: true, code: true } } },
  });
  if (itgf) {
    const domains = new Map(itgf.domains.map((d) => [d.code, d.id]));
    const yesterday = new Date(Date.now() - 86_400_000);
    for (const peer of PEERS) {
      const t = await input.createPeer(peer.slug, peer.name);
      if (!t.created) continue;
      const domainLevels = Object.entries(peer.levels).filter((e): e is [string, number] => e[1] != null && domains.has(e[0]));
      const overall = Math.round((domainLevels.reduce((s, [, l]) => s + l, 0) / domainLevels.length) * 10) / 10;
      await withTenant(
        { tenantId: t.id, actorType: "system" },
        async (tx) => {
          await ensureSlaDefaults(tx, t.id);
          await ensureBridge(tx, t.id);
          await tx.benchmarkParticipation.create({ data: { tenantId: t.id, segment: peer.segment } });
          await tx.maturitySnapshot.createMany({
            data: [
              { id: newId(), tenantId: t.id, frameworkId: itgf.id, scope: "framework", scopeId: itgf.id, level: overall, source: "nightly", takenAt: yesterday },
              ...domainLevels.map(([code, level]) => ({
                id: newId(),
                tenantId: t.id,
                frameworkId: itgf.id,
                scope: "domain" as const,
                scopeId: domains.get(code)!,
                level,
                source: "nightly" as const,
                takenAt: yesterday,
              })),
            ],
          });
        },
        { reason: SEED_REASON },
      );
      summary.peers++;
    }
    await setBenchmarkParticipation(admin, { participate: true, segment: "medium" });
  }

  // ── Integration connections (local mocks) ───────────────────────────────
  const secret = process.env.MOCK_INTEGRATIONS_SECRET;
  if (!keyRing() || !secret) {
    log("Skipping integration connections: set SECRETS_KEYRING and MOCK_INTEGRATIONS_SECRET (see .env.example).");
    return summary;
  }
  const port = Number(process.env.MOCK_INTEGRATIONS_PORT ?? 4010);
  const base = `http://127.0.0.1:${port}`;
  const attempt = async (label: string, fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      log(`  ${label}: ${error.message}`);
    }
  };
  const save = (ctx: RequestContext, input: Parameters<typeof saveConnection>[1]) =>
    attempt(input.kind, async () => {
      await saveConnection(ctx, input);
      summary.connections.push(input.kind);
    });
  await save(admin, {
    kind: "servicenow",
    name: "ServiceNow (محاكى للعرض)",
    baseUrl: `${base}/sn`,
    secret,
    settings: {
      authType: "basic",
      username: "murshid.integration",
      table: "incident",
      timeZone: "UTC",
      schedule: { enabled: false, everyMinutes: 15 },
      mapping: { group: GROUP_MAP },
    },
  });
  await save(admin, {
    kind: "jira_sm",
    name: "Jira Service Management (محاكى للعرض)",
    baseUrl: `${base}/jira`,
    secret,
    settings: {
      deployment: "cloud",
      authType: "basic",
      email: "integration@demobank.example",
      projectKey: "ITSM",
      issueTypes: ["Incident"],
      groupField: "customfield_10010",
      timeZone: "UTC",
      schedule: { enabled: false, everyMinutes: 30 },
      mapping: { group: GROUP_MAP },
    },
  });
  await save(admin, { kind: "teams_webhook", name: "Microsoft Teams (محاكى للعرض)", secret: `${base}/teams/demo-channel`, enabled: false, settings: { mention: true } });
  await save(admin, {
    kind: "microsoft_graph",
    name: "تقويم Outlook (محاكى للعرض)",
    secret,
    enabled: false,
    settings: {
      directoryId: "demo-directory",
      clientId: "00000000-0000-4000-8000-00000000c1d0",
      authorityUrl: `${base}/login`,
      graphUrl: `${base}/graph`,
      testMailbox: "fahad.alqahtani@demobank.example",
    },
  });

  // Sync history: a run refused by the server, then a successful import of a few records.
  let mocks: IntegrationMocks;
  try {
    mocks = await startIntegrationMocks({ port, secret });
  } catch {
    log(`  Port ${port} is busy (is pnpm mock:integrations running?); no sync history seeded.`);
    return summary;
  }
  try {
    mocks.servicenow.incidents.push(...demoIncidents(new Date(), 8));
    mocks.jira.issues.push(...demoJiraIssues(new Date(), 4));
    mocks.fail("/sn/", 401, 1);
    await attempt("servicenow sync", () => syncNow(admin, "servicenow"));
    for (const kind of ["servicenow", "jira_sm"] as const) {
      await attempt(`${kind} test`, () => testConnection(admin, kind));
      await attempt(`${kind} sync`, async () => {
        const r = await syncNow(admin, kind);
        summary.imported += r.created;
      });
    }
  } finally {
    await mocks.close();
  }
  return summary;
}
