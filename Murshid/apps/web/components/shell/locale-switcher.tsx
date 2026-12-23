import { getLocale, getTranslations } from "next-intl/server";
import { setLocaleAction } from "@/app/actions";

/** Two plain buttons in a form: works without JavaScript. */
export async function LocaleSwitcher({ back }: { back?: string }) {
  const locale = await getLocale();
  const t = await getTranslations("common");
  return (
    <form action={setLocaleAction} className="flex items-center gap-1 font-display text-sm" aria-label={t("language")}>
      {back ? <input type="hidden" name="back" value={back} /> : null}
      {(["ar", "en"] as const).map((l) => (
        <button
          key={l}
          type="submit"
          name="locale"
          value={l}
          lang={l}
          aria-pressed={locale === l}
          className="rounded-full px-3 py-1 hover:bg-muted aria-pressed:bg-primary aria-pressed:text-primary-foreground"
        >
          {l === "ar" ? t("arabic") : t("english")}
        </button>
      ))}
    </form>
  );
}
