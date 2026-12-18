import { Alert, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@murshid/ui";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { MfaSetup } from "@/components/auth/mfa-setup";
import { currentSession } from "@/lib/context";

export default async function MfaSetupPage({
  searchParams,
}: {
  searchParams: Promise<{ required?: string }>;
}) {
  const session = await currentSession();
  if (!session) redirect("/sign-in");
  const t = await getTranslations("auth");
  const { required } = await searchParams;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">{t("mfaSetupTitle")}</CardTitle>
        <CardDescription>{t("mfaSetupStep1")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {required ? <Alert tone="warning">{t("mfaSetupRequired")}</Alert> : null}
        {session.user.twoFactorEnabled ? <Alert tone="success">{t("mfaEnabled")}</Alert> : <MfaSetup />}
      </CardContent>
    </Card>
  );
}
