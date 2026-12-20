import { disconnectAll } from "@murshid/db";
import { rotateSecrets } from "./rotate";

/** `pnpm secrets:rotate`: re-wraps every integration secret under SECRETS_ACTIVE_KEY. */
rotateSecrets()
  .then(async (r) => {
    console.log(`Active key: ${r.active}. Re-wrapped ${r.rewrapped} secrets; ${r.current} were already current.`);
    for (const f of r.failed) console.error(`  connection ${f.connectionId} (tenant ${f.tenantId}): ${f.error}`);
    const left = Object.entries(r.remaining);
    if (left.length) console.log(`Still under other keys: ${left.map(([k, n]) => `${k} (${n})`).join(", ")}. Run again, or check for errors above.`);
    else console.log("No secret uses another key: the old key can be removed from SECRETS_KEYRING.");
    await disconnectAll();
    if (r.failed.length) process.exit(1);
  })
  .catch(async (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    await disconnectAll().catch(() => {});
    process.exit(1);
  });
