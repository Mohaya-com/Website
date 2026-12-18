import { createHash } from "node:crypto";
import { isMap, isSeq, LineCounter, parseDocument, type Node } from "yaml";
import { FrameworkPackSchema, type FrameworkPack } from "./schema";
import { normalizePack, stableStringify } from "./normalize";

export interface PackIssue {
  /** Dotted path into the pack, e.g. domains[2].controls[0].code */
  path: string;
  message: string;
  line?: number;
  column?: number;
}

export class PackValidationError extends Error {
  readonly fileName: string;
  readonly issues: PackIssue[];
  constructor(fileName: string, issues: PackIssue[]) {
    super(`${fileName}: ${issues.length} problem(s)\n${issues.map((i) => `  ${formatIssue(i)}`).join("\n")}`);
    this.name = "PackValidationError";
    this.fileName = fileName;
    this.issues = issues;
  }
}

export function formatIssue(issue: PackIssue): string {
  const where = issue.line ? `line ${issue.line}${issue.column ? `:${issue.column}` : ""}` : "file";
  return `${where} ${issue.path ? `(${issue.path}) ` : ""}${issue.message}`;
}

function formatPath(path: readonly PropertyKey[]): string {
  return path.reduce<string>(
    (out, key) => (typeof key === "number" ? `${out}[${key}]` : out ? `${out}.${String(key)}` : String(key)),
    "",
  );
}

export interface ParsedPack {
  pack: FrameworkPack;
  /** SHA-256 of the normalized content: comments, key order and formatting do not change it. */
  hash: string;
}

export const MAX_PACK_BYTES = 5 * 1024 * 1024;

/** Parses a YAML or JSON pack. Throws PackValidationError with line numbers. */
export function parsePack(text: string, fileName = "pack.yaml"): ParsedPack {
  if (Buffer.byteLength(text, "utf8") > MAX_PACK_BYTES) {
    throw new PackValidationError(fileName, [{ path: "", message: "file is larger than 5 MB" }]);
  }
  const lineCounter = new LineCounter();
  const doc = parseDocument(text, { lineCounter, uniqueKeys: true });
  if (doc.errors.length > 0) {
    throw new PackValidationError(
      fileName,
      doc.errors.map((e) => ({
        path: "",
        message: e.message.split("\n")[0]!,
        line: e.linePos?.[0]?.line,
        column: e.linePos?.[0]?.col,
      })),
    );
  }
  const result = FrameworkPackSchema.safeParse(doc.toJS({ maxAliasCount: 100 }));
  if (!result.success) {
    const issues = result.error.issues.map((issue) => {
      const pos = locate(doc.contents as Node | null, issue.path, lineCounter);
      return { path: formatPath(issue.path), message: issue.message, ...pos };
    });
    throw new PackValidationError(fileName, issues);
  }
  return { pack: result.data, hash: hashPack(result.data) };
}

export function hashPack(pack: FrameworkPack): string {
  return createHash("sha256")
    .update(stableStringify(normalizePack(pack)))
    .digest("hex");
}

/** Finds the deepest YAML node on the path and returns its position. */
function locate(
  root: Node | null,
  path: readonly PropertyKey[],
  lc: LineCounter,
): { line?: number; column?: number } {
  let node: Node | null = root;
  let found: Node | null = root;
  for (const key of path) {
    if (isMap(node)) {
      const pair = node.items.find((p) => (p.key as { value?: unknown } | null)?.value === key);
      if (!pair) break;
      found = (pair.key as Node | null) ?? found;
      node = (pair.value as Node | null) ?? null;
      if (node) found = node;
    } else if (isSeq(node) && typeof key === "number") {
      node = (node.items[key] as Node | undefined) ?? null;
      if (!node) break;
      found = node;
    } else break;
  }
  const offset = found?.range?.[0];
  if (offset === undefined) return {};
  const { line, col } = lc.linePos(offset);
  return { line, column: col };
}
