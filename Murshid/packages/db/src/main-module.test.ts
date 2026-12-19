import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { isMainModule } from "./main-module";

describe("isMainModule", () => {
  const script = path.resolve("/tmp/My Projects/مرشد/bootstrap.ts");

  it("recognises the entry script, even in a folder with spaces and Arabic letters", () => {
    expect(isMainModule(pathToFileURL(script).href, script)).toBe(true);
  });

  it("is false for another module or when there is no entry script", () => {
    expect(isMainModule(pathToFileURL(path.resolve("/tmp/other.ts")).href, script)).toBe(false);
    expect(isMainModule(pathToFileURL(script).href, undefined)).toBe(false);
  });
});
