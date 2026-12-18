import { listFrameworks } from "@murshid/core/frameworks";
import { apiRoute } from "@/lib/api";

export const dynamic = "force-dynamic";

export const GET = apiRoute((_req, ctx) => listFrameworks(ctx));
