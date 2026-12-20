import { scimServiceProviderConfig } from "@murshid/core/scim";
import { scimBaseUrl, scimJson, scimRoute } from "@/lib/scim";

export const dynamic = "force-dynamic";

export const GET = scimRoute(async () => scimJson(scimServiceProviderConfig(scimBaseUrl())));
