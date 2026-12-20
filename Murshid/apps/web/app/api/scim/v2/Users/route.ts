import { scimCreateUser, scimListUsers } from "@murshid/core/scim";
import { scimBaseUrl, scimBody, scimJson, scimRoute } from "@/lib/scim";

export const dynamic = "force-dynamic";

const int = (v: string | null) => (v && /^\d+$/.test(v) ? Number(v) : undefined);

export const GET = scimRoute(async (req, caller) => {
  const q = req.nextUrl.searchParams;
  return scimJson(await scimListUsers(caller, { filter: q.get("filter"), startIndex: int(q.get("startIndex")), count: int(q.get("count")) }, scimBaseUrl()));
});

export const POST = scimRoute(async (req, caller) => {
  const user = await scimCreateUser(caller, await scimBody(req), scimBaseUrl());
  return scimJson(user, 201, { location: user.meta.location });
});
