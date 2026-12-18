/**
 * Generates the favicon, PWA icons, app-shortcut icons, the notification badge and the iOS
 * launch (splash) screens from one SVG design.
 *   node scripts/generate-icons.mjs                    # everything
 *   node scripts/generate-icons.mjs splash shortcuts   # only some groups: icons, shortcuts, badge, splash
 * Needs Playwright with Chromium (pre-installed in CI images; `npx playwright install chromium` elsewhere).
 */
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';

const require = createRequire(import.meta.url);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const GROUPS = ['icons', 'shortcuts', 'badge', 'splash'];
const requested = process.argv.slice(2).filter((a) => GROUPS.includes(a));
const want = (group) => requested.length === 0 || requested.includes(group);

/** Background of the dark theme: launch screens use it so the app appears without a flash. */
const DARK_BG = '#0a0b0e';

const FLASK = `
    <path d="M12.6 4.6V12.2L5.9 24.1A2.7 2.7 0 0 0 8.3 28H23.7A2.7 2.7 0 0 0 26.1 24.1L19.4 12.2V4.6"/>
    <path d="M10.9 4.6H21.1"/>
    <path d="M8.2 20.6H23.8L26.1 24.1A2.7 2.7 0 0 1 23.7 28H8.3A2.7 2.7 0 0 1 5.9 24.1Z" fill="#ffffff" stroke="none"/>
    <path d="M16 11.2Q16 15.3 20.1 15.3Q16 15.3 16 19.4Q16 15.3 11.9 15.3Q16 15.3 16 11.2Z" fill="#ffffff" stroke="none"/>`;

/** Shortcut glyphs on a 32-unit grid (stroked white). */
const GLYPHS = {
  new: `<path d="M16 7.5V24.5M7.5 16H24.5"/>`,
  library: `<path d="M4.5 10A2.5 2.5 0 0 1 7 7.5H12.4L15 10.5H25A2.5 2.5 0 0 1 27.5 13V23A2.5 2.5 0 0 1 25 25.5H7A2.5 2.5 0 0 1 4.5 23Z"/><path d="M4.5 14.5H27.5"/>`,
  search: `<circle cx="14" cy="14" r="7.5"/><path d="M19.6 19.6L26 26"/>`,
};

function background(r) {
  return `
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
  <rect width="512" height="512" rx="${r}" fill="url(#h)"/>`;
}

function iconSvg({ rounded, scale = 11 }) {
  const r = rounded ? 116 : 0;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">${background(r)}
  <g transform="translate(256 256) scale(${scale}) translate(-16 -16)" fill="none" stroke="#ffffff" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">${FLASK}
  </g>
</svg>`;
}

/** Full-bleed tile with a glyph inside the circular safe zone (launchers often mask shortcuts to circles). */
function shortcutSvg(glyph) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">${background(0)}
  <g transform="translate(256 256) scale(8.6) translate(-16 -16)" fill="none" stroke="#ffffff" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round">${glyph}</g>
</svg>`;
}

/** Monochrome flask on transparent: Android draws notification badges from the alpha channel only. */
function badgeSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <g transform="translate(256 256) scale(14) translate(-16 -16)" fill="none" stroke="#ffffff" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round">${FLASK}
  </g>
</svg>`;
}

/**
 * iOS launch screens: [CSS width, CSS height, pixel ratio, devices] in portrait.
 * Each gets a portrait and a landscape image. Keep in sync with the <link> tags in index.html.
 */
export const SPLASH_SCREENS = [
  [440, 956, 3, 'iPhone 16 Pro Max, 17 Pro Max'],
  [420, 912, 3, 'iPhone Air'],
  [402, 874, 3, 'iPhone 16 Pro, 17, 17 Pro'],
  [430, 932, 3, 'iPhone 14 Pro Max, 15 Plus, 15 Pro Max, 16 Plus'],
  [393, 852, 3, 'iPhone 14 Pro, 15, 15 Pro, 16'],
  [428, 926, 3, 'iPhone 12 Pro Max, 13 Pro Max, 14 Plus'],
  [390, 844, 3, 'iPhone 12, 13, 14, 16e'],
  [375, 812, 3, 'iPhone X, XS, 11 Pro, 12 mini, 13 mini'],
  [414, 896, 3, 'iPhone XS Max, 11 Pro Max'],
  [414, 896, 2, 'iPhone XR, 11'],
  [414, 736, 3, 'iPhone 6s Plus, 7 Plus, 8 Plus'],
  [375, 667, 2, 'iPhone 6s, 7, 8, SE (2nd and 3rd gen)'],
  [1032, 1376, 2, 'iPad Pro 13" (M4, M5)'],
  [1024, 1366, 2, 'iPad Pro 12.9", iPad Air 13"'],
  [834, 1210, 2, 'iPad Pro 11" (M4, M5)'],
  [834, 1194, 2, 'iPad Pro 11"'],
  [820, 1180, 2, 'iPad Air 10.9" and 11", iPad (10th gen and later)'],
  [834, 1112, 2, 'iPad Air (3rd gen), iPad Pro 10.5"'],
  [810, 1080, 2, 'iPad 10.2"'],
  [768, 1024, 2, 'iPad mini (5th gen), iPad 9.7"'],
  [744, 1133, 2, 'iPad mini (6th gen and later)'],
];

/** The app icon on the dark background, the same size (in points) as the boot screen's icon in index.html. */
const SPLASH_ICON_PT = 84;

function splashHtml(w, h, dpr) {
  const icon = SPLASH_ICON_PT * dpr;
  const glow = icon * 3.4;
  return `<html><body style="margin:0;width:${w}px;height:${h}px;background:${DARK_BG};overflow:hidden;position:relative">
  <div style="position:absolute;left:50%;top:50%;width:${glow}px;height:${glow}px;transform:translate(-50%,-50%);border-radius:50%;
    background:radial-gradient(circle, rgba(255,106,82,0.30) 0%, rgba(255,90,96,0.11) 36%, rgba(255,90,96,0) 70%)"></div>
  <div style="position:absolute;left:50%;top:50%;width:${icon}px;height:${icon}px;transform:translate(-50%,-50%);
    filter:drop-shadow(0 ${icon * 0.12}px ${icon * 0.3}px rgba(255,78,106,0.42))">
    ${iconSvg({ rounded: true }).replace('width="512" height="512"', `width="${icon}" height="${icon}"`)}
  </div>
</body></html>`;
}


/* ───────────── Small PNG re-encoder ─────────────
 * Chromium writes screenshots quickly rather than compactly. Launch screens are mostly one
 * colour, so re-encoding them as opaque RGB with per-row filters and maximum deflate makes
 * them several times smaller, with identical pixels. */

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

const paeth = (a, b, c) => {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

/** 8-bit RGB(A), non-interlaced PNG → opaque RGB pixels. */
function decodePng(buf) {
  let pos = 8;
  let width = 0;
  let height = 0;
  let colorType = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      colorType = data[9];
      if (data[8] !== 8 || (colorType !== 2 && colorType !== 6) || data[12] !== 0) throw new Error('Unexpected PNG format');
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  const ch = colorType === 6 ? 4 : 3;
  const stride = width * ch;
  const raw = inflateSync(Buffer.concat(idat));
  const px = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const row = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? px[row + x - ch] : 0;
      const b = y ? px[row - stride + x] : 0;
      const c = x >= ch && y ? px[row - stride + x - ch] : 0;
      const v = raw[src + x];
      px[row + x] = (filter === 1 ? v + a : filter === 2 ? v + b : filter === 3 ? v + ((a + b) >> 1) : filter === 4 ? v + paeth(a, b, c) : v) & 0xff;
    }
  }
  if (ch === 3) return { width, height, rgb: px };
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0, j = 0; i < px.length; i += 4, j += 3) {
    rgb[j] = px[i];
    rgb[j + 1] = px[i + 1];
    rgb[j + 2] = px[i + 2];
  }
  return { width, height, rgb };
}

function encodeRgbPng({ width, height, rgb }) {
  const stride = width * 3;
  const out = Buffer.alloc(height * (stride + 1));
  const trial = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    let bestScore = Infinity;
    for (let f = 0; f < 5; f++) {
      let score = 0;
      for (let x = 0; x < stride; x++) {
        const a = x >= 3 ? rgb[row + x - 3] : 0;
        const b = y ? rgb[row - stride + x] : 0;
        const c = x >= 3 && y ? rgb[row - stride + x - 3] : 0;
        const v = rgb[row + x];
        const d = (f === 0 ? v : f === 1 ? v - a : f === 2 ? v - b : f === 3 ? v - ((a + b) >> 1) : v - paeth(a, b, c)) & 0xff;
        trial[x] = d;
        score += d < 128 ? d : 256 - d;
      }
      if (score < bestScore) {
        bestScore = score;
        out[y * (stride + 1)] = f;
        out.set(trial, y * (stride + 1) + 1);
      }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  return Buffer.concat([PNG_SIGNATURE, pngChunk('IHDR', ihdr), pngChunk('IDAT', deflateSync(out, { level: 9, memLevel: 9 })), pngChunk('IEND', Buffer.alloc(0))]);
}

const outputs = [];
if (want('icons')) {
  outputs.push(
    { file: 'public/icons/icon-192.png', size: 192, svg: iconSvg({ rounded: true }) },
    { file: 'public/icons/icon-512.png', size: 512, svg: iconSvg({ rounded: true }) },
    // Maskable: full bleed, mark inside the 80% safe zone.
    { file: 'public/icons/icon-maskable-512.png', size: 512, svg: iconSvg({ rounded: false, scale: 9.6 }) },
    // iOS rounds the corners itself and dislikes transparency.
    { file: 'public/icons/apple-touch-icon.png', size: 180, svg: iconSvg({ rounded: false, scale: 10.4 }) },
  );
}
if (want('shortcuts')) {
  for (const [name, glyph] of Object.entries(GLYPHS)) {
    for (const size of [96, 192]) outputs.push({ file: `public/icons/shortcut-${name}-${size}.png`, size, svg: shortcutSvg(glyph) });
  }
}
if (want('badge')) outputs.push({ file: 'public/icons/badge-96.png', size: 96, svg: badgeSvg() });

if (want('icons')) {
  writeFileSync(resolve(root, 'public/favicon.svg'), iconSvg({ rounded: true }) + '\n');
  console.log('wrote public/favicon.svg');
}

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

if (want('splash')) {
  mkdirSync(resolve(root, 'public/splash'), { recursive: true });
  for (const [w, h, dpr] of SPLASH_SCREENS) {
    for (const landscape of [false, true]) {
      const pw = (landscape ? h : w) * dpr;
      const ph = (landscape ? w : h) * dpr;
      await page.setViewportSize({ width: pw, height: ph });
      await page.setContent(splashHtml(pw, ph, dpr));
      const file = `public/splash/apple-splash-${w}x${h}@${dpr}x-${landscape ? 'landscape' : 'portrait'}.png`;
      const shot = await page.screenshot({ clip: { x: 0, y: 0, width: pw, height: ph } });
      const png = encodeRgbPng(decodePng(shot));
      writeFileSync(resolve(root, file), png);
      console.log('wrote', file, `${Math.round(png.length / 1024)} KB`);
    }
  }
}
await browser.close();
