import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { VitePWA } from 'vite-plugin-pwa';

// https://vitejs.dev/config/
const packageJson = JSON.parse(readFileSync(path.resolve(__dirname, "package.json"), "utf8"));
const buildDate = new Date().toISOString();
let buildId = buildDate;
try {
  buildId = execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
} catch {
  buildId = buildDate;
}


// Android notification badge: monochrome white X on transparent.
// Generated at build (binary asset kept as base64 text in repo).
const badgePlugin = () => ({
  name: 'xpenzy-badge-icon',
  generateBundle() {
    // @ts-expect-error emitFile on plugin context
    this.emitFile({ type: 'asset', fileName: 'badge-192x192.png', source: Buffer.from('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', 'base64') });
  },
});

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(packageJson.version),
    __APP_BUILD_ID__: JSON.stringify(buildId),
    __APP_BUILD_DATE__: JSON.stringify(buildDate),
  },
  server: {
    host: "::",
    port: 8080,
  },
  plugins: [
    react(),
    badgePlugin(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: null,
      strategies: 'injectManifest',
      srcDir: 'public',
      filename: 'sw.js',
      injectManifest: {
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024, // 5 MB limit
        globPatterns: ['**/*.{js,css,html,ico,png,svg,jpg,jpeg,webp,woff,woff2}'],
        // PDF export libraries are not needed to open the app; they
        // runtime-cache after first export instead of precaching.
        globIgnores: ['**/jspdf*', '**/html2canvas*']
      },
      includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'icon-192x192.png', 'icon-512x512.png', 'badge-192x192.png', 'xpenzy-logo.svg'],
      manifest: {
        name: 'Xpenzy',
        short_name: 'Xpenzy',
        description: 'Track your income, expenses, savings and investments with beautiful charts and insights',
        theme_color: '#047857',
        background_color: '#FFFFFF',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        orientation: 'portrait-primary',
        icons: [
          {
            src: 'icon-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: 'icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: 'badge-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'monochrome'
          },
          {
            src: 'icon-maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          }
        ],
        categories: ['finance', 'productivity'],
        shortcuts: [
          {
            name: 'Add Expense',
            short_name: 'Expense',
            description: 'Add a new expense',
            url: '/app?tab=expenses',
            icons: [{ src: 'icon-192x192.png', sizes: '192x192' }]
          },
          {
            name: 'Add Income',
            short_name: 'Income',
            description: 'Add new income',
            url: '/app?tab=income',
            icons: [{ src: 'icon-192x192.png', sizes: '192x192' }]
          }
        ]
      },
      devOptions: {
        enabled: false,
        type: 'module'
      }
    })
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
