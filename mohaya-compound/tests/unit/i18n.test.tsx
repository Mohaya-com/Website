import { describe, expect, it } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n, { LANGUAGE_STORAGE_KEY } from "@/i18n";
import ar from "@/i18n/locales/ar";
import en from "@/i18n/locales/en";
import { LanguageSwitch } from "@/components/language-switch";

function keys(obj: object, prefix = ""): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    typeof v === "object" && v ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`],
  );
}

describe("i18n", () => {
  it("defaults to Arabic RTL", () => {
    expect(i18n.language).toBe("ar");
    expect(document.documentElement.dir).toBe("rtl");
    expect(document.documentElement.lang).toBe("ar");
  });

  it("has identical keys in ar and en", () => {
    expect(keys(en).sort()).toEqual(keys(ar).sort());
  });

  it("switches instantly, flips direction and persists", async () => {
    render(<LanguageSwitch />);
    await userEvent.click(screen.getByRole("button"));
    expect(document.documentElement.dir).toBe("ltr");
    expect(document.documentElement.lang).toBe("en");
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe("en");
    await act(() => i18n.changeLanguage("ar"));
    expect(document.documentElement.dir).toBe("rtl");
  });
});
