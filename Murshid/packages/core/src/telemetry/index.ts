import { logger } from "../logger";

/**
 * Starts OpenTelemetry tracing when OTEL_EXPORTER_OTLP_ENDPOINT is set (for example a local
 * OpenTelemetry Collector, Jaeger or Grafana Tempo). Off by default: no data leaves the process.
 * Uses only the open-source OpenTelemetry SDK; the packages load lazily so nothing is paid
 * for when tracing is off.
 */
export async function startTelemetry(serviceName: string): Promise<boolean> {
  const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  if (!endpoint) return false;
  const [
    { NodeSDK },
    { OTLPTraceExporter },
    { HttpInstrumentation },
    { PgInstrumentation },
    { IORedisInstrumentation },
    { resourceFromAttributes },
  ] = await Promise.all([
    import("@opentelemetry/sdk-node"),
    import("@opentelemetry/exporter-trace-otlp-http"),
    import("@opentelemetry/instrumentation-http"),
    import("@opentelemetry/instrumentation-pg"),
    import("@opentelemetry/instrumentation-ioredis"),
    import("@opentelemetry/resources"),
  ]);
  const sdk = new NodeSDK({
    resource: resourceFromAttributes({
      "service.name": process.env.OTEL_SERVICE_NAME ?? serviceName,
      "deployment.environment": process.env.NODE_ENV ?? "development",
    }),
    traceExporter: new OTLPTraceExporter(),
    instrumentations: [
      // Never record headers: they carry session cookies.
      new HttpInstrumentation({
        ignoreIncomingRequestHook: (req) => req.url?.startsWith("/api/health") ?? false,
      }),
      new PgInstrumentation({ enhancedDatabaseReporting: false }),
      new IORedisInstrumentation({ dbStatementSerializer: (cmd) => cmd }),
    ],
  });
  sdk.start();
  process.once("SIGTERM", () => void sdk.shutdown());
  logger().info({ endpoint, serviceName }, "OpenTelemetry tracing started");
  return true;
}
