import "@fontsource/ibm-plex-sans-arabic/400.css";
import "@fontsource/ibm-plex-sans-arabic/500.css";
import "@fontsource/ibm-plex-sans-arabic/600.css";
import "@fontsource/ibm-plex-sans-arabic/700.css";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
// Theme faces (ADR 0030). Each @font-face downloads only when a rendered element uses it, so a
// classic page never fetches the motion faces and the other way round.
import "@fontsource/amiri/400.css";
import "@fontsource/amiri/700.css";
import "@fontsource-variable/cormorant-garamond/wght.css";
import "@fontsource-variable/readex-pro/wght.css";
import "@fontsource-variable/bricolage-grotesque/wght.css";
import "@fontsource-variable/martian-mono/wght.css";
import "./globals.css";
import { direction, isLocale } from "@murshid/shared";
import { DirectionProvider } from "@murshid/ui/direction";
import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { pickClientMessages } from "@/lib/client-messages";
import { currentTheme } from "@/lib/theme";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("common");
  return {
    title: { default: t("appName"), template: `%s · ${t("appName")}` },
    description: t("tagline"),
    robots: { index: false, follow: false },
  };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await getLocale();
  const dir = direction(isLocale(locale) ? locale : "ar");
  const messages = pickClientMessages(await getMessages());
  const theme = await currentTheme();
  return (
    <html lang={locale} dir={dir} data-theme={theme} suppressHydrationWarning>
      <body className="min-h-dvh antialiased" suppressHydrationWarning>
        <NextIntlClientProvider messages={messages}>
          <DirectionProvider dir={dir}>{children}</DirectionProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
