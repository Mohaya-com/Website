import { realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Whether the module at `metaUrl` (its `import.meta.url`) is the script Node was started with.
 * Compares resolved file paths rather than URL strings, so it holds on Windows (drive letters,
 * backslashes), through symlinks, and for folders whose names contain spaces or non-ASCII
 * characters.
 */
export function isMainModule(metaUrl: string, entry: string | undefined = process.argv[1]): boolean {
  if (!entry) return false;
  const normalize = (p: string) => {
    let resolved = path.resolve(p);
    try {
      resolved = realpathSync(resolved);
    } catch {
      // A path that doesn't exist (tests) is compared as written.
    }
    return process.platform === "win32" ? resolved.toLowerCase() : resolved;
  };
  return normalize(fileURLToPath(metaUrl)) === normalize(entry);
}
