#!/usr/bin/env node
// Gera js/maps/brasil-geo.js (Natural Earth 1:10m admin-1). Uso: cd tools && npm install && node build-brasil.mjs
import * as G from './lib/geo.mjs';
import { TERRITORIES } from '../js/maps/brasil-data.js';

const ids = TERRITORIES.map((t) => t.id);
const rad = Math.PI / 180;
// Lambert azimutal equivalente em (-54, -15).
const L0 = -54, F0 = -15;
function project([lon, lat]) {
  const l = (lon - L0) * rad, f = lat * rad, s0 = Math.sin(F0 * rad), c0 = Math.cos(F0 * rad);
  const k = Math.sqrt(2 / (1 + s0 * Math.sin(f) + c0 * Math.cos(f) * Math.cos(l)));
  return [6371 * k * Math.cos(f) * Math.sin(l), -6371 * k * (c0 * Math.sin(f) - s0 * Math.cos(f) * Math.cos(l))];
}
const parts = [];
for (const f of await G.loadAdmin1()) {
  const p = f.properties || {};
  if (p.adm0_a3 !== 'BRA') continue;
  const uf = String(p.iso_3166_2 || '').replace('BR-', '').toLowerCase();
  if (!ids.includes(uf)) continue;
  for (const poly of G.polysOf(f.geometry)) {
    if (G.ringMean(poly[0])[0] > -34) continue; // Noronha, Trindade, São Pedro e São Paulo
    parts.push({ terr: uf, rings: poly.map((r) => r.map(project)) });
  }
}

// DF e MG são vizinhos (divisa curta no sudeste do DF), mas na fonte só se tocam num
// ponto P. O canto de Goiás ao norte de P é dado ao DF para a divisa ter comprimento
// visível: GO "... n2 n1 P a1 a2 ..." vira "... n2 a2 ..." e o DF ganha n2 n1.
{
  const ringOf = (t) => parts.find((p) => p.terr === t && p.rings[0].length > 20).rings;
  const d = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const open = (r) => r.slice(0, -1);
  const df = open(ringOf('df')[0]), mg = new Set(parts.filter((p) => p.terr === 'mg').flatMap((p) => p.rings[0].map(String)));
  const P = df.find((p) => mg.has(String(p)));
  const inDf = new Set(df.map(String));
  let go = open(ringOf('go')[0]);
  // roda/inverte o anel de Goiás para começar em P, com o lado norte do DF logo a seguir
  const at = go.map((p, i) => (String(p) === String(P) ? i : -1)).filter((i) => i >= 0);
  let seq = null;
  for (const i of at) for (const dir of [1, -1]) {
    const r = go.map((_, k) => go[(((i + dir * k) % go.length) + go.length) % go.length]);
    if (inDf.has(String(r[1])) && r[1][1] < P[1] - 0.5 && !inDf.has(String(r.at(-1)))) seq = r;
  }
  if (!seq) throw new Error('contato DF-MG mudou na fonte');
  const KM = 24;
  let a = 1; while (d(seq[a], P) < KM) a++;
  let n = seq.length - 1; while (d(seq[n], P) < KM && mg.has(String(seq[n - 1]))) n--;
  const corner = seq.slice(n); // n_k ... n1 (divisa GO-MG que passa ao DF)
  const newGo = seq.slice(a, n + 1);
  const i0 = df.findIndex((p) => String(p) === String(P)), ia = df.findIndex((p) => String(p) === String(seq[a]));
  const back = (((i0 - ia) % df.length) + df.length) % df.length < df.length / 2;
  const ring = back ? df : [...df].reverse();
  const j = ring.findIndex((p) => String(p) === String(P)), ja = ring.findIndex((p) => String(p) === String(seq[a]));
  const long = []; for (let k = j; ; k = (k + 1) % ring.length) { long.push(ring[k]); if (k === ja) break; }
  ringOf('go')[0] = [...newGo, newGo[0]];
  ringOf('df')[0] = [...long, ...corner, long[0]];
}
const topo = G.mergedTopology(ids, parts, { weight: 4, minArea: 250 });


// Ampliação esquemática: área-alvo comprime a diferença entre estados grandes e pequenos.
const FLOOR = { df: 74000, se: 62000, al: 66000, pb: 72000, rn: 72000, es: 68000, rj: 72000, pe: 98000, sc: 100000, ac: 120000 };
const k = G.cartogram(topo, (a, t) => Math.max(FLOOR[t] || 0, a ** 0.72 * 38), 40);
const { W, H, toView } = G.fit(topo, { height: 1400, pad: 30 });
const { polys } = G.simplifyToBudget(topo, ids, 80000);

const shapes = {};
for (const t of ids) shapes[t] = { d: G.polysToPath(polys[t]), label: G.labelIn(polys[t]) };
const big = Object.entries(k).filter(([, v]) => v > 1.5).sort((a, b) => b[1] - a[1]).map(([t, v]) => `${t.toUpperCase()} x${v.toFixed(1)}`);
G.writeGeo('brasil', {
  header: `Fonte: Natural Earth 1:10m admin-1 (domínio público, naturalearthdata.com).
    Projeção: azimutal equivalente de Lambert (-54, -15), seguida de cartograma contínuo.
    AMPLIAÇÃO ESQUEMÁTICA: para DF, SE, AL e outras unidades pequenas ficarem tocáveis,
    as áreas foram redistribuídas sem romper fronteiras (as vizinhanças são reais, os
    tamanhos e as posições NÃO). Fator de área em relação ao real: ${big.slice(0, 5).join(', ')},
    ${big.slice(5).join(', ')}; os estados grandes encolheram.
    A divisa DF-MG, curta na realidade e só um ponto na fonte, foi alongada em cerca de 20 km.
    Ilhas oceânicas (Fernando de Noronha, Trindade etc.) omitidas.`,
  W, H, order: TERRITORIES.map((t) => t.id), shapes, graticule: '', links: [],
});
if (process.env.DEBUG) { console.log(k); console.log([...G.sharedBorders(topo)].map(([p, l]) => `${p} ${l.toFixed(0)}`).join('; ')); }
