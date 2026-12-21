/**
 * The two looks a user can choose between (ADR 0030). The choice is saved on the user's profile
 * (`auth.user.theme`) and mirrored in a cookie so the server can render the right one before the
 * first paint, signed in or not.
 */
export const THEMES = ["classic", "motion"] as const;
export type Theme = (typeof THEMES)[number];
export const DEFAULT_THEME: Theme = "classic";
export const THEME_COOKIE = "TIRYAQ_THEME";

export function isTheme(value: unknown): value is Theme {
  return typeof value === "string" && (THEMES as readonly string[]).includes(value);
}

/** The theme to render: the saved choice when it is valid, otherwise the default. */
export function themeOf(value: unknown): Theme {
  return isTheme(value) ? value : DEFAULT_THEME;
}
