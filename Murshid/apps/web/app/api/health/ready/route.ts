import { readiness } from "@murshid/core/health";

export const dynamic = "force-dynamic";

/** Readiness: the database and Redis answer, and migrations are applied. */
export async function GET() {
  const report = await readiness();
  return Response.json(report, {
    status: report.status === "ok" ? 200 : 503,
    headers: { "cache-control": "no-store" },
  });
}
