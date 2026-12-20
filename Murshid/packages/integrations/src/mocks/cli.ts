import { loadDemoData } from "./demo-data";
import { startIntegrationMocks } from "./server";

/**
 * `pnpm mock:integrations`: local ServiceNow, Jira, Graph and Teams stand-ins with fictional
 * records, for the Phase 6 demo. Development only.
 */
const secret = process.env.MOCK_INTEGRATIONS_SECRET;
if (!secret) {
  console.error("Set MOCK_INTEGRATIONS_SECRET in .env (see .env.example).");
  process.exit(1);
}
const port = Number(process.env.MOCK_INTEGRATIONS_PORT ?? 4010);
const mocks = await startIntegrationMocks({ port, secret });
loadDemoData(mocks);
console.log(`Integration mocks on ${mocks.url}`);
console.log(`  ServiceNow  ${mocks.url}/sn      user ${mocks.credentials.username}`);
console.log(`  Jira        ${mocks.url}/jira    integration@demobank.example (Cloud) or a bearer token`);
console.log(`  Graph       ${mocks.url}/graph   authority ${mocks.url}/login, client ${mocks.credentials.clientId}`);
console.log(`  Teams       ${mocks.url}/teams/<any id>`);
setInterval(() => {
  const n = mocks.graph.events.size;
  if (n || mocks.teams.posts.length) console.log(`  calendar events: ${n}, Teams posts: ${mocks.teams.posts.length}`);
}, 60_000).unref();
process.on("SIGINT", () => void mocks.close().then(() => process.exit(0)));
