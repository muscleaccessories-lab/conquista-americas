#!/usr/bin/env node
// Checagem automática de js/map-geo.js. Uso: node tools/check-geo.mjs
// Sai com código 1 se algo falhar.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VIEWBOX, SHAPES, DECOR } from '../js/map-geo.js';
import { TERRITORIES, SEA_LINKS } from '../js/map-data.js';

const FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'js', 'map-geo.js');
const errors = [];
const fail = (m) => errors.push(m);

// Converte um "d" (M/L/l/z, absoluto ou relativo) em anéis de pontos.
function parseRings(d) {
  const rings = [];
  const tokens = d.match(/[MmLlZz]|-?(?:\d+\.?\d*|\.\d+)/g) || [];
  let cmd = '', cur = null, x = 0, y = 0, i = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    if (/[A-Za-z]/.test(t)) {
      cmd = t; i++;
      if (cmd === 'z' || cmd === 'Z') { if (cur) rings.push(cur); cur = null; }
      continue;
    }
    const a = Number(tokens[i]), b = Number(tokens[i + 1]); i += 2;
    if (cmd === 'M' || cmd === 'm') {
      if (cur) rings.push(cur);
      if (cmd === 'm') { x += a; y += b; } else { x = a; y = b; }
      cur = [[x, y]]; cmd = cmd === 'm' ? 'l' : 'L';
    } else if (cmd === 'l') { x += a; y += b; cur.push([x, y]); } else if (cmd === 'L') { x = a; y = b; cur.push([x, y]); }
  }
  if (cur) rings.push(cur);
  return rings;
}
const inside = (px, py, rings) => {
  let c = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i], b = r[j];
    if ((a[1] > py) !== (b[1] > py) && px < ((b[0] - a[0]) * (py - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
};

const vb = VIEWBOX.split(' ').map(Number);
if (vb.length !== 4 || vb.some((n) => !Number.isFinite(n)) || vb[0] !== 0 || vb[1] !== 0) fail(`VIEWBOX inválido: ${VIEWBOX}`);
const [, , W, H] = vb;
if (!(H > W)) fail(`mapa deveria ser em retrato (alto e estreito): ${W}x${H}`);

const ids = new Set(TERRITORIES.map((t) => t.id));
if (ids.size !== 29) fail(`map-data.js deveria ter 29 territórios, tem ${ids.size}`);
for (const id of Object.keys(SHAPES)) if (!ids.has(id)) fail(`SHAPES tem id desconhecido: ${id}`);
for (const id of ids) {
  const s = SHAPES[id];
  if (!s) { fail(`falta SHAPES['${id}']`); continue; }
  if (typeof s.d !== 'string' || !/^M/.test(s.d)) { fail(`${id}: d vazio ou inválido`); continue; }
  const { x, y } = s.label || {};
  if (!Number.isFinite(x) || !Number.isFinite(y)) { fail(`${id}: label sem x/y`); continue; }
  if (x < 0 || y < 0 || x > W || y > H) fail(`${id}: label fora do viewBox (${x}, ${y})`);
  const rings = parseRings(s.d);
  for (const r of rings) for (const [px, py] of r) {
    if (px < 0 || py < 0 || px > W || py > H) { fail(`${id}: ponto fora do viewBox (${px}, ${py})`); break; }
  }
  if (!inside(x, y, rings)) fail(`${id}: label fora do próprio território`);
}

if (typeof DECOR?.graticule !== 'string') fail('DECOR.graticule ausente');
const links = DECOR?.links || [];
for (const [a, b] of SEA_LINKS) {
  const l = links.find((k) => (k.a === a && k.b === b) || (k.a === b && k.b === a));
  if (!l) fail(`falta DECOR.links para ${a}–${b}`);
  else if (!/^M[\d.\s-]+Q[\d.\s-]+$/.test(l.d)) fail(`DECOR.links ${a}–${b}: d inesperado`);
}
if (links.length !== SEA_LINKS.length) fail(`DECOR.links tem ${links.length}, esperado ${SEA_LINKS.length}`);

const bytes = fs.statSync(FILE).size;
if (bytes >= 150 * 1024) fail(`map-geo.js tem ${(bytes / 1024).toFixed(1)} KB (limite 150 KB)`);

if (errors.length) {
  console.error('FALHOU:\n- ' + errors.join('\n- '));
  process.exit(1);
}
console.log(`ok: 29 territórios, ${links.length} ligações, viewBox ${VIEWBOX}, ${(bytes / 1024).toFixed(1)} KB`);
