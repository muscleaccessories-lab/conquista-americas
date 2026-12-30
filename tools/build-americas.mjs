#!/usr/bin/env node
// Gera js/maps/americas-geo.js a partir do Natural Earth (domínio público).
//
// Uso:  cd tools && npm install && node build-americas.mjs
// Dependências (só de build, em tools/node_modules): topojson-server,
// topojson-simplify, topojson-client. Servem para unir estados em territórios
// sem contornos internos e para simplificar preservando as fronteiras
// compartilhadas (sem frestas entre territórios vizinhos).
//
// Fonte: ne_10m_admin_1_states_provinces.geojson (Natural Earth, domínio
// público). Baixado para tools/cache/ e tratado como dado não confiável:
// apenas JSON.parse e leitura de números/strings, nada é executado.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { topology } from 'topojson-server';
import { presimplify, simplify } from 'topojson-simplify';
import { merge } from 'topojson-client';
import { TERRITORIES, SEA_LINKS } from '../js/maps/americas-data.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const CACHE = path.join(HERE, 'cache');
const SRC_URL =
  'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_1_states_provinces.geojson';
const SRC_FILE = path.join(CACHE, 'ne_10m_admin_1_states_provinces.geojson');
const OUT_FILE = path.join(ROOT, 'js', 'maps', 'americas-geo.js');
const MAX_BYTES = 150 * 1024;
const TARGET_BYTES = 135 * 1024;

// ---------------------------------------------------------------- dados
async function loadSource() {
  if (!fs.existsSync(SRC_FILE)) {
    fs.mkdirSync(CACHE, { recursive: true });
    console.log('baixando', SRC_URL);
    const res = await fetch(SRC_URL);
    if (!res.ok) throw new Error(`download falhou: HTTP ${res.status}`);
    fs.writeFileSync(SRC_FILE, Buffer.from(await res.arrayBuffer()));
  }
  const json = JSON.parse(fs.readFileSync(SRC_FILE, 'utf8'));
  if (!json || !Array.isArray(json.features)) throw new Error('GeoJSON inesperado');
  return json.features;
}

// ---------------------------------------------------------- agrupamento
const set = (s) => new Set(s.split('|'));
const US_WEST = set('Washington|Oregon|California|Nevada|Idaho|Montana|Wyoming|Utah|Colorado|Arizona|New Mexico');
const US_CENTER = set('North Dakota|South Dakota|Nebraska|Kansas|Oklahoma|Texas|Minnesota|Iowa|Missouri|Arkansas|Louisiana');
const CA_NW = set('Yukon|Northwest Territories|Nunavut');
const CA_W = set('British Columbia|Alberta|Saskatchewan|Manitoba');
const MX_N = set('Baja California|Baja California Sur|Sonora|Chihuahua|Coahuila|Nuevo León|Tamaulipas|Sinaloa|Durango|Zacatecas|San Luis Potosí');
const AR_PAT = set('Neuquén|Río Negro|Chubut|Santa Cruz|Tierra del Fuego|La Pampa');
// Regiões oficiais do IBGE (por sigla ISO 3166-2).
const BR = {
  'br-norte': 'AC AM RR RO PA AP TO',
  'br-nordeste': 'MA PI CE RN PB PE AL SE BA',
  'br-centro-oeste': 'MT MS GO DF',
  'br-sudeste': 'SP RJ MG ES',
  'br-sul': 'PR SC RS',
};
const BR_BY_UF = {};
for (const [t, ufs] of Object.entries(BR)) for (const uf of ufs.split(' ')) BR_BY_UF[uf] = t;

const BY_COUNTRY = {
  GRL: 'groenlandia',
  GTM: 'america-central', BLZ: 'america-central', SLV: 'america-central', HND: 'america-central',
  NIC: 'america-central', CRI: 'america-central', PAN: 'america-central',
  CUB: 'cuba-antilhas', USG: 'cuba-antilhas', JAM: 'cuba-antilhas', HTI: 'cuba-antilhas',
  DOM: 'cuba-antilhas', PRI: 'cuba-antilhas', BHS: 'cuba-antilhas', TCA: 'cuba-antilhas',
  VIR: 'pequenas-antilhas', VGB: 'pequenas-antilhas', AIA: 'pequenas-antilhas', MAF: 'pequenas-antilhas',
  SXM: 'pequenas-antilhas', BLM: 'pequenas-antilhas', KNA: 'pequenas-antilhas', ATG: 'pequenas-antilhas',
  MSR: 'pequenas-antilhas', DMA: 'pequenas-antilhas', LCA: 'pequenas-antilhas', VCT: 'pequenas-antilhas',
  GRD: 'pequenas-antilhas', BRB: 'pequenas-antilhas', TTO: 'pequenas-antilhas',
  ABW: 'pequenas-antilhas', CUW: 'pequenas-antilhas',
  GUY: 'guianas', SUR: 'guianas',
  COL: 'colombia', VEN: 'venezuela', ECU: 'equador', PER: 'peru',
  BOL: 'bolivia', PRY: 'paraguai', CHL: 'chile', URY: 'uruguai',
};

function assign(p) {
  const c = p.adm0_a3;
  const n = p.name;
  if (c === 'USA') {
    if (n === 'Alaska') return 'alasca';
    if (n === 'Hawaii') return null;
    if (US_WEST.has(n)) return 'eua-oeste';
    if (US_CENTER.has(n)) return 'eua-centro';
    return 'eua-leste';
  }
  if (c === 'CAN') return CA_NW.has(n) ? 'noroeste-canada' : CA_W.has(n) ? 'oeste-canada' : 'leste-canada';
  if (c === 'MEX') return MX_N.has(n) ? 'mexico-norte' : 'mexico-sul';
  if (c === 'ARG') return AR_PAT.has(n) ? 'patagonia' : 'argentina-norte';
  if (c === 'BRA') return BR_BY_UF[String(p.iso_3166_2 || '').replace('BR-', '')] || null;
  if (c === 'FRA') {
    if (n === 'Guyane française') return 'guianas';
    if (n === 'Guadeloupe' || n === 'Martinique') return 'pequenas-antilhas';
    return null;
  }
  if (c === 'NLD') return ['Bonaire', 'St. Eustatius', 'Saba'].includes(n) ? 'pequenas-antilhas' : null;
  return BY_COUNTRY[c] || null;
}

// ------------------------------------------------------------- projeção
// Azimutal equivalente de Lambert centrada nas Américas, girada no plano
// para deixar o continente mais alto e estreito (bom para iPhone em retrato).
const LON0 = -82, LAT0 = 14, ROT = Number(process.env.ROT ?? 12); // graus
const R = 6371;
const rad = Math.PI / 180;
const sinL0 = Math.sin(LAT0 * rad), cosL0 = Math.cos(LAT0 * rad);
const cr = Math.cos(ROT * rad), sr = Math.sin(ROT * rad);
function project([lon, lat]) {
  const l = (lon - LON0) * rad, f = lat * rad;
  const k = Math.sqrt(2 / (1 + sinL0 * Math.sin(f) + cosL0 * Math.cos(f) * Math.cos(l)));
  const x = R * k * Math.cos(f) * Math.sin(l);
  const y = -R * k * (cosL0 * Math.sin(f) - sinL0 * Math.cos(f) * Math.cos(l)); // y para baixo
  return [x * cr - y * sr, x * sr + y * cr];
}

// --------------------------------------------------------- geometria 2D
const ringArea = (r) => {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]);
  return a / 2;
};
const ringCentroid = (r) => {
  let x = 0, y = 0, a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const f = r[j][0] * r[i][1] - r[i][0] * r[j][1];
    x += (r[j][0] + r[i][0]) * f; y += (r[j][1] + r[i][1]) * f; a += f;
  }
  return a ? [x / (3 * a), y / (3 * a)] : r[0];
};
const geoRingMean = (r) => [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];

// Polo de inacessibilidade (algoritmo polylabel, versão compacta).
function pointToPolyDist(x, y, poly) {
  let inside = false, min = Infinity;
  for (const ring of poly) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j];
      if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
      let dx = b[0] - a[0], dy = b[1] - a[1], px = a[0], py = a[1];
      if (dx || dy) {
        const t = Math.max(0, Math.min(1, ((x - px) * dx + (y - py) * dy) / (dx * dx + dy * dy)));
        px += dx * t; py += dy * t;
      }
      min = Math.min(min, (x - px) ** 2 + (y - py) ** 2);
    }
  }
  return (inside ? 1 : -1) * Math.sqrt(min);
}
function polylabel(poly, precision = 0.5) {
  const xs = poly[0].map((p) => p[0]), ys = poly[0].map((p) => p[1]);
  const minX = Math.min(...xs), minY = Math.min(...ys), maxX = Math.max(...xs), maxY = Math.max(...ys);
  const size = Math.min(maxX - minX, maxY - minY);
  if (!size) return [minX, minY];
  const cell = (x, y, h) => { const d = pointToPolyDist(x, y, poly); return { x, y, h, d, max: d + h * Math.SQRT2 }; };
  const queue = [];
  for (let x = minX; x < maxX; x += size) for (let y = minY; y < maxY; y += size) queue.push(cell(x + size / 2, y + size / 2, size / 2));
  const c0 = ringCentroid(poly[0]);
  let best = cell(c0[0], c0[1], 0);
  while (queue.length) {
    queue.sort((a, b) => a.max - b.max);
    const c = queue.pop();
    if (c.d > best.d) best = c;
    if (c.max - best.d <= precision) continue;
    const h = c.h / 2;
    queue.push(cell(c.x - h, c.y - h, h), cell(c.x + h, c.y - h, h), cell(c.x - h, c.y + h, h), cell(c.x + h, c.y + h, h));
  }
  return [best.x, best.y];
}

// ------------------------------------------- 1. ler, agrupar e projetar
const features = await loadSource();
const terrIds = new Set(TERRITORIES.map((t) => t.id));
const parts = []; // { terr, ringsGeo }
for (const f of features) {
  const p = f.properties || {};
  const terr = assign(p);
  if (!terr || !f.geometry) continue;
  if (!terrIds.has(terr)) throw new Error('território desconhecido ' + terr);
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [];
  for (const poly of polys) {
    const [lon, lat] = geoRingMean(poly[0]);
    if (lon > -20 && terr !== 'groenlandia') continue; // nada a leste
    if (lon < -169 || lon > 0) continue; // Aleutas além de 180°
    if (lat > 73.5 && terr !== 'groenlandia') continue; // arquipélago ártico (polui o topo)
    if (lon < -84 && lat < 5) continue; // Galápagos, Juan Fernández, Páscoa
    if (terr === 'colombia' && lon < -79.5 && lat > 10) continue; // San Andrés
    parts.push({ terr, geo: poly });
  }
}

// ------------------------------- 2. ampliação esquemática das Antilhas
// Ilhas = componentes conexos (polígonos que compartilham vértice).
const SCHEMATIC = new Set(['cuba-antilhas', 'pequenas-antilhas']);
const sch = parts.filter((p) => SCHEMATIC.has(p.terr));
const parent = sch.map((_, i) => i);
const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
const owner = new Map();
sch.forEach((p, i) => {
  for (const ring of p.geo) for (const [x, y] of ring) {
    const k = x.toFixed(5) + ',' + y.toFixed(5);
    if (owner.has(k)) parent[find(i)] = find(owner.get(k)); else owner.set(k, i);
  }
});
const comps = new Map();
sch.forEach((p, i) => { const r = find(i); if (!comps.has(r)) comps.set(r, []); comps.get(r).push(p); });
for (const p of parts) p.xy = p.geo.map((r) => r.map(project));

const CLUSTER_GAP = Number(process.env.GAP ?? 20);
// Agrupa ilhas muito próximas (< CLUSTER_GAP km) num só bloco, que é ampliado em
// torno do próprio centro (assim ilhotas satélites não engolem a ilha-mãe).
const bboxOf = (rings) => {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const r of rings) for (const [x, y] of r) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
  return b;
};
const near = (a, b, g) => a[0] - g <= b[2] && b[0] - g <= a[2] && a[1] - g <= b[3] && b[1] - g <= a[3];
const units = [...comps.values()].map((members) => ({ members, terr: members[0].terr, bb: bboxOf(members.map((m) => m.xy[0])) }));
const up = units.map((_, i) => i);
const ufind = (i) => (up[i] === i ? i : (up[i] = ufind(up[i])));
for (let i = 0; i < units.length; i++) for (let j = i + 1; j < units.length; j++) {
  if (units[i].terr === units[j].terr && near(units[i].bb, units[j].bb, CLUSTER_GAP)) up[ufind(i)] = ufind(j);
}
const clusterMap = new Map();
units.forEach((u, i) => { const r = ufind(i); if (!clusterMap.has(r)) clusterMap.set(r, []); clusterMap.get(r).push(...u.members); });
const clusters = [...clusterMap.values()].map((members) => {
  let A = 0, cx = 0, cy = 0;
  for (const m of members) { const a = Math.abs(ringArea(m.xy[0])); const c = ringCentroid(m.xy[0]); A += a; cx += c[0] * a; cy += c[1] * a; }
  const terr = members[0].terr;
  // fator alvo por área (km²): ilhas grandes crescem pouco, pequenas muito
  const k = A > 20000 ? 1.3 : A > 3000 ? 1.8 : terr === 'pequenas-antilhas' ? 5 : 2.6;
  return { members, terr, A, c: [cx / A, cy / A], k, orig: members.map((m) => m.xy) };
}).filter((c) => c.A > 0);

// Pequenas Antilhas: além de ampliar cada ilha, o arco inteiro é "aberto"
// radialmente a partir de um ponto no mar do Caribe (as ilhas se afastam umas
// das outras rumo ao Atlântico), para caberem ilhas maiores sem encostar.
// Trinidad (colada à Venezuela) e Aruba/Curaçao/Bonaire ficam no lugar.
const ARC_PIVOT = project([-66.5, 14.5]);
const ARC_SPREAD = 1.4;
for (const cl of clusters) {
  cl.t = [0, 0];
  if (cl.terr !== 'pequenas-antilhas') continue;
  const [lon, lat] = geoRingMean(cl.members[0].geo[0]);
  if (lon < -67.5 || (lat < 10.9 && cl.A > 2000)) continue;
  cl.t = [(cl.c[0] - ARC_PIVOT[0]) * (ARC_SPREAD - 1), (cl.c[1] - ARC_PIVOT[1]) * (ARC_SPREAD - 1)];
}
const applyScale = (cl) => cl.members.forEach((m, i) => {
  m.xy = cl.orig[i].map((r) => r.map(([x, y]) => [cl.c[0] + cl.t[0] + (x - cl.c[0]) * cl.k, cl.c[1] + cl.t[1] + (y - cl.c[1]) * cl.k]));
});
// Obstáculos: polígonos não ampliados perto do Caribe (continente, Trinidad etc.).
const obstacles = parts.filter((p) => !SCHEMATIC.has(p.terr)).map((p) => ({ rings: [p.xy[0]], bb: bboxOf([p.xy[0]]) }));
const MARGIN = 6; // km de mar mínimo entre blocos
function tooClose(ra, rb) {
  const m2 = MARGIN * MARGIN;
  for (const r of ra) for (const p of r) for (const s of rb) for (const q of s) if ((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 < m2) return true;
  return false;
}
// Reduz o fator de quem encosta em outro bloco ou no continente (mínimo x1).
for (let iter = 0; iter < 40; iter++) {
  clusters.forEach(applyScale);
  const geo = clusters.map((cl) => ({ rings: cl.members.map((m) => m.xy[0]), bb: bboxOf(cl.members.map((m) => m.xy[0])) }));
  const shrink = new Set();
  for (let i = 0; i < clusters.length; i++) {
    for (let j = i + 1; j < clusters.length; j++) {
      if (near(geo[i].bb, geo[j].bb, MARGIN) && tooClose(geo[i].rings, geo[j].rings)) {
        // encolhe só o bloco mais ampliado (ou os dois, se empatados)
        const ki = clusters[i].k, kj = clusters[j].k;
        if (ki >= kj - 0.01) shrink.add(i);
        if (kj >= ki - 0.01) shrink.add(j);
      }
    }
    for (const o of obstacles) if (near(geo[i].bb, o.bb, MARGIN) && tooClose(geo[i].rings, o.rings)) shrink.add(i);
  }
  const changed = [...shrink].filter((i) => clusters[i].k > 1);
  if (!changed.length) break;
  for (const i of changed) clusters[i].k = Math.max(1, clusters[i].k * 0.9);
}
clusters.forEach(applyScale);
if (process.env.DEBUG) for (const c of clusters) console.log(c.terr, Math.round(c.A), c.k.toFixed(2), geoRingMean(c.members[0].geo[0]).map((v) => v.toFixed(1)).join(","));
const schematicNotes = clusters.filter((c) => c.k > 1.001).map((c) => c.k);
const kRange = schematicNotes.length ? [Math.min(...schematicNotes), Math.max(...schematicNotes)] : [1, 1];
console.log(`blocos de ilhas: ${clusters.length}, ampliados: ${schematicNotes.length}, fatores x${kRange[0].toFixed(1)} a x${kRange[1].toFixed(1)}`);

// --------------------------------------------- 3. enquadramento (viewBox)
let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
for (const p of parts) for (const [x, y] of p.xy[0]) {
  minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
}
const H = 1600, PAD = 24;
const S = (H - 2 * PAD) / (maxY - minY);
const W = Math.ceil((maxX - minX) * S + 2 * PAD);
const toView = ([x, y]) => [(x - minX) * S + PAD, (y - minY) * S + PAD];
const KM_PER_UNIT = 1 / S;

// ------------------------------- 4. topologia, simplificação e união
const geomObjs = {};
for (const t of terrIds) geomObjs[t] = { type: 'GeometryCollection', geometries: [] };
for (const p of parts) {
  geomObjs[p.terr].geometries.push({ type: 'Polygon', coordinates: p.xy.map((r) => r.map(toView)) });
}
const topo = topology(geomObjs, 1e6);
const pre = presimplify(topo);

const fmt = (n) => { const s = (n / 10).toFixed(1).replace(/\.0$/, ''); return s.replace(/^(-?)0\./, '$1.'); };
function ringToPath(ring) {
  const pts = ring.map(([x, y]) => [Math.round(x * 10), Math.round(y * 10)]);
  const out = [];
  for (const q of pts) if (!out.length || q[0] !== out[out.length - 1][0] || q[1] !== out[out.length - 1][1]) out.push(q);
  if (out.length > 1 && out[0][0] === out.at(-1)[0] && out[0][1] === out.at(-1)[1]) out.pop();
  if (out.length < 3) return '';
  let s = 'M' + fmt(out[0][0]) + ' ' + fmt(out[0][1]) + 'l';
  let prev = out[0], first = true;
  for (let i = 1; i < out.length; i++) {
    const dx = fmt(out[i][0] - prev[0]), dy = fmt(out[i][1] - prev[1]);
    s += (first || dx[0] === '-' ? '' : ' ') + dx + (dy[0] === '-' ? '' : ' ') + dy;
    first = false; prev = out[i];
  }
  return s + 'z';
}

function buildShapes(minWeight) {
  const simp = simplify(pre, minWeight);
  const shapes = {};
  for (const t of terrIds) {
    const g = merge(simp, simp.objects[t].geometries);
    const polys = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates)
      .map((poly) => poly.filter((r, i) => r.length >= 4 && Math.abs(ringArea(r)) > (i === 0 ? 0 : 6)))
      .filter((poly) => poly.length);
    const minArea = SCHEMATIC.has(t) ? 2 : 5; // unidades² do viewBox
    let kept = polys.filter((poly) => Math.abs(ringArea(poly[0])) >= minArea);
    if (!kept.length) kept = polys;
    kept.sort((a, b) => Math.abs(ringArea(b[0])) - Math.abs(ringArea(a[0])));
    shapes[t] = { polys: kept, d: kept.map((poly) => poly.map(ringToPath).join('')).join('') };
  }
  return shapes;
}

// ----------------------------------------------------- 5. ligações por mar
// Pontos de referência (lon, lat); a ponta de cada ligação é o vértice do
// território mais próximo dessa referência (já com a ampliação aplicada).
const LINK_HINTS = {
  'groenlandia|noroeste-canada': [[-56, 72.5], [-71, 70.5]],
  'groenlandia|leste-canada': [[-46, 61.5], [-61.5, 57.5]],
  'noroeste-canada|leste-canada': [[-68, 62.6], [-70, 61]],
  'eua-leste|cuba-antilhas': [[-80.4, 25.4], [-81.2, 23.1]],
  'mexico-sul|cuba-antilhas': [[-86.8, 21.4], [-84.9, 21.9]],
  'cuba-antilhas|pequenas-antilhas': [[-65.6, 18.0], [-64.7, 17.75]],
  'pequenas-antilhas|venezuela': [[-61.7, 12.1], [-63.8, 10.7]],
};
// Ponto de referência em vista; nas Pequenas Antilhas aplica a mesma abertura do arco.
const hintView = (lonlat, terr) => {
  let p = project(lonlat);
  if (terr === 'pequenas-antilhas' && lonlat[0] > -67.5 && lonlat[1] > 11) {
    p = [p[0] + (p[0] - ARC_PIVOT[0]) * (ARC_SPREAD - 1), p[1] + (p[1] - ARC_PIVOT[1]) * (ARC_SPREAD - 1)];
  }
  return toView(p);
};
function nearestPoly(polys, pt) {
  let best = polys[0], bd = Infinity;
  for (const poly of polys) for (const [x, y] of poly[0]) {
    const d = (x - pt[0]) ** 2 + (y - pt[1]) ** 2;
    if (d < bd) { bd = d; best = poly; }
  }
  return best;
}
// Par de vértices mais próximos entre dois anéis.
function closestPair(ra, rb) {
  let best = null, bd = Infinity;
  for (const p of ra) for (const q of rb) {
    const d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2;
    if (d < bd) { bd = d; best = [p, q]; }
  }
  return best;
}
const r1 = (n) => Math.round(n * 10) / 10;
function buildLinks(shapes) {
  return SEA_LINKS.map(([a, b]) => {
    const hints = LINK_HINTS[`${a}|${b}`];
    if (!hints) throw new Error(`sem referência para a ligação ${a}-${b}`);
    // a referência escolhe a ilha/costa; a ligação une os pontos mais próximos dela
    const ha = hintView(hints[0], a), hb = hintView(hints[1], b);
    const ra = nearestPoly(shapes[a].polys, ha)[0], rb = nearestPoly(shapes[b].polys, hb)[0];
    const near = (r, h, k) => r.filter((v) => (v[0] - h[0]) ** 2 + (v[1] - h[1]) ** 2 <= k);
    // restringe a costa a ~40 unidades da referência (evita ligar pelo lado errado)
    let [p, q] = closestPair(near(ra, ha, 1600).length ? near(ra, ha, 1600) : ra, near(rb, hb, 1600).length ? near(rb, hb, 1600) : rb);
    const dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy) || 1;
    const gap = len < 15 ? 0 : Math.min(4, len * 0.12); // afasta as pontas da costa
    p = [p[0] + (dx / len) * gap, p[1] + (dy / len) * gap];
    q = [q[0] - (dx / len) * gap, q[1] - (dy / len) * gap];
    const bend = Math.max(len < 15 ? 9 : 6, len * 0.22); // ligações curtas viram um arco visível
    const c = [(p[0] + q[0]) / 2 + (dy / len) * bend, (p[1] + q[1]) / 2 - (dx / len) * bend];
    return { a, b, d: `M${r1(p[0])} ${r1(p[1])}Q${r1(c[0])} ${r1(c[1])} ${r1(q[0])} ${r1(q[1])}` };
  });
}

// ------------------------------------------------------------ 6. retícula
function buildGraticule() {
  const segs = [];
  const inside = ([x, y]) => x >= 0 && y >= 0 && x <= W && y <= H;
  const line = (pts) => {
    let cur = [];
    const flush = () => { if (cur.length > 1) segs.push('M' + cur.map(([x, y]) => `${Math.round(x)} ${Math.round(y)}`).join('L')); cur = []; };
    for (const ll of pts) { const v = toView(project(ll)); if (inside(v)) cur.push(v); else flush(); }
    flush();
  };
  for (let lon = -180; lon <= 0; lon += 20) { const pts = []; for (let lat = -60; lat <= 80; lat += 4) pts.push([lon, lat]); line(pts); }
  for (let lat = -40; lat <= 80; lat += 20) { const pts = []; for (let lon = -180; lon <= 0; lon += 4) pts.push([lon, lat]); line(pts); }
  return segs.join('');
}

// ----------------------------------------- 7. rótulos (número de exércitos)
// Para alguns territórios o rótulo vai para perto de um ponto preferido
// (lon, lat): na ilha mais próxima dele e, dentro dela, no ponto mais próximo
// que ainda esteja bem afastado da costa (>= 60% da folga máxima).
const LABEL_NEAR = { 'pequenas-antilhas': [-61.4, 15.9], 'cuba-antilhas': [-79.2, 21.9] };
function labelFor(t, polys) {
  let poly = polys[0];
  const pref = LABEL_NEAR[t] && hintView(LABEL_NEAR[t], t);
  if (pref) {
    const dist = (pl) => { const c = ringCentroid(pl[0]); return (c[0] - pref[0]) ** 2 + (c[1] - pref[1]) ** 2; };
    poly = polys.reduce((best, pl) => (dist(pl) < dist(best) ? pl : best), polys[0]);
  }
  let [x, y] = polylabel(poly, 0.3);
  if (pref) {
    const dmax = pointToPolyDist(x, y, poly);
    const xs = poly[0].map((p) => p[0]), ys = poly[0].map((p) => p[1]);
    let bd = Infinity;
    for (let gx = Math.min(...xs); gx <= Math.max(...xs); gx += 0.5) {
      for (let gy = Math.min(...ys); gy <= Math.max(...ys); gy += 0.5) {
        const dd = (gx - pref[0]) ** 2 + (gy - pref[1]) ** 2;
        if (dd < bd && pointToPolyDist(gx, gy, poly) >= 0.6 * dmax) { bd = dd; x = gx; y = gy; }
      }
    }
  }
  return { x: r1(x), y: r1(y) };
}

// ------------------------------------------------------------- 8. escrita
function render(minWeight) {
  const shapes = buildShapes(minWeight);
  const out = {};
  for (const t of TERRITORIES) out[t.id] = { d: shapes[t.id].d, label: labelFor(t.id, shapes[t.id].polys) };
  const decor = { sea: `M0 0H${W}V${H}H0z`, graticule: buildGraticule(), links: buildLinks(shapes) };
  const header = `// GERADO por tools/build-americas.mjs — não editar à mão.
// Fonte: Natural Earth 1:10m admin-1 (domínio público, naturalearthdata.com).
// Projeção: azimutal equivalente de Lambert centrada em ${LON0}°, ${LAT0}°,
// girada ${ROT}° no plano; 1 unidade ≈ ${KM_PER_UNIT.toFixed(1)} km.
// Ártico canadense acima de 73,5°N, Havaí, Galápagos e ilhas oceânicas omitidos.
// AMPLIAÇÃO ESQUEMÁTICA: as Grandes e Pequenas Antilhas foram ampliadas em
// torno do centro de cada ilha ou grupo de ilhotas (alvo x1,3 nas maiores,
// x1,8 nas médias, x2,6 a x5 nas pequenas; reduzido onde encostaria em
// outra ilha ou no continente; fatores usados: x${kRange[0].toFixed(1)} a x${kRange[1].toFixed(1)}).
// O arco das Pequenas Antilhas foi aberto x${ARC_SPREAD} a partir do mar do
// Caribe (posições aproximadas). O tamanho dessas ilhas NÃO é real; é só para ficarem visíveis e tocáveis.
`;
  const body =
    `export const VIEWBOX = '0 0 ${W} ${H}';\n` +
    `export const SHAPES = {\n` +
    TERRITORIES.map((t) => `  '${t.id}': { label: { x: ${out[t.id].label.x}, y: ${out[t.id].label.y} }, d: '${out[t.id].d}' },`).join('\n') +
    `\n};\nexport const DECOR = {\n  sea: '${decor.sea}',\n  graticule: '${decor.graticule}',\n  links: [\n` +
    decor.links.map((l) => `    { a: '${l.a}', b: '${l.b}', d: '${l.d}' },`).join('\n') +
    `\n  ],\n};\n`;
  return header + body;
}

// Procura o menor limiar de simplificação que cabe no orçamento de bytes.
let lo = 0.01, hi = 20, best = null;
for (let i = 0; i < 18; i++) {
  const mid = Math.sqrt(lo * hi);
  const txt = render(mid);
  if (Buffer.byteLength(txt) <= TARGET_BYTES) { best = { txt, w: mid }; hi = mid; } else lo = mid;
}
if (!best) throw new Error('não coube no orçamento');
if (Buffer.byteLength(best.txt) > MAX_BYTES) throw new Error('arquivo grande demais');
fs.writeFileSync(OUT_FILE, best.txt);
console.log(`js/maps/americas-geo.js: ${(Buffer.byteLength(best.txt) / 1024).toFixed(1)} KB, viewBox 0 0 ${W} ${H}, limiar ${best.w.toFixed(3)}, ilhas ampliadas: ${schematicNotes.length}`);
