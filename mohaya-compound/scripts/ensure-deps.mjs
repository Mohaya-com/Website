// Cloudflare Workers Builds sees the repo-root pnpm workspace and runs `pnpm install` there, which does not
// install this app (it is not a workspace member). When this folder's own npm install is missing, run it here
// so `npm run build` works the same in CI, in Cloudflare and locally.
import { existsSync } from "node:fs";
import { execSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
if (!existsSync(join(root, "node_modules", ".package-lock.json"))) {
  console.log("node_modules missing for mohaya-compound: running npm ci");
  execSync("npm ci --no-audit --no-fund", { cwd: root, stdio: "inherit" });
}
