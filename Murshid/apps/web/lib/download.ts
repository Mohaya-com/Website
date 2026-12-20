/** A file response that downloads, never renders. */
export function attachment(bytes: Uint8Array, fileName: string, mimeType: string, sha256?: string): Response {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return new Response(new Uint8Array(bytes), {
    headers: {
      "content-type": mimeType,
      "content-length": String(bytes.length),
      "content-disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
      "cache-control": "private, no-store",
      ...(sha256 ? { digest: `sha-256=${Buffer.from(sha256, "hex").toString("base64")}` } : {}),
    },
  });
}
