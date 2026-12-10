import { defineConfig } from "vite";
import dyadComponentTagger from "@dyad-sh/react-vite-component-tagger";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { VitePWA } from "vite-plugin-pwa";
import { visualizer } from "rollup-plugin-visualizer";
import { execSync } from "child_process";
import { readFileSync } from "fs";

const pkg = JSON.parse(readFileSync(path.resolve(__dirname, "package.json"), "utf-8"));

let gitHash = '';
try {
  gitHash = execSync('git rev-parse --short HEAD').toString().trim();
} catch (e) {
  console.warn('Could not get git hash', e);
  gitHash = 'N/A';
}

export default defineConfig(() => ({
  define: {
    '__APP_VERSION__': JSON.stringify(pkg.version), // Becomes "1.0.0"
    '__GIT_HASH__': JSON.stringify(gitHash),       // Becomes "(ae04737)"
    '__PLATFORM__': JSON.stringify(process.env.THOTH_PLATFORM === "desktop" ? "desktop" : "web"),
  },
  server: {
    host: "::",
    port: 8080,
  },
  build: {
    sourcemap: false,
  },
  plugins: [
    // `ANALYZE=1 pnpm build` writes dist/stats.html: what each chunk is made of.
    ...(process.env.ANALYZE ? [visualizer({ filename: "dist/stats.html", gzipSize: true, template: "treemap" })] : []),
    dyadComponentTagger(),
    react(),
    VitePWA({
      registerType: "prompt",
      devOptions: {
        enabled: true,
        type: "module",
        navigateFallback: "index.html",
        suppressWarnings: true,
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2,wasm}"],
        // The big on-demand pieces (code generation and SQLite import workers, the SQLite wasm)
        // are not part of the first-visit download: they are cached the first time they are used
        // (runtime rules below) and work offline from then on. The link-preview image is for
        // other sites, not the app.
        globIgnores: ["**/codegen.worker-*.js", "**/sqlite-ddl.worker-*.js", "**/*.wasm", "og-image.png"],
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/_/, /\/[^/?]+\.[^/]+$/],
        maximumFileSizeToCacheInBytes: 15 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: /\/assets\/(?:[^/]*\.worker-[^/]*\.js|[^/]*\.wasm)$/,
            handler: "CacheFirst",
            options: {
              cacheName: "on-demand-workers",
              expiration: { maxEntries: 10 },
            },
          },
          {
            // Announcements change without a release: always try the network, fall back to the
            // last copy when offline.
            urlPattern: /\/announcements\.json$/,
            handler: "NetworkFirst",
            options: {
              cacheName: "announcements",
              networkTimeoutSeconds: 4,
              expiration: { maxEntries: 1 },
            },
          },
          {
            urlPattern: /\.(?:png|jpg|jpeg|svg|gif)$/,
            handler: "CacheFirst",
            options: {
              cacheName: "images-cache",
              expiration: {
                maxEntries: 60,
                maxAgeSeconds: 30 * 24 * 60 * 60, // 30 Days
              },
            },
          },
          {
            urlPattern: /\.(?:js|css)$/,
            handler: "StaleWhileRevalidate",
            options: {
              cacheName: "static-resources-cache",
              expiration: {
                maxEntries: 60,
                maxAgeSeconds: 30 * 24 * 60 * 60, // 30 Days
              },
            },
          },
        ],
      },
      includeAssets: [
        "ThothBlueprint-icon.svg",
        "robots.txt",
        "browserconfig.xml",
        "offline.html",
      ],
      manifest: {
        name: "ThothBlueprint",
        short_name: "ThothBlueprint",
        description: "Design database schemas visually for 8 databases, import what you have, and generate code for your framework. Offline-first; your data stays on your device.",
        theme_color: "#ffffff",
        background_color: "#ffffff",
        display: "standalone",
        orientation: "any",
        scope: "/",
        start_url: "/",
        categories: ["productivity", "utilities", "developer", "design"],
        icons: [
          {
            src: "android-chrome-192x192.png",
            sizes: "192x192",
            type: "image/png",
          },
          {
            src: "android-chrome-512x512.png",
            sizes: "512x512",
            type: "image/png",
          },
          {
            src: "ThothBlueprint-icon.svg",
            sizes: "192x192",
            type: "image/svg+xml",
          },
          {
            src: "ThothBlueprint-icon.svg",
            sizes: "512x512",
            type: "image/svg+xml",
          },
          {
            src: "ThothBlueprint-icon.svg",
            sizes: "512x512",
            type: "image/svg+xml",
            purpose: "any maskable",
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
