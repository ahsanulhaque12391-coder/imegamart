import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";

export default defineConfig(() => ({
  // Use absolute asset paths so deep-route refresh works on cPanel/root hosting
  base: "/",
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  plugins: [react()],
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
