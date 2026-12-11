// Gera os PNG dos ícones a partir de public/icons/icon.svg (usa o Chromium do Playwright).
// Uso: node scripts/make-icons.mjs
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const svg = readFileSync(resolve('public/icons/icon.svg'), 'utf8');
const browser = await chromium.launch();
const page = await browser.newPage();
const shots = [
  { file: 'icon-192.png', size: 192, pad: 0 },
  { file: 'icon-512.png', size: 512, pad: 0 },
  { file: 'icon-maskable-512.png', size: 512, pad: 0.1 },
];
for (const s of shots) {
  await page.setViewportSize({ width: s.size, height: s.size });
  const inner = Math.round(s.size * (1 - s.pad * 2));
  await page.setContent(`<body style="margin:0;background:#07020f;display:grid;place-items:center;width:${s.size}px;height:${s.size}px">
    <div style="width:${inner}px;height:${inner}px">${svg.replace('<svg ', `<svg width="${inner}" height="${inner}" `)}</div></body>`);
  await page.screenshot({ path: resolve('public/icons', s.file) });
  console.log('ok', s.file);
}
await browser.close();
