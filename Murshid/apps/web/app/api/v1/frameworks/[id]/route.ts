import { NotFoundError } from "@murshid/core";
import { getFrameworkTree } from "@murshid/core/frameworks";
import { z } from "zod";
import { apiRoute } from "@/lib/api";

export const dynamic = "force-dynamic";

export const GET = apiRoute<{ id: string }>(async (_req, ctx, { id }) => {
  if (!z.uuid().safeParse(id).success) throw new NotFoundError("Framework");
  return getFrameworkTree(ctx, id);
});
