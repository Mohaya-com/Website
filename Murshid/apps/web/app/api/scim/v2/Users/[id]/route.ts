import { scimDeleteUser, scimGetUser, scimPatchUser, scimReplaceUser } from "@murshid/core/scim";
import { scimBaseUrl, scimBody, scimJson, scimRoute } from "@/lib/scim";

export const dynamic = "force-dynamic";

type P = { id: string };

export const GET = scimRoute<P>(async (_req, caller, { id }) => scimJson(await scimGetUser(caller, id, scimBaseUrl())));

export const PUT = scimRoute<P>(async (req, caller, { id }) => scimJson(await scimReplaceUser(caller, id, await scimBody(req), scimBaseUrl())));

export const PATCH = scimRoute<P>(async (req, caller, { id }) => scimJson(await scimPatchUser(caller, id, await scimBody(req), scimBaseUrl())));

export const DELETE = scimRoute<P>(async (_req, caller, { id }) => {
  await scimDeleteUser(caller, id);
  return new Response(null, { status: 204 });
});
