#!/usr/bin/env node
// Prévias de um mapa a partir de js/maps/<id>-{data,geo}.js.
// Uso: node tools/render-preview.mjs <id> [<id>...]   (precisa do Playwright global)
//   assets/<id>-regioes.png    cores das regiões + nomes
//   assets/<id>-jogadores.png  cores de jogador
//   assets/<id>-iphone.png     390 px de largura, selo de 28 px: à esquerda sem zoom, à direita zoom 4 no ponto mais denso
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { PLAYER_COLORS } from '../js/constants.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export function svgFor(data, geo, { owners = false, names = false, view, w, h, badge = 14 }) {
  const [vx, vy, vw, vh] = view || geo.VIEWBOX.split(' ').map(Number);
  const u = Math.max(vw / w, vh / h); // unidades do viewBox por px
  const tint = Object.fromEntries(data.REGIONS.map((r) => [r.id, r.tint]));
  // coloração gulosa: vizinhos nunca com a mesma cor, para as fronteiras aparecerem
  const pick = {};
  data.TERRITORIES.forEach((t, i) => {
    const used = new Set(t.adj.map((a) => pick[a]));
    const o = PLAYER_COLORS.map((_, k) => (k + i) % PLAYER_COLORS.length);
    pick[t.id] = o.find((k) => !used.has(k)) ?? o[0];
  });
  const col = (i) => PLAYER_COLORS[pick[data.TERRITORIES[i].id]].hex;
  const terr = data.TERRITORIES.map((t, i) =>
    `<path d="${geo.SHAPES[t.id].d}" fill="${owners ? col(i) : tint[t.region]}" stroke="#fff" stroke-width="1.1" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`).join('');
  const labels = data.TERRITORIES.map((t, i) => {
    const { x, y } = geo.SHAPES[t.id].label;
    return `<g transform="translate(${x} ${y}) scale(${u})"><circle r="${badge}" fill="#fff" stroke="${owners ? col(i) : '#5b6470'}" stroke-width="2.6"/>` +
      `<text y="${badge * 0.36}" text-anchor="middle" font-family="system-ui,sans-serif" font-size="${badge}" font-weight="700" fill="#1c2026">${(i % 9) + 1}</text>` +
      (names ? `<text y="${badge + 12}" text-anchor="middle" font-family="system-ui,sans-serif" font-size="11" font-weight="600" fill="#1c2026" stroke="#fff" stroke-width="2.5" paint-order="stroke">${esc(t.name)}</text>` : '') + '</g>';
  }).join('');
  const links = geo.DECOR.links.map((l) => `<path d="${l.d}" fill="none" stroke="#7f93a6" stroke-width="1.4" stroke-dasharray="1.5 4.5" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" width="${w}" height="${h}" style="background:#eaf0f5;display:block">` +
    `<path d="${geo.DECOR.sea}" fill="#eaf0f5"/><path d="${geo.DECOR.graticule}" fill="none" stroke="#cfdbe6" stroke-width=".6" opacity=".55" vector-effect="non-scaling-stroke"/>` +
    links + terr + labels + '</svg>';
}

const browser = await chromium.launch();
const shot = async (html, w, h, file, scale = 1) => {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
  await page.setContent(`<body style="margin:0;background:#fff;display:flex;gap:10px">${html}</body>`);
  await page.screenshot({ path: path.join(ROOT, 'assets', file) });
  await page.close();
};
fs.mkdirSync(path.join(ROOT, 'assets'), { recursive: true });
for (const id of process.argv.slice(2)) {
  const data = await import(`../js/maps/${id}-data.js`);
  const geo = await import(`../js/maps/${id}-geo.js`);
  const [, , W, H] = geo.VIEWBOX.split(' ').map(Number);
  const f = Math.min(1500 / W, 1300 / H), w = Math.round(W * f), h = Math.round(H * f);
  await shot(svgFor(data, geo, { names: true, w, h }), w, h, `${id}-regioes.png`);
  await shot(svgFor(data, geo, { owners: true, w, h }), w, h, `${id}-jogadores.png`);
  // iPhone: par de rótulos mais próximo define o centro do recorte com zoom 4
  const L = data.TERRITORIES.map((t) => ({ t, ...geo.SHAPES[t.id].label }));
  let bd = Infinity, c = L[0], who = '';
  for (const a of L) for (const b of L) if (a !== b) { const d = Math.hypot(a.x - b.x, a.y - b.y); if (d < bd) { bd = d; c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; who = `${a.t.id}–${b.t.id}`; } }
  const ph = 620, u = Math.max(W / 390, H / ph), z = 4;
  const fit = [W / 2 - (195 * u), H / 2 - (ph / 2) * u, 390 * u, ph * u];
  const zoom = [c.x - (195 * u) / z, c.y - ((ph / 2) * u) / z, (390 * u) / z, (ph * u) / z];
  await shot(svgFor(data, geo, { owners: true, view: fit, w: 390, h: ph }) + svgFor(data, geo, { owners: true, names: true, view: zoom, w: 390, h: ph }), 790, ph, `${id}-iphone.png`, 2);
  console.log(`${id}: rótulos mais próximos ${who}: ${(bd / u).toFixed(1)} px sem zoom em 390 px; zoom para separar 28 px: ${(28 * u / bd).toFixed(2)}`);
}
await browser.close();
