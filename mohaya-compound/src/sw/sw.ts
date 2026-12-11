/// <reference lib="webworker" />
/**
 * Mohaya service worker.
 * - Precaches only the application shell (built JS/CSS/HTML, icons, fonts). Never API responses or personal records.
 * - OCR language models are cached on first use (non-sensitive, large, static).
 * - Web Push: payloads carry only a generic title/body and an in-app link (no names or identity data).
 */
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";
import { CacheFirst } from "workbox-strategies";
import { ExpirationPlugin } from "workbox-expiration";

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: Array<{ url: string; revision: string | null }> };

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// SPA navigations get the cached shell; the app itself re-checks the session with the server.
registerRoute(new NavigationRoute(createHandlerBoundToURL("/index.html"), { denylist: [/^\/ocr\//, /^\/icons\//] }));

registerRoute(
  ({ url }) => url.origin === self.location.origin && url.pathname.startsWith("/ocr/"),
  new CacheFirst({ cacheName: "ocr-models", plugins: [new ExpirationPlugin({ maxEntries: 12, maxAgeSeconds: 60 * 60 * 24 * 90 })] }),
);

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") void self.skipWaiting();
});

interface PushPayload { title?: string; body?: string; link?: string; tag?: string }

self.addEventListener("push", (event) => {
  let data: PushPayload = {};
  try { data = event.data?.json() ?? {}; } catch { data = { title: event.data?.text() }; }
  const link = typeof data.link === "string" && /^\/(?!\/)[A-Za-z0-9/_?=&-]*$/.test(data.link) ? data.link : "/";
  event.waitUntil((async () => {
    await self.registration.showNotification(data.title || "Mohaya", {
      body: data.body ?? "",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: data.tag,
      data: { link },
    });
    const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    clients.forEach((c) => c.postMessage({ type: "push" }));
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const link = (event.notification.data as { link?: string } | undefined)?.link ?? "/";
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing = clients.find((c) => new URL(c.url).origin === self.location.origin) as WindowClient | undefined;
    if (existing) { await existing.focus(); await existing.navigate(link).catch(() => undefined); return; }
    await self.clients.openWindow(link);
  })());
});
