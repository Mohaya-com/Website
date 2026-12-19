import { NotFoundError } from "@murshid/core";
import { evidenceFile } from "@murshid/core/evidence";
import { apiRawRoute } from "@/lib/api";

export const dynamic = "force-dynamic";

/** Downloads an evidence file. Always an attachment, never rendered in the browser. Audited. */
export const GET = apiRawRoute<{ id: string }>(async (_req, ctx, { id }) => {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new NotFoundError("Evidence");
  const file = await evidenceFile(ctx, id);
  const ascii = file.fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      "content-type": file.mimeType,
      "content-length": String(file.bytes.length),
      "content-disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
      "cache-control": "private, no-store",
      digest: `sha-256=${Buffer.from(file.sha256, "hex").toString("base64")}`,
    },
  });
});
