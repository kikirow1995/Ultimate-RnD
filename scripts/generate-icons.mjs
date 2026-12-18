/**
 * Generates the favicon and PWA icons from one SVG design.
 *   node scripts/generate-icons.mjs
 * Needs Playwright with Chromium (pre-installed in CI images; `npx playwright install chromium` elsewhere).
 */
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function iconSvg({ rounded, scale = 11 }) {
  const r = rounded ? 116 : 0;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ff8a4c"/>
      <stop offset="1" stop-color="#ff3d6e"/>
    </linearGradient>
    <radialGradient id="h" cx="0.28" cy="0.18" r="0.95">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.32"/>
      <stop offset="0.55" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="s" cx="0.5" cy="1.1" r="0.8">
      <stop offset="0" stop-color="#7a0f3a" stop-opacity="0.35"/>
      <stop offset="1" stop-color="#7a0f3a" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="512" height="512" rx="${r}" fill="url(#g)"/>
  <rect width="512" height="512" rx="${r}" fill="url(#s)"/>
  <rect width="512" height="512" rx="${r}" fill="url(#h)"/>
  <g transform="translate(256 256) scale(${scale}) translate(-16 -16)" fill="none" stroke="#ffffff" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">
    <path d="M12.6 4.6V12.2L5.9 24.1A2.7 2.7 0 0 0 8.3 28H23.7A2.7 2.7 0 0 0 26.1 24.1L19.4 12.2V4.6"/>
    <path d="M10.9 4.6H21.1"/>
    <path d="M8.2 20.6H23.8L26.1 24.1A2.7 2.7 0 0 1 23.7 28H8.3A2.7 2.7 0 0 1 5.9 24.1Z" fill="#ffffff" stroke="none"/>
    <path d="M16 11.2Q16 15.3 20.1 15.3Q16 15.3 16 19.4Q16 15.3 11.9 15.3Q16 15.3 16 11.2Z" fill="#ffffff" stroke="none"/>
  </g>
</svg>`;
}

const outputs = [
  { file: 'public/icons/icon-192.png', size: 192, svg: iconSvg({ rounded: true }) },
  { file: 'public/icons/icon-512.png', size: 512, svg: iconSvg({ rounded: true }) },
  // Maskable: full bleed, mark inside the 80% safe zone.
  { file: 'public/icons/icon-maskable-512.png', size: 512, svg: iconSvg({ rounded: false, scale: 9.6 }) },
  // iOS rounds the corners itself and dislikes transparency.
  { file: 'public/icons/apple-touch-icon.png', size: 180, svg: iconSvg({ rounded: false, scale: 10.4 }) },
];

writeFileSync(resolve(root, 'public/favicon.svg'), iconSvg({ rounded: true }) + '\n');

const { chromium } = require('playwright');
const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const o of outputs) {
  await page.setViewportSize({ width: o.size, height: o.size });
  const html = `<html><body style="margin:0;background:transparent">${o.svg.replace('width="512" height="512"', `width="${o.size}" height="${o.size}"`)}</body></html>`;
  await page.setContent(html);
  mkdirSync(dirname(resolve(root, o.file)), { recursive: true });
  await page.locator('svg').screenshot({ path: resolve(root, o.file), omitBackground: true });
  console.log('wrote', o.file);
}
await browser.close();
console.log('wrote public/favicon.svg');
