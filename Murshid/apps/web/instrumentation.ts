/** Next.js startup hook: OpenTelemetry tracing when OTEL_EXPORTER_OTLP_ENDPOINT is set. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.OTEL_EXPORTER_OTLP_ENDPOINT) {
    const { startTelemetry } = await import("@murshid/core/telemetry");
    await startTelemetry("murshid-web");
  }
}
