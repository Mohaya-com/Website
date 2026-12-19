"use client";

import arLocale from "@fullcalendar/core/locales/ar";
import dayGridPlugin from "@fullcalendar/daygrid";
import FullCalendar from "@fullcalendar/react";
import type { Locale } from "@murshid/shared";
import { useTranslations } from "next-intl";

export interface CalendarEvent {
  id: string;
  title: string;
  /** Due date, YYYY-MM-DD. */
  date: string;
  url: string;
  color: string;
}

/** Month calendar of due dates. Weeks start on Sunday, the first working day in Saudi Arabia. */
export function TaskCalendar({ locale, events }: { locale: Locale; events: CalendarEvent[] }) {
  const t = useTranslations("tasks.calendar");
  const first = events.map((e) => e.date).sort()[0];
  const today = new Date().toISOString().slice(0, 10);
  // Open on the current month unless every task is due later.
  const initialDate = first && first > today ? first : today;
  return (
    <section aria-label={t("label")} className="murshid-calendar rounded-lg border border-border bg-surface p-3">
      <FullCalendar
        plugins={[dayGridPlugin]}
        initialView="dayGridMonth"
        initialDate={initialDate}
        locales={[arLocale]}
        locale={locale === "ar" ? "ar" : "en"}
        direction={locale === "ar" ? "rtl" : "ltr"}
        firstDay={0}
        height="auto"
        dayMaxEvents={4}
        // Text buttons: FullCalendar's chevron icons are role="img" without a name.
        buttonIcons={false}
        buttonText={{ today: t("today"), month: t("month"), prev: t("previous"), next: t("next") }}
        headerToolbar={{ start: "title", center: "", end: "today prev,next" }}
        // A day cell is named by its date link, which differs from the cell's visible text
        // (axe label-content-name-mismatch); the date link keeps its full-date label.
        dayCellDidMount={({ el }) => el.removeAttribute("aria-labelledby")}
        // The "+N more" link is an <a> without href that toggles a popover: give it a button role
        // so aria-expanded is allowed.
        moreLinkDidMount={({ el }) => el.setAttribute("role", "button")}
        events={events.map((e) => ({
          id: e.id,
          title: e.title,
          start: e.date,
          allDay: true,
          url: e.url,
          backgroundColor: e.color,
          borderColor: e.color,
        }))}
      />
    </section>
  );
}
