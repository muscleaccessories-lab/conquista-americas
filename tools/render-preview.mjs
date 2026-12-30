#!/usr/bin/env node
// Renderiza assets/preview.png (e assets/preview.svg) a partir de js/map-geo.js.
// Uso: node tools/render-preview.mjs [--iphone] [--players]   (precisa do Playwright global)
//   --iphone   também gera assets/preview-iphone.png (390x844, mapa ajustado à tela)
//   --players  pinta com PLAYER_COLORS (gera preview-players.png/.svg)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { VIEWBOX, SHAPES, DECOR } from '../js/map-geo.js';
import { TERRITORIES, REGION_BY_ID, PLAYER_COLORS } from '../js/map-data.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const [, , W, H] = VIEWBOX.split(' ').map(Number);
const owners = process.argv.includes('--players');

function svg() {
  const terr = TERRITORIES.map((t, i) => {
    const fill = owners ? PLAYER_COLORS[i % PLAYER_COLORS.length].hex : REGION_BY_ID[t.region].tint;
    return `<path id="${t.id}" d="${SHAPES[t.id].d}" fill="${fill}" stroke="#fff" stroke-width="1.6" stroke-linejoin="round" fill-rule="evenodd"/>`;
  }).join('');
  const labels = TERRITORIES.map((t, i) => {
    const { x, y } = SHAPES[t.id].label;
    const c = owners ? PLAYER_COLORS[i % PLAYER_COLORS.length].hex : '#5b6470';
    return `<g><circle cx="${x}" cy="${y}" r="13" fill="${c}" stroke="#fff" stroke-width="2.5"/>` +
      `<text x="${x}" y="${y + 5}" text-anchor="middle" font-family="system-ui,sans-serif" font-size="14" font-weight="700" fill="#fff">${(i % 9) + 1}</text></g>`;
  }).join('');
  const links = DECOR.links.map((l) => `<path d="${l.d}" fill="none" stroke="#7f93a8" stroke-width="2" stroke-dasharray="1 5" stroke-linecap="round"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${VIEWBOX}" width="${W}" height="${H}">` +
    `<path d="${DECOR.sea}" fill="#f4f7fa"/>` +
    `<path d="${DECOR.graticule}" fill="none" stroke="#e3e9ef" stroke-width="1"/>` +
    links + terr + labels + `</svg>`;
}

const out = svg();
fs.mkdirSync(path.join(ROOT, 'assets'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'assets', owners ? 'preview-players.svg' : 'preview.svg'), out);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: W, height: H } });
await page.setContent(`<html><body style="margin:0">${out}</body></html>`);
await page.screenshot({ path: path.join(ROOT, 'assets', owners ? 'preview-players.png' : 'preview.png') });
if (process.argv.includes('--iphone')) {
  const p2 = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await p2.setContent(`<html><body style="margin:0;background:#f4f7fa">${out.replace(`width="${W}" height="${H}"`, 'width="390" height="844"')}</body></html>`);
  await p2.screenshot({ path: path.join(ROOT, 'assets', 'preview-iphone.png') });
}
await browser.close();
console.log('ok');
