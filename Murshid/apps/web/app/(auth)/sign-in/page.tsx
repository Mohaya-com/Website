import { Alert, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@murshid/ui";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { SignInForm } from "@/components/auth/sign-in-form";
import { currentSession } from "@/lib/context";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("auth"))("signIn") };
}

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ expired?: string; error?: string }>;
}) {
  if (await currentSession()) redirect("/dashboard");
  const t = await getTranslations("auth");
  const params = await searchParams;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">{t("signInTitle")}</CardTitle>
        <CardDescription>{t("signInSubtitle")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {params.expired ? <Alert tone="warning">{t("expired")}</Alert> : null}
        {params.error ? <Alert tone="error">{t("ssoUnavailable")}</Alert> : null}
        <SignInForm />
      </CardContent>
    </Card>
  );
}
