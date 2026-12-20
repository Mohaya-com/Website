import { buttonVariants } from "@murshid/ui";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { shiftMonth } from "./month";

/** Previous / next month links around the month shown. */
export async function MonthNav({ month, path, max }: { month: string; path: string; max?: string }) {
  const t = await getTranslations("itsm.common");
  const format = await getFormatter();
  const next = shiftMonth(month, 1);
  return (
    <nav aria-label={t("monthNav")} className="mb-4 flex flex-wrap items-center gap-2">
      <Link href={`${path}?month=${shiftMonth(month, -1)}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
        {t("previousMonth")}
      </Link>
      <h2 className="min-w-40 text-center text-lg font-semibold">{format.dateTime(new Date(`${month}-15T12:00:00Z`), { month: "long", year: "numeric" })}</h2>
      {!max || next <= max ? (
        <Link href={`${path}?month=${next}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
          {t("nextMonth")}
        </Link>
      ) : null}
    </nav>
  );
}
