import { describe, expect, it } from "vitest";
import { detectLanguage, estimateTokens, normalizeForSearch, searchTokens } from "./text";

describe("normalizeForSearch", () => {
  it("removes Arabic diacritics and tatweel", () => {
    expect(normalizeForSearch("إِدَارَةُ التَّغْيِيـــر")).toBe("اداره التغيير");
  });

  it("unifies alef, yaa, taa marbuta and hamza carriers", () => {
    expect(normalizeForSearch("أمن إدارة آلية مستوى مسؤول هيئة")).toBe("امن اداره اليه مستوي مسوول هييه");
  });

  it("turns Eastern Arabic and Persian digits into Western digits", () => {
    expect(normalizeForSearch("الضابط ٣٫٣٫٨ و ۳")).toBe("الضابط 3.3.8 و 3");
  });

  it("lower-cases Latin text and collapses whitespace", () => {
    expect(normalizeForSearch("  Change   MANAGEMENT\n")).toBe("change management");
  });
});

describe("searchTokens", () => {
  it("keeps dotted control codes whole", () => {
    expect(searchTokens("control 3.3.8 change اداره")).toEqual(["control", "3.3.8", "change", "اداره"]);
  });
});

describe("detectLanguage", () => {
  it("detects Arabic, English and mixed text", () => {
    expect(detectLanguage("إدارة التغيير في البنك")).toBe("ar");
    expect(detectLanguage("Change management in the bank")).toBe("en");
    expect(detectLanguage("ITIL إدارة التغيير change")).toBe("mixed");
  });
});

describe("estimateTokens", () => {
  it("counts Arabic at about three characters per token", () => {
    expect(estimateTokens("abcd")).toBe(1);
    expect(estimateTokens("ابتثجح")).toBe(2);
  });
});
