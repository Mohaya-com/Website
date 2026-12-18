import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@murshid/ui";
import { getTranslations } from "next-intl/server";
import { MfaVerifyForm } from "@/components/auth/mfa-verify-form";

export default async function MfaPage() {
  const t = await getTranslations("auth");
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">{t("mfaTitle")}</CardTitle>
        <CardDescription>{t("mfaSubtitle")}</CardDescription>
      </CardHeader>
      <CardContent>
        <MfaVerifyForm />
      </CardContent>
    </Card>
  );
}
