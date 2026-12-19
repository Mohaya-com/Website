import { describe, expect, it } from "vitest";
import { initialsOf } from "./initials";

describe("initialsOf", () => {
  it("skips the Arabic definite article and keeps the letters apart", () => {
    expect(initialsOf("لمى السبيعي")).toBe("ل\u200cس");
    expect(initialsOf("عبدالله الحربي")).toBe("ع\u200cح");
  });

  it("keeps short words that only look like the article", () => {
    expect(initialsOf("آل سعود")).toBe("آ\u200cس");
    expect(initialsOf("الف")).toBe("ا");
  });

  it("takes Latin initials and tolerates extra spaces", () => {
    expect(initialsOf("  Layla   Consultant ")).toBe("L\u200cC");
    expect(initialsOf("")).toBe("");
  });
});
