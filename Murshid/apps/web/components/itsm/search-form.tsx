import { Button, Input } from "@murshid/ui";
import { getTranslations } from "next-intl/server";

/** A GET search box that keeps the other filters as hidden fields. */
export async function SearchForm({ action, q, keep = {} }: { action: string; q?: string; keep?: Record<string, string | undefined> }) {
  const t = await getTranslations("itsm.common");
  return (
    <form action={action} method="get" role="search" className="mb-4 flex max-w-md gap-2">
      {Object.entries(keep).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <label htmlFor="itsm-q" className="sr-only">
        {t("searchLabel")}
      </label>
      <Input id="itsm-q" name="q" defaultValue={q} placeholder={t("searchLabel")} dir="auto" />
      <Button type="submit" variant="outline">
        {t("search")}
      </Button>
    </form>
  );
}
