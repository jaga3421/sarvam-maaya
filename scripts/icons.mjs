// Draws the app icons from src/app/icon.svg with the installed Chrome: node scripts/icons.mjs
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = fileURLToPath(new URL('..', import.meta.url));
const icon = readFileSync(`${root}src/app/icon.svg`, 'utf8');
const shapes = icon.replace(/^<svg[^>]*>|<\/svg>\s*$/g, '').replace(/<rect[^>]*\/>/, '');
const svg = (inside, box = '0 0 64 64') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${inside}</svg>`;
// Phones cut their own corners, so these two fill the whole square. Android may cut off the outer 10% on each side.
const square = '<rect x="-32" y="-32" width="128" height="128" fill="#ffb300"/>';

const FILES = [
  ['icon-192', 192, icon],
  ['icon-512', 512, icon],
  ['icon-maskable-512', 512, svg(square + shapes, '-8 -7 80 80')],
  ['apple-touch-icon', 180, svg(square + shapes)],
  // Android uses only the shape of the badge, so it is white on nothing.
  ['badge-96', 96, svg(shapes.replace(/#[0-9a-f]{6}/gi, '#ffffff'), '4 4 56 56')],
];

mkdirSync(`${root}public/icons`, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
for (const [name, size, drawing] of FILES) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body { margin: 0 } svg { display: block; width: 100vw; height: 100vh }</style>${drawing}`);
  await page.screenshot({ path: `${root}public/icons/${name}.png`, omitBackground: true });
  await page.close();
}
await browser.close();
