#!/usr/bin/env node
// Gera js/maps/corpo-geo.js a partir de desenho PRÓPRIO (nenhuma imagem ou atlas de origem).
// Uso: cd tools && npm install && node build-corpo.mjs
//
// Como funciona: a silhueta e o "núcleo" de cada órgão são curvas suaves definidas aqui em
// pontos. Tudo é pintado numa grade; o que sobra dentro da silhueta vai para o núcleo mais
// próximo (sem áreas mortas). As fronteiras da grade viram arcos compartilhados, que são
// suavizados e simplificados uma única vez, então os territórios encaixam sem frestas.
import { topology } from 'topojson-server';
import * as G from './lib/geo.mjs';
import { TERRITORIES, SEA_LINKS } from '../js/maps/corpo-data.js';

const W = 960, H = 1700, CX = 480;
const ids = TERRITORIES.map((t) => t.id);
const mir = (pts) => pts.map(([x, y]) => [2 * CX - x, y]);
// Curva fechada de Catmull-Rom pelos pontos.
function blob(pts, n = 14) {
  const out = [], L = pts.length;
  for (let i = 0; i < L; i++) {
    const [a, b, c, d] = [-1, 0, 1, 2].map((k) => pts[(i + k + L) % L]);
    for (let s = 0; s < n; s++) {
      const t = s / n, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t2 + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t3)));
    }
  }
  return out;
}
const sym = (half) => [...half, ...mir(half).reverse()]; // meia figura (lado direito da tela), de cima para baixo

// ------------------------------------------------------------- silhueta
const HX = 0.92; // cabeça um pouco mais estreita
const hx = (pts) => pts.map(([x, y]) => [CX + (x - CX) * (y < 372 ? HX : 1), y]);
const HEAD = blob(hx(sym([[500, 28], [560, 40], [606, 84], [622, 150], [616, 206], [628, 214], [630, 238], [612, 262], [600, 300], [566, 342], [522, 366]])));
const TRUNK = blob(sym([[536, 330], [538, 388], [572, 420], [640, 440], [690, 462], [700, 520], [690, 600], [684, 700], [672, 800], [668, 880], [680, 980], [702, 1080], [706, 1150], [640, 1190], [520, 1200]]));
const ARM = [[590, 446], [650, 438], [712, 450], [768, 486], [792, 560], [806, 660], [826, 750], [850, 850], [868, 940], [886, 990], [904, 1040], [900, 1096], [876, 1128], [846, 1112], [832, 1060], [824, 1030], [808, 1052], [794, 1040], [800, 996], [796, 940], [770, 850], [736, 760], [706, 670], [694, 580], [680, 520]];
const LEG = [[600, 1120], [706, 1120], [704, 1210], [686, 1310], [664, 1390], [668, 1470], [650, 1560], [636, 1610], [664, 1650], [660, 1672], [600, 1676], [560, 1668], [556, 1630], [566, 1570], [556, 1480], [556, 1400], [536, 1300], [508, 1190], [520, 1140]];
const silhouette = [HEAD, TRUNK, blob(ARM), blob(mir(ARM)), blob(LEG), blob(mir(LEG))];

// --------------------------------------------- núcleos (na ordem de pintura)
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const KIDNEY_E = [[652, 872], [676, 882], [682, 908], [670, 932], [640, 938], [618, 924], [624, 906], [612, 890], [626, 874]];
const shapesSrc = [
  // cabeça
  ['cerebro-direito', rect(300, 0, CX - 1, 176)],
  ['cerebro-esquerdo', rect(CX, 0, 660, 176)],
  ['orbitas', blob([[330, 190], [400, 180], [480, 196], [560, 180], [630, 190], [634, 240], [600, 262], [540, 262], [480, 246], [420, 262], [360, 262], [326, 240]])],
  ['face', blob([[480, 256], [540, 270], [600, 270], [590, 310], [540, 356], [480, 368], [420, 356], [370, 310], [360, 270], [420, 270]])],
  ['pescoco', blob([[430, 374], [480, 380], [530, 374], [540, 396], [590, 424], [634, 436], [640, 452], [580, 452], [520, 448], [480, 452], [440, 448], [380, 452], [320, 452], [326, 436], [370, 424], [420, 396]])],
  // braços e pernas (linha do ombro e do cotovelo; virilha e joelho)
  ['braco-esquerdo', [[656, 420], [692, 520], [692, 610], [640, 760], [860, 760], [860, 420]]],
  ['antebraco-esquerdo', [[700, 806], [860, 768], [960, 1000], [930, 1150], [760, 1150]]],
  ['coxa-esquerda', [[716, 1140], [650, 1166], [560, 1206], [500, 1218], [500, 1300], [520, 1380], [716, 1380]]],
  ['perna-esquerda', [[500, 1424], [716, 1424], [716, 1700], [500, 1700]]],
  // tórax
  ['pulmao-esquerdo', blob([[600, 462], [650, 474], [676, 540], [676, 640], [676, 740], [640, 712], [596, 694], [604, 640], [560, 580], [552, 510], [570, 468]])],
  ['pulmao-direito', blob([[360, 462], [310, 474], [284, 540], [284, 640], [284, 736], [330, 700], [400, 688], [410, 640], [406, 580], [408, 510], [390, 468]])],
  ['grandes-vasos', blob([[438, 460], [480, 464], [522, 460], [540, 490], [540, 536], [520, 566], [470, 568], [432, 560], [424, 520], [428, 480]])],
  ['coracao', blob([[440, 580], [490, 572], [540, 582], [580, 620], [592, 670], [566, 690], [510, 690], [450, 680], [424, 650], [422, 606]])],
  ['diafragma', blob([[284, 762], [320, 726], [390, 702], [450, 706], [500, 714], [560, 712], [620, 720], [660, 744], [684, 778], [672, 800], [640, 776], [580, 760], [500, 764], [440, 758], [370, 750], [320, 766], [288, 800]])],
  // abdome
  ['figado', blob([[300, 790], [350, 768], [430, 768], [494, 774], [520, 786], [492, 812], [440, 838], [380, 848], [300, 848]])],
  ['estomago', blob([[540, 776], [578, 774], [598, 792], [596, 822], [566, 844], [520, 858], [482, 852], [496, 838], [530, 816]])],
  ['baco', blob([[634, 792], [664, 806], [672, 832], [656, 852], [632, 846], [616, 826], [616, 802]])],
  ['pancreas', blob([[380, 880], [430, 866], [500, 880], [560, 872], [606, 850], [640, 856], [638, 868], [604, 892], [550, 916], [480, 922], [420, 932], [384, 920]])],
  ['intestino-grosso', blob([[282, 966], [330, 950], [400, 952], [480, 946], [560, 952], [630, 948], [680, 960], [690, 1010], [692, 1076], [660, 1100], [600, 1104], [540, 1104], [536, 1088], [590, 1078], [616, 1050], [614, 1006], [560, 996], [480, 992], [400, 996], [346, 1006], [344, 1050], [356, 1086], [320, 1100], [280, 1080], [270, 1020]])],
  ['intestino-delgado', blob([[400, 1012], [480, 1008], [560, 1012], [592, 1026], [566, 1060], [520, 1076], [480, 1084], [440, 1084], [392, 1078], [366, 1026]])],
  // rins, ureteres e pelve
  ['pelve', blob([[262, 1120], [310, 1112], [380, 1118], [410, 1160], [480, 1192], [550, 1160], [580, 1118], [650, 1112], [698, 1120], [690, 1140], [620, 1164], [540, 1196], [480, 1202], [420, 1196], [340, 1164], [270, 1140]])],
  ['bexiga', blob([[440, 1112], [480, 1104], [520, 1112], [532, 1140], [510, 1168], [480, 1174], [450, 1168], [428, 1140]])],
  ['rim-esquerdo', blob(KIDNEY_E)],
];
for (const t of ['braco', 'antebraco']) shapesSrc.push([`${t}-direito`, mir(shapesSrc.find(([k]) => k === `${t}-esquerdo`)[1])]);
for (const t of ['coxa', 'perna']) shapesSrc.push([`${t}-direita`, mir(shapesSrc.find(([k]) => k === `${t}-esquerda`)[1])]);
// O rim direito fica um pouco mais baixo que o esquerdo (empurrado pelo fígado).
const low = (pts) => mir(pts).map(([x, y]) => [x, y + 10]);
shapesSrc.push(['rim-direito', blob(low(KIDNEY_E))]);

// ------------------------------------------------------------------ grade
const at = (x, y) => y * W + x;
function paint(grid, poly, v, only) {
  const ys = poly.map((p) => p[1]);
  for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < Math.min(H, Math.ceil(Math.max(...ys))); y++) {
    const xs = [];
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j], c = y + 0.5;
      if ((a[1] > c) !== (b[1] > c)) xs.push(a[0] + ((c - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.max(0, Math.round(xs[k])); x < Math.min(W, Math.round(xs[k + 1])); x++) if (!only || only[at(x, y)]) grid[at(x, y)] = v;
  }
}
const mask = new Uint8Array(W * H);
for (const s of silhouette) paint(mask, s, 1);
const grid = new Int8Array(W * H); // 0 fora, -1 dentro sem dono, i+1 território
for (let i = 0; i < grid.length; i++) grid[i] = mask[i] ? -1 : 0;
for (const [t, poly] of shapesSrc) paint(grid, poly, ids.indexOf(t) + 1, mask);

// Preenche o resto pelo núcleo mais próximo, andando só por dentro do corpo.
function fill() {
  const seed = new Int32Array(W * H).fill(-1);
  const dist = new Float64Array(W * H).fill(Infinity);
  const buckets = [];
  const push = (i, s) => {
    const d = Math.hypot((i % W) - (s % W), Math.floor(i / W) - Math.floor(s / W));
    if (d < dist[i] - 1e-9) { dist[i] = d; seed[i] = s; (buckets[Math.floor(d)] ??= []).push(i); }
  };
  for (let i = 0; i < grid.length; i++) if (grid[i] > 0) push(i, i);
  for (let b = 0; b < buckets.length; b++) for (const i of buckets[b] || []) {
    for (const o of [1, -1, W, -W, W + 1, W - 1, -W + 1, -W - 1]) if (grid[i + o] === -1) push(i + o, seed[i]);
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === -1) grid[i] = seed[i] >= 0 ? grid[seed[i]] : 0;
}
fill();
// Só o maior pedaço de cada território fica; migalhas voltam a ser preenchidas.
for (let pass = 0; pass < 2; pass++) {
  const comp = new Int32Array(W * H), sizes = [0], best = {};
  for (let i = 0; i < grid.length; i++) if (grid[i] > 0 && !comp[i]) {
    const id = sizes.length, st = [i]; let n = 0; comp[i] = id;
    while (st.length) { const c = st.pop(); n++; for (const o of [1, -1, W, -W]) if (grid[c + o] === grid[c] && !comp[c + o]) { comp[c + o] = id; st.push(c + o); } }
    sizes.push(n);
    if (!best[grid[i]] || n > sizes[best[grid[i]]]) best[grid[i]] = id;
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] > 0 && comp[i] !== best[grid[i]]) grid[i] = -1;
  fill();
}

// -------------------------------------- contorno da grade -> arcos suaves
function rings(v) {
  const next = new Map();
  const add = (x0, y0, x1, y1) => { const k = `${x0},${y0}`; if (!next.has(k)) next.set(k, []); next.get(k).push([x1, y1, x0, y0]); };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (grid[at(x, y)] !== v) continue;
    if (y === 0 || grid[at(x, y - 1)] !== v) add(x, y, x + 1, y);
    if (x === W - 1 || grid[at(x + 1, y)] !== v) add(x + 1, y, x + 1, y + 1);
    if (y === H - 1 || grid[at(x, y + 1)] !== v) add(x + 1, y + 1, x, y + 1);
    if (x === 0 || grid[at(x - 1, y)] !== v) add(x, y + 1, x, y);
  }
  const out = [];
  for (const [k0, list] of next) while (list.length) {
    let e = list.pop();
    const r = [[e[2], e[3]], [e[0], e[1]]];
    for (;;) {
      const k = `${e[0]},${e[1]}`;
      const c = next.get(k);
      if (!c || !c.length || k === k0) break;
      const dir = [e[0] - e[2], e[1] - e[3]];
      c.sort((p, q) => (dir[0] * (q[1] - q[3]) - dir[1] * (q[0] - q[2])) - (dir[0] * (p[1] - p[3]) - dir[1] * (p[0] - p[2])));
      e = c.shift();
      r.push([e[0], e[1]]);
    }
    out.push(r);
  }
  return out.filter((r) => Math.abs(G.ringArea(r)) > 60);
}
const objs = {};
ids.forEach((t, i) => {
  const rs = rings(i + 1).sort((a, b) => Math.abs(G.ringArea(b)) - Math.abs(G.ringArea(a)));
  objs[t] = { type: 'Polygon', coordinates: rs };
});
const topo = topology(objs);
const SIG = 5;
const smooth = (arc) => {
  const n = arc.length, closed = String(arc[0]) === String(arc[n - 1]);
  return arc.map((p, i) => {
    if (!closed && (i === 0 || i === n - 1)) return p;
    let sx = 0, sy = 0, sw = 0;
    const R = closed ? 15 : Math.min(15, i, n - 1 - i); // perto das pontas a janela encolhe
    for (let k = -R; k <= R; k++) {
      const q = closed ? arc[(((i + k) % (n - 1)) + n - 1) % (n - 1)] : arc[i + k];
      const w = Math.exp((-k * k) / (2 * SIG * SIG));
      sx += q[0] * w; sy += q[1] * w; sw += w;
    }
    return [sx / sw, sy / sw];
  });
};
topo.arcs = topo.arcs.map(smooth);
const borders = G.sharedBorders(topo);
const { polys } = G.simplifyToBudget(topo, ids, 40000);

// ------------------------------------------- detalhes (linhas finas internas)
// Cada linha é um subcaminho de ida e volta (área zero): só o contorno branco aparece.
const curve = (pts, n = 6) => {
  const out = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[i], c = pts[i + 1], d = pts[Math.min(pts.length - 1, i + 2)];
    for (let s = 0; s < n; s++) { const t = s / n; out.push([0, 1].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3))); }
  }
  return [...out, pts.at(-1)];
};
const D = {
  'cerebro-esquerdo': [[[494, 70], [520, 62], [536, 80], [560, 74]], [[596, 112], [578, 122], [586, 146], [572, 162]], [[496, 140], [512, 150], [508, 164]]],
  orbitas: [[[392, 222], [410, 208], [432, 208], [448, 222]], [[392, 222], [410, 234], [432, 234], [448, 222]], [[512, 222], [528, 208], [550, 208], [568, 222]], [[512, 222], [528, 234], [550, 234], [568, 222]]],
  face: [[[440, 332], [462, 338], [480, 336], [498, 338], [520, 332]]],
  'pulmao-direito': [[[346, 606], [370, 598], [400, 598]], [[290, 548], [336, 596], [372, 672]]],
  'pulmao-esquerdo': [[[590, 548], [632, 604], [662, 694]]],
  coracao: [[[548, 592], [552, 630], [572, 672]]],
  figado: [[[430, 776], [436, 800], [430, 830]]],
  'intestino-grosso': [[[400, 956], [404, 968], [400, 980]], [[450, 954], [454, 966], [450, 978]], [[510, 954], [506, 966], [510, 978]], [[560, 956], [556, 968], [560, 980]], [[284, 1004], [300, 1010], [316, 1004]], [[644, 1004], [660, 1010], [676, 1004]], [[288, 1086], [302, 1080], [318, 1086]], [[644, 1070], [660, 1076], [676, 1070]]],
  'antebraco-esquerdo': [[[858, 1068], [866, 1090], [868, 1112]], [[876, 1060], [884, 1084], [886, 1106]]],
  'perna-esquerda': [[[582, 1440], [610, 1452], [640, 1440]]],
};
for (const t of ['cerebro-esquerdo', 'orbitas', 'face']) D[t] = D[t].map(hx);
D['cerebro-direito'] = D['cerebro-esquerdo'].map(mir);
D['antebraco-direito'] = D['antebraco-esquerdo'].map(mir);
D['perna-direita'] = D['perna-esquerda'].map(mir);
const lineToPath = (l) => { const c = curve(l); return G.ringToPath([...c, ...c.slice(1, -1).reverse()], false); };

const LABEL = { diafragma: [480, 740], pelve: [326, 1140], 'intestino-grosso': [306, 1044], pescoco: [480, 420], orbitas: [480, 222], face: [480, 300], pancreas: [490, 902], 'intestino-delgado': [480, 1040], bexiga: [480, 1140], 'grandes-vasos': [480, 510], 'perna-direita': [342, 1530], 'perna-esquerda': [618, 1530], 'antebraco-direito': [126, 910], 'antebraco-esquerdo': [834, 910] };
const shapes = {};
for (const t of ids) {
  const area = polys[t];
  // detalhe só entra se ficar inteiro dentro do território, com folga da borda
  const lines = (D[t] || []).filter((l) => curve(l).every((p) => area.some((q) => G.pointToPolyDist(p[0], p[1], q) > 4)));
  if (process.env.DEBUG && lines.length !== (D[t] || []).length) console.log('detalhe fora:', t, (D[t] || []).length - lines.length);
  shapes[t] = { d: G.polysToPath(area) + lines.map(lineToPath).join(''), label: G.labelIn(area, LABEL[t], 0.72) };
}

// ------------------------------------------------ ligações e halo de fundo
const q = (p, c, e) => `M${p.join(' ')}Q${c.join(' ')} ${e.join(' ')}`;
const L = { arm: [[640, 432], [900, 400], [884, 962]], leg: [[486, 1206], [494, 1330], [550, 1450]] };
const links = SEA_LINKS.map(([a, b]) => {
  const pts = a === 'pescoco' ? L.arm : L.leg;
  return { a, b, d: q(...(/direit/.test(b) ? mir(pts) : pts)) };
});
// Halo: dois contornos paralelos à silhueta, bem claros (camada DECOR.graticule).
let graticule = '';
{
  const d = new Int16Array(W * H).fill(-1);
  let cur = [];
  for (let i = 0; i < grid.length; i++) if (grid[i] > 0) { d[i] = 0; cur.push(i); }
  const edge = [18, 40];
  for (let n = 1; n <= edge.at(-1); n++) {
    const nx = [];
    for (const i of cur) for (const o of n % 2 ? [1, -1, W, -W] : [1, -1, W, -W, W + 1, W - 1, -W + 1, -W - 1]) {
      const x = (i % W) + ((o + W * 2 + 1) % W) - 1;
      if (x < 0 || x >= W || i + o < 0 || i + o >= d.length || d[i + o] >= 0) continue;
      d[i + o] = n; nx.push(i + o);
    }
    cur = nx;
  }
  const keep = grid.slice();
  for (const e of edge) {
    for (let i = 0; i < grid.length; i++) grid[i] = d[i] >= 0 && d[i] <= e ? 100 : 0;
    const t = topology({ h: { type: 'Polygon', coordinates: rings(100).filter((r) => Math.abs(G.ringArea(r)) > 3000) } });
    t.arcs = t.arcs.map(smooth);
    graticule += G.polysToPath(G.simplifyToBudget(t, ['h'], 4000).polys.h);
  }
  grid.set(keep);
}
if (process.env.DEBUG) {
  const adj = {};
  for (const [p, l] of borders) { const [a, b] = p.split('|'); (adj[a] ??= []).push(`${b}:${l.toFixed(0)}`); (adj[b] ??= []).push(`${a}:${l.toFixed(0)}`); }
  for (const t of TERRITORIES) {
    const real = new Set((adj[t.id] || []).map((s) => s.split(':')[0])), sea = new Set(SEA_LINKS.flatMap(([a, b]) => (a === t.id ? [b] : b === t.id ? [a] : [])));
    console.log(t.id.padEnd(20), (adj[t.id] || []).join(' '), '| sobra:', [...real].filter((x) => !t.adj.includes(x)).join(' '), '| falta:', t.adj.filter((x) => !real.has(x) && !sea.has(x)).join(' '));
  }
}
G.writeGeo('corpo', {
  header: `Desenho próprio, feito em código (tools/build-corpo.mjs); nenhum atlas ou imagem foi copiado.
    ESQUEMÁTICO: figura estilizada vista de frente, sem escala real; não serve para estudo de proporções.
    Lado anatômico: o lado direito do paciente fica à esquerda da tela (fígado à esquerda da tela).
    Os rins (retroperitoneais) foram trazidos para o mesmo plano das alças intestinais.
    As linhas finas dentro de alguns territórios (sulcos, fissuras, haustros) são detalhe de área zero.`,
  W, H, order: ids, shapes, graticule, links,
});
