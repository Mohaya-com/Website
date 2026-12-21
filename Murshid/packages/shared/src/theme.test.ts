import { describe, expect, it } from "vitest";
import { DEFAULT_THEME, isTheme, themeOf, THEMES } from "./theme";

describe("themes", () => {
  it("accepts only the known themes", () => {
    expect(THEMES).toEqual(["classic", "motion"]);
    expect(isTheme("classic")).toBe(true);
    expect(isTheme("motion")).toBe(true);
    expect(isTheme("dark")).toBe(false);
    expect(isTheme(undefined)).toBe(false);
  });

  it("falls back to the classic theme", () => {
    expect(DEFAULT_THEME).toBe("classic");
    expect(themeOf("motion")).toBe("motion");
    expect(themeOf("Motion")).toBe("classic");
    expect(themeOf(null)).toBe("classic");
  });
});
