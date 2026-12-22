import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath, URL } from 'node:url';
import { createHash } from 'node:crypto';
import type { Plugin } from 'vite';

/**
 * Adds a strict Content-Security-Policy to the production build. Inline scripts
 * (the theme boot script) are allowed by hash, everything else must be same-origin.
 * The only network destination is the Claude API.
 */
function contentSecurityPolicy(): Plugin {
  return {
    name: 'urnd-csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(
          (m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`,
        );
        const csp = [
          "default-src 'self'",
          `script-src 'self' ${hashes.join(' ')}`.trim(),
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data: blob:",
          "font-src 'self' data:",
          "connect-src 'self' https://api.anthropic.com",
          "worker-src 'self' blob:",
          "manifest-src 'self'",
          "frame-src 'none'",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'none'",
        ].join('; ');
        return html.replace(
          '<meta charset="UTF-8" />',
          `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`,
        );
      },
    },
  };
}

const inPackages = (...names: string[]) => new RegExp(`[\\\\/]node_modules[\\\\/](?:${names.join('|')})[\\\\/]`);

// Relative base so the build works from any static host or sub-path
// (GitHub Pages, Netlify, Cloudflare Pages, a USB stick...). Routing is hash-based.
export default defineConfig({
  base: './',
  // Separate dep-optimizer caches let several dev servers run side by side (VITE_CACHE_DIR=...).
  cacheDir: process.env.VITE_CACHE_DIR || 'node_modules/.vite',
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  plugins: [
    react(),
    tailwindcss(),
    contentSecurityPolicy(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      // public/ is copied into the build, so workbox.globPatterns already covers the icons
      // (listing them again would precache each one twice).
      includeAssets: [],
      includeManifestIcons: false,
      manifest: {
        // Resolved against the origin: a stable identity even when hosted in a sub-folder
        // (e.g. GitHub Pages), and distinct from other apps on the same origin.
        id: 'ultimate-rnd',
        name: 'Ultimate R&D',
        short_name: 'Ultimate R&D',
        description:
          'Your AI research lab. Teams of Claude agents research any topic and build interactive documents, organised in folders.',
        lang: 'en-GB',
        dir: 'ltr',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'any',
        theme_color: '#0a0b0e',
        background_color: '#0a0b0e',
        categories: ['productivity', 'education', 'utilities'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          {
            name: 'New research',
            short_name: 'Research',
            description: 'Start a research run',
            url: './#/new',
            icons: [
              { src: 'icons/shortcut-new-96.png', sizes: '96x96', type: 'image/png' },
              { src: 'icons/shortcut-new-192.png', sizes: '192x192', type: 'image/png' },
            ],
          },
          {
            name: 'Library',
            short_name: 'Library',
            description: 'Your folders and documents',
            url: './#/library',
            icons: [
              { src: 'icons/shortcut-library-96.png', sizes: '96x96', type: 'image/png' },
              { src: 'icons/shortcut-library-192.png', sizes: '192x192', type: 'image/png' },
            ],
          },
          {
            name: 'Search',
            short_name: 'Search',
            description: 'Search everything you have researched',
            url: './#/search',
            icons: [
              { src: 'icons/shortcut-search-96.png', sizes: '96x96', type: 'image/png' },
              { src: 'icons/shortcut-search-192.png', sizes: '192x192', type: 'image/png' },
            ],
          },
        ],
        // Share a page or text to the installed app (Android, desktop Chrome/Edge) to research it.
        // PwaHost reads ?title=&text=&url= on start-up and opens the composer.
        share_target: {
          action: './',
          method: 'GET',
          params: { title: 'title', text: 'text', url: 'url' },
        },
      },
      workbox: {
        // The web manifest is added by the plugin itself.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        globIgnores: [
          // Precache the Latin font subsets only; other scripts' subsets are cached the first time they're used.
          '**/*-{cyrillic,greek,vietnamese}-*.woff2',
          // iOS reads launch images when the app is added to the Home Screen, not from this cache.
          'splash/**',
          // Loaded by the service worker itself (importScripts below).
          'sw-notifications.js',
        ],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        // Notification clicks focus the app and open the notification's page.
        importScripts: ['sw-notifications.js'],
        runtimeCaching: [
          {
            urlPattern: ({ request, sameOrigin }) => sameOrigin && request.destination === 'font',
            handler: 'CacheFirst',
            options: {
              cacheName: 'urnd-fonts',
              expiration: { maxEntries: 80, maxAgeSeconds: 365 * 24 * 60 * 60 },
            },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2500,
    sourcemap: false,
    rolldownOptions: {
      output: {
        // (Chunks grouped by use have the names of everything that uses them.)
        chunkFileNames: (chunk) => `assets/${chunk.name.split('~')[0]}-[hash].js`,
        codeSplitting: {
          // Libraries change far less often than the app. In chunks of their own, their file names stay
          // the same between versions, and an update downloads about a quarter of what it otherwise would.
          groups: [
            { name: 'react', test: inPackages('react', 'react-dom', 'scheduler'), priority: 3 },
            { name: 'libs', test: inPackages('motion', 'framer-motion', 'motion-dom', 'motion-utils', 'dexie', 'dexie-react-hooks', 'zustand', 'wouter'), priority: 2, entriesAware: true, entriesAwareMergeThreshold: 20 * 1024 },
            { name: 'claude-sdk', test: inPackages('@anthropic-ai'), priority: 2 },
            // Over a hundred icons of a few hundred bytes: a few files instead of one request each.
            { name: 'icons', test: inPackages('lucide-react'), priority: 1, entriesAware: true, entriesAwareMergeThreshold: 12 * 1024 },
          ],
        },
      },
    },
  },
  // This computer only. To try the app on a phone in the same (trusted) network: npm run dev -- --host
  server: { host: 'localhost', port: 5173 },
  preview: { host: 'localhost', port: 4173 },
});
