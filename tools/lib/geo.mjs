// Funções comuns dos geradores de mapas (Mundo, Brasil, Corpo). Só de build.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { topology } from 'topojson-server';
import { presimplify, simplify } from 'topojson-simplify';
import { merge, feature } from 'topojson-client';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..', '..');
const SRC_FILE = path.join(HERE, '..', 'cache', 'ne_10m_admin_1_states_provinces.geojson');
const SRC_URL =
  'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_1_states_provinces.geojson';
export const MAX_BYTES = 150 * 1024;

// Natural Earth 1:10m admin-1 (domínio público). Dado não confiável: só JSON.parse.
export async function loadAdmin1() {
  if (!fs.existsSync(SRC_FILE)) {
    fs.mkdirSync(path.dirname(SRC_FILE), { recursive: true });
    const res = await fetch(SRC_URL);
    if (!res.ok) throw new Error(`download falhou: HTTP ${res.status}`);
    fs.writeFileSync(SRC_FILE, Buffer.from(await res.arrayBuffer()));
  }
  const json = JSON.parse(fs.readFileSync(SRC_FILE, 'utf8'));
  if (!json || !Array.isArray(json.features)) throw new Error('GeoJSON inesperado');
  return json.features;
}
export const polysOf = (g) => (!g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);

// ------------------------------------------------------------ geometria 2D
export const ringArea = (r) => {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]);
  return a / 2;
};
export const ringCentroid = (r) => {
  let x = 0, y = 0, a = 0;
  const [ox, oy] = r[0];
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const px = r[j][0] - ox, py = r[j][1] - oy, qx = r[i][0] - ox, qy = r[i][1] - oy;
    const f = px * qy - qx * py;
    x += (px + qx) * f; y += (py + qy) * f; a += f;
  }
  return a ? [x / (3 * a) + ox, y / (3 * a) + oy] : r[0];
};
export const ringMean = (r) => [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
export const r1 = (n) => Math.round(n * 10) / 10;

export function pointToPolyDist(x, y, poly) {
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
// Polo de inacessibilidade: ponto do polígono mais afastado das bordas.
export function polylabel(poly, precision = 0.5) {
  const xs = poly[0].map((p) => p[0]), ys = poly[0].map((p) => p[1]);
  const minX = Math.min(...xs), minY = Math.min(...ys), maxX = Math.max(...xs), maxY = Math.max(...ys);
  const size = Math.min(maxX - minX, maxY - minY);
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
// Rótulo no polo, ou o ponto mais perto de `pref` ainda com folga >= frac da máxima.
export function labelIn(polys, pref, frac = 0.6) {
  let poly = polys[0];
  if (pref) poly = polys.reduce((b, p) => (pointToPolyDist(...pref, p) > pointToPolyDist(...pref, b) ? p : b), polys[0]);
  let [x, y] = polylabel(poly, 0.3);
  if (pref) {
    const dmax = pointToPolyDist(x, y, poly);
    const xs = poly[0].map((p) => p[0]), ys = poly[0].map((p) => p[1]);
    let bd = Infinity;
    const st = Math.max(1, (Math.max(...xs) - Math.min(...xs)) / 90);
    for (let gx = Math.min(...xs); gx <= Math.max(...xs); gx += st) for (let gy = Math.min(...ys); gy <= Math.max(...ys); gy += st) {
      const dd = (gx - pref[0]) ** 2 + (gy - pref[1]) ** 2;
      if (dd < bd && pointToPolyDist(gx, gy, poly) >= frac * dmax) { bd = dd; x = gx; y = gy; }
    }
  }
  return { x: r1(x), y: r1(y) };
}

// ------------------------------------------------------- topologia e união
// parts: [{ terr, rings }] em coordenadas planas -> topologia já unida por território.
export function mergedTopology(ids, parts, { weight, minArea }) {
  const objs = {};
  for (const t of ids) objs[t] = { type: 'GeometryCollection', geometries: [] };
  for (const p of parts) objs[p.terr].geometries.push({ type: 'Polygon', coordinates: p.rings });
  const simp = simplify(presimplify(topology(objs, 1e6)), weight);
  const out = {};
  for (const t of ids) {
    let polys = merge(simp, simp.objects[t].geometries).coordinates
      .map((poly) => poly.filter((r, i) => r.length >= 4 && Math.abs(ringArea(r)) > (i ? minArea * 2 : 0)))
      .filter((p) => p.length);
    if (!polys.length) throw new Error('território sem geometria: ' + t);
    const big = polys.filter((p) => Math.abs(ringArea(p[0])) >= minArea);
    polys = big.length ? big : polys;
    out[t] = { type: 'MultiPolygon', coordinates: polys };
  }
  return topology(out);
}
export const polysFrom = (topo, t) => {
  const g = feature(topo, topo.objects[t]).geometry;
  return polysOf(g).filter((p) => p[0].length >= 4 && Math.abs(ringArea(p[0])) > 0)
    .map((p) => p.filter((r) => r.length >= 4 && Math.abs(ringArea(r)) > 0))
    .sort((a, b) => Math.abs(ringArea(b[0])) - Math.abs(ringArea(a[0])));
};
// Pares de territórios que dividem ao menos um arco (fronteira de verdade), com o comprimento.
export function sharedBorders(topo) {
  const users = new Map();
  for (const [t, g] of Object.entries(topo.objects)) {
    const walk = (a) => { if (typeof a === 'number') { const k = a < 0 ? ~a : a; if (!users.has(k)) users.set(k, new Set()); users.get(k).add(t); } else a.forEach(walk); };
    walk(g.arcs);
  }
  const out = new Map();
  for (const [k, set] of users) {
    if (set.size < 2) continue;
    const key = [...set].sort().join('|');
    const arc = topo.arcs[k];
    let len = 0;
    for (let i = 1; i < arc.length; i++) len += Math.hypot(arc[i][0] - arc[i - 1][0], arc[i][1] - arc[i - 1][1]);
    out.set(key, (out.get(key) || 0) + len);
  }
  return out;
}

// Cartograma contínuo suave (Dougenik, Chrisman e Niemeyer, 1985): empurra os
// pontos para cada território se aproximar da área-alvo SEM romper fronteiras.
export function cartogram(topo, targetOf, iterations) {
  const ids = Object.keys(topo.objects);
  const total = (m) => Object.values(m).reduce((a, b) => a + b, 0);
  const areas = () => Object.fromEntries(ids.map((t) => [t, polysFrom(topo, t).reduce((s, p) => s + Math.abs(ringArea(p[0])) - p.slice(1).reduce((q, r) => q + Math.abs(ringArea(r)), 0), 0)]));
  const a0 = areas();
  const want = Object.fromEntries(ids.map((t) => [t, targetOf(a0[t], t)]));
  for (let it = 0; it < iterations; it++) {
    const cur = areas();
    const f = total(cur) / total(want);
    const forces = [];
    let err = 0;
    for (const t of ids) {
      const ratio = (want[t] * f) / cur[t];
      err += Math.max(ratio, 1 / ratio);
      for (const p of polysFrom(topo, t)) {
        const A = Math.abs(ringArea(p[0]));
        const rad = Math.sqrt(A / Math.PI);
        forces.push({ c: ringCentroid(p[0]), rad, m: rad * (Math.sqrt(ratio) - 1) });
      }
    }
    const red = 1 / (1 + err / ids.length - 1 + 0.6);
    for (const arc of topo.arcs) for (const pt of arc) {
      if (pt.it === it) continue;
      let dx = 0, dy = 0;
      for (const { c, rad, m } of forces) {
        const vx = pt[0] - c[0], vy = pt[1] - c[1], d = Math.hypot(vx, vy) || 1e-9;
        const F = d > rad ? (m * rad) / d : m * (d / rad) ** 2 * (4 - (3 * d) / rad);
        dx += (F * vx) / d; dy += (F * vy) / d;
      }
      pt.nx = pt[0] + dx * red * 0.6; pt.ny = pt[1] + dy * red * 0.6; pt.it = it;
    }
    for (const arc of topo.arcs) for (const pt of arc) if (pt.it === it) { pt[0] = pt.nx; pt[1] = pt.ny; }
  }
  const end = areas(), g = total(a0) / total(end);
  return Object.fromEntries(ids.map((t) => [t, (end[t] * g) / a0[t]]));
}

// Enquadra a topologia no viewBox; devolve a transformação.
export function fit(topo, { width, height, pad }) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const arc of topo.arcs) for (const [x, y] of arc) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const S = width ? (width - 2 * pad) / (x1 - x0) : (height - 2 * pad) / (y1 - y0);
  const toView = ([x, y]) => [(x - x0) * S + pad, (y - y0) * S + pad];
  topo.arcs = topo.arcs.map((a) => a.map(toView));
  return { W: Math.ceil((x1 - x0) * S + 2 * pad), H: Math.ceil((y1 - y0) * S + 2 * pad), toView, S };
}

// ------------------------------------------------------------------ saída
const fmt = (n) => (n / 10).toFixed(1).replace(/\.0$/, '').replace(/^(-?)0\./, '$1.');
export function ringToPath(ring, closed = true) {
  const pts = ring.map(([x, y]) => [Math.round(x * 10), Math.round(y * 10)]);
  const out = [];
  for (const q of pts) if (!out.length || q[0] !== out.at(-1)[0] || q[1] !== out.at(-1)[1]) out.push(q);
  if (closed && out.length > 1 && out[0][0] === out.at(-1)[0] && out[0][1] === out.at(-1)[1]) out.pop();
  if (closed && out.length < 3) return '';
  let s = 'M' + fmt(out[0][0]) + ' ' + fmt(out[0][1]) + 'l';
  for (let i = 1; i < out.length; i++) {
    const dx = fmt(out[i][0] - out[i - 1][0]), dy = fmt(out[i][1] - out[i - 1][1]);
    s += (i === 1 || dx[0] === '-' ? '' : ' ') + dx + (dy[0] === '-' ? '' : ' ') + dy;
  }
  return s + 'z';
}
// Anel externo sempre num sentido e buracos no outro (nonzero e evenodd dão igual).
const orient = (r, pos) => (ringArea(r) > 0 === pos ? r : [...r].reverse());
export const polysToPath = (polys) => polys.map((p) => p.map((r, i) => ringToPath(orient(r, i === 0))).join('')).join('');

export function seaLink(a, b, ringA, ringB, ha, hb, { reach = 40, bendK = 0.22, minBend = 9 } = {}) {
  const near = (r, h) => {
    const n = r.filter((v) => Math.hypot(v[0] - h[0], v[1] - h[1]) <= reach);
    return n.length ? n : [r.reduce((m, v) => (Math.hypot(v[0] - h[0], v[1] - h[1]) < Math.hypot(m[0] - h[0], m[1] - h[1]) ? v : m))];
  };
  let best = null, bd = Infinity;
  for (const p of near(ringA, ha)) for (const q of near(ringB, hb)) { const d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d < bd) { bd = d; best = [p, q]; } }
  const [p, q] = best;
  const dx = (q[0] - p[0]) / (bd || 1), dy = (q[1] - p[1]) / (bd || 1);
  const bend = Math.max(bd < 15 ? minBend : 6, Math.abs(bd * bendK)) * Math.sign(bendK);
  const c = [(p[0] + q[0]) / 2 + dy * bend, (p[1] + q[1]) / 2 - dx * bend];
  return { a, b, d: `M${r1(p[0])} ${r1(p[1])}Q${r1(c[0])} ${r1(c[1])} ${r1(q[0])} ${r1(q[1])}` };
}

export function writeGeo(id, { header, W, H, order, shapes, graticule, links }) {
  const txt = `// GERADO por tools/build-${id}.mjs. Não editar à mão.\n` + header.trim().split('\n').map((l) => `// ${l.trim()}`).join('\n') + '\n' +
    `export const VIEWBOX = '0 0 ${W} ${H}';\nexport const SHAPES = {\n` +
    order.map((t) => `  '${t}': { label: { x: ${shapes[t].label.x}, y: ${shapes[t].label.y} }, d: '${shapes[t].d}' },`).join('\n') +
    `\n};\nexport const DECOR = {\n  sea: 'M0 0H${W}V${H}H0z',\n  graticule: '${graticule}',\n  links: [\n` +
    links.map((l) => `    { a: '${l.a}', b: '${l.b}', d: '${l.d}' },\n`).join('') + '  ],\n};\n';
  const bytes = Buffer.byteLength(txt);
  if (bytes > MAX_BYTES) throw new Error(`${id}: arquivo grande demais (${bytes})`);
  fs.writeFileSync(path.join(ROOT, 'js', 'maps', `${id}-geo.js`), txt);
  console.log(`js/maps/${id}-geo.js: ${(bytes / 1024).toFixed(1)} KB, viewBox 0 0 ${W} ${H}`);
}

// Simplifica até os caminhos caberem no orçamento, mantendo as fronteiras compartilhadas.
export function simplifyToBudget(topo, ids, bytes) {
  const pre = presimplify(topo);
  let lo = 0.001, hi = 50, best = null;
  for (let i = 0; i < 18; i++) {
    const mid = Math.sqrt(lo * hi);
    const t = simplify(pre, mid);
    const polys = Object.fromEntries(ids.map((k) => [k, polysFrom(t, k)]));
    const size = ids.reduce((s, k) => s + polysToPath(polys[k]).length, 0);
    if (size <= bytes) { best = { polys, w: mid, topo: t }; hi = mid; } else lo = mid;
  }
  return best;
}
