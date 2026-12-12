/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import { fileURLToPath, URL } from "node:url";
import { readFileSync } from "node:fs";

/**
 * The preview server (used by e2e tests) sends the same security headers as Cloudflare Pages
 * (public/_headers), with the Supabase origin swapped for the one this build talks to.
 * That way every e2e test also runs under the production Content-Security-Policy.
 */
function productionHeaders(): Record<string, string> {
  const block = readFileSync(new URL("./public/_headers", import.meta.url), "utf8").split(/\n(?=\/)/).find((b) => b.startsWith("/*\n")) ?? "";
  const api = process.env.VITE_SUPABASE_URL ? new URL(process.env.VITE_SUPABASE_URL) : null;
  const out: Record<string, string> = {};
  for (const line of block.split("\n").slice(1)) {
    const m = line.match(/^\s+([\w-]+):\s*(.+)$/);
    if (!m) continue;
    let value = m[2]!;
    if (api) {
      value = value.replace(/https:\/\/[a-z0-9]+\.supabase\.co/g, api.origin).replace(/wss:\/\/[a-z0-9]+\.supabase\.co/g, api.origin.replace(/^http/, "ws"));
      if (api.protocol === "http:") value = value.replace(/;\s*upgrade-insecure-requests/, "");
    }
    if (m[1] !== "Strict-Transport-Security") out[m[1]!] = value;
  }
  return out;
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      strategies: "injectManifest",
      srcDir: "src/sw",
      filename: "sw.ts",
      registerType: "prompt",
      injectRegister: false,
      // App shell only: no OCR models (cached on first use) and no data.
      injectManifest: {
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
        globIgnores: ["ocr/**"],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
      },
      devOptions: { enabled: false },
      manifest: {
        id: "/",
        name: "مجمع المحيا السكني | Mohaya Compound",
        short_name: "المحيا",
        description: "Mohaya Compound residents, security and management portal.",
        lang: "ar",
        dir: "rtl",
        start_url: "/",
        scope: "/",
        display: "standalone",
        orientation: "any",
        background_color: "#f6f1e6",
        theme_color: "#183c34",
        categories: ["lifestyle", "productivity"],
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
    }),
  ],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: { port: 5173, strictPort: true },
  preview: { headers: productionHeaders() },
  build: {
    target: "es2022",
    sourcemap: false,
    rolldownOptions: {
      output: {
        // Long-lived vendor chunks: an app deploy doesn't invalidate the cached framework code.
        codeSplitting: {
          groups: [
            { name: "react", test: /node_modules[\\/](react|react-dom|scheduler|react-router)[\\/]/ },
            { name: "supabase", test: /node_modules[\\/]@supabase[\\/]/ },
            { name: "i18n", test: /node_modules[\\/](i18next|react-i18next)[\\/]/ },
          ],
        },
      },
    },
  },
  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: ["./tests/unit/setup.ts"],
    include: ["tests/unit/**/*.test.{ts,tsx}", "src/**/*.test.{ts,tsx}"],
  },
});
