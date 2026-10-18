import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
// @ts-expect-error -- plain .mjs build plugin, no types needed
import stripSecrets from "./bin/vite-strip-secrets.mjs";

// Public origin for canonical/Open Graph URLs. index.html gets it here; the app
// reads the same VITE_SITE_URL through import.meta.env (src/lib/siteOrigin.ts).
const siteOrigin = (process.env.VITE_SITE_URL || "https://immbd.com").replace(/\/+$/, "");

export default defineConfig(() => ({
  // Use absolute asset paths so deep-route refresh works on cPanel/root hosting
  base: "/",
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
    // Vite cannot execute the PHP backend, so /api is proxied to a real one.
    //
    //   npm run dev:api   -> this project's own PHP + local MySQL (default)
    //   npm run dev:mockapi + VITE_API_TARGET=http://127.0.0.1:4180
    //                     -> the e2e mock, same contracts from fixtures, no DB
    //
    // Set VITE_API_TARGET to point somewhere else (a XAMPP vhost, say).
    proxy: {
      "/api": {
        target: process.env.VITE_API_TARGET || "http://127.0.0.1:8099",
        changeOrigin: true,
      },
      "/uploads": {
        target: process.env.VITE_API_TARGET || "http://127.0.0.1:8099",
        changeOrigin: true,
      },
    },
  },
  plugins: [
    react(),
    { name: "site-origin", transformIndexHtml: (html: string) => html.split("__SITE_ORIGIN__").join(siteOrigin) },
    {
      // The stylesheet was render-blocking, but the first paint is the inline-
      // styled shell in #root, which needs no CSS; React paints long after the
      // 17KB CSS has arrived, so there is no unstyled flash to guard against.
      name: "async-css",
      transformIndexHtml: {
        order: "post" as const,
        handler: (html: string) =>
          html.replace(
            /<link rel="stylesheet"([^>]*?)href="(\/assets\/[^"]+\.css)"([^>]*)>/,
            `<link rel="stylesheet"$1href="$2"$3 media="print" onload="this.media='all'"><noscript><link rel="stylesheet" href="$2"></noscript>`,
          ),
      },
    },
    // Vite copies public/ verbatim, which would otherwise ship api/config.local.php
    // — and its production credentials — inside every build.
    stripSecrets(),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    // Keep warning signal for oversized chunks
    chunkSizeWarningLimit: 600,
    // Enable CSS code splitting
    cssCodeSplit: true,
    // Use esbuild minification (fast, safe, avoids terser TDZ issues)
    minify: 'esbuild',
    // Target modern browsers for smaller output
    target: 'es2020',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react-dom') || id.includes('node_modules/react/')) {
            return 'vendor';
          }
          if (id.includes('node_modules/react-router')) {
            return 'router';
          }
          if (id.includes('node_modules/@radix-ui')) {
            return 'ui';
          }
          if (id.includes('node_modules/zod') || id.includes('node_modules/@hookform')) {
            return 'forms';
          }
          if (id.includes('node_modules/@tanstack')) {
            return 'query';
          }
          if (id.includes('node_modules/embla-carousel')) {
            return 'carousel';
          }
          if (id.includes('node_modules/framer-motion') || id.includes('node_modules/motion')) {
            return 'motion';
          }
          // Analytics/tracking in its own chunk
          if (id.includes('src/lib/pixelEvents') || id.includes('src/lib/dataLayer') || id.includes('src/lib/serverTracking') || id.includes('src/lib/trackingConfig') || id.includes('src/lib/eventId')) {
            return 'analytics';
          }
          // NOTE: recharts/d3 are NOT manually chunked
          // to avoid "Cannot access 'P' before initialization" circular dependency errors
          // Image upload/compression in its own chunk
          if (id.includes('node_modules/browser-image-compression')) {
            return 'image-upload';
          }
        },
      },
    },
  },
}));
