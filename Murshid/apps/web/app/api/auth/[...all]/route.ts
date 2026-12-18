import { getAuth } from "@murshid/core/auth";

export const dynamic = "force-dynamic";

// Built per request (cached inside getAuth) so that `next build` needs no runtime secrets.
const handle = (request: Request) => getAuth().handler(request);

export const GET = handle;
export const POST = handle;
