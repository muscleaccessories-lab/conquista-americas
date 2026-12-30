// Conquista — mapa interativo em SVG, para qualquer mapa de js/maps/.
// e peças para os efeitos (js/fx.js): pointOf, badgeOf, wave, glow.
// Serve para qualquer mapa: recebe a geometria (geo) e os dados (data) por parâmetro.

import { PLAYER_COLORS } from './constants.js';
import { regionShapes, regionInk, placeLabels } from './regions.js';

const NS = 'http://www.w3.org/2000/svg';
const MIN_K = 1;
const BASE_MAX_K = 4; // mapas apertados ampliam mais (ver measure)
const TAP_SLOP = 8; // px: abaixo disso é toque, acima é arraste
const DOUBLE_TAP_MS = 320;
const DOUBLE_TAP_DIST = 30;
const BADGE_R = 14; // raio do selo em px de tela
const BADGE_HIT = 22; // raio da área de toque do selo (44 px de diâmetro)
const NAME_ZOOM = 2; // nomes dos territórios aparecem a partir deste zoom
const REGION_FONT = 11; // letra da plaquinha da região, em px de tela
const REGION_ROW = 13; // altura de cada linha da plaquinha
const MIN_BADGE = 0.62; // menor escala do selo quando os territórios ficam apertados

function el(tag, attrs, parent) {
  const n = document.createElementNS(NS, tag);
  if (attrs) for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(n);
  return n;
}

function ensureStylesheet() {
  if (typeof document === 'undefined') return;
  if (document.querySelector('link[data-cm-map], link[href$="css/map.css"]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('../css/map.css', import.meta.url).href;
  link.setAttribute('data-cm-map', '');
  document.head.appendChild(link);
}

// Texto claro ou escuro sobre a cor do jogador.
function inkOn(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#1c2026' : '#ffffff';
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function createMap(container, { geo, data, name = '' }) {
  ensureStylesheet();
  const [vbX, vbY, vbW, vbH] = String(geo.VIEWBOX).trim().split(/[\s,]+/).map(Number);
  const territories = data.TERRITORIES || [];
  const regionTint = Object.fromEntries((data.REGIONS || []).map((r) => [r.id, r.tint]));
  const colorById = Object.fromEntries(PLAYER_COLORS.map((c) => [c.id, c.hex]));
  const palette = PLAYER_COLORS.map((c) => c.hex);
  const reduceMQ = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const reduced = () => !!(reduceMQ && reduceMQ.matches);

  // ---------- DOM ----------
  const svg = el('svg', {
    class: 'cm-map',
    viewBox: `${vbX} ${vbY} ${vbW} ${vbH}`,
    preserveAspectRatio: 'xMidYMid meet',
    role: 'img',
    'aria-label': `Mapa: ${name}`,
  });
  const view = el('g', { class: 'cm-view' }, svg);
  const decor = geo.DECOR || {};
  if (decor.sea) el('path', { class: 'cm-sea', d: decor.sea }, view);
  if (decor.graticule) el('path', { class: 'cm-graticule', d: decor.graticule, fill: 'none', stroke: 'none', 'vector-effect': 'non-scaling-stroke' }, view);
  const linksG = el('g', { class: 'cm-links' }, view);
  for (const l of decor.links || []) {
    el('path', { class: 'cm-link', d: l.d, 'data-a': l.a, 'data-b': l.b, fill: 'none', 'vector-effect': 'non-scaling-stroke' }, linksG);
  }
  // Contorno colorido de cada região, por baixo da terra: só aparece no mar, em volta da costa.
  const regionList = data.REGIONS || [];
  const shapes = regionShapes(geo, data);
  const haloG = el('g', { class: 'cm-halo-layer' }, view);
  for (const r of regionList) {
    el('path', { class: 'cm-halo', d: shapes.outline[r.id], stroke: regionInk(r.tint, 0.58, 0.55), 'data-halo': r.id, 'vector-effect': 'non-scaling-stroke' }, haloG);
  }
  const landG = el('g', { class: 'cm-land' }, view);
  const dimG = el('g', { class: 'cm-dim-layer' }, view);
  // Fronteira entre regiões vizinhas: linha escura com margem branca, visível sobre qualquer cor de jogador.
  const borderG = el('g', { class: 'cm-border-layer' }, view);
  el('path', { class: 'cm-region-casing', d: shapes.borders, 'vector-effect': 'non-scaling-stroke' }, borderG);
  el('path', { class: 'cm-region-line', d: shapes.borders, 'vector-effect': 'non-scaling-stroke' }, borderG);
  const outlineG = el('g', { class: 'cm-outline-layer' }, view);
  const regionHi = el('path', { class: 'cm-region-hi', d: '', 'vector-effect': 'non-scaling-stroke' }, outlineG);
  const waveG = el('g', { class: 'cm-wave-layer' }, view);
  const labelG = el('g', { class: 'cm-region-labels', 'aria-hidden': 'true' }, view);
  const badgeG = el('g', { class: 'cm-badges' }, view);

  const T = {}; // id -> { path, dim, outline, badge, ring, mine, num, name, x, y, last:{} }
  for (const t of territories) {
    const shape = geo.SHAPES && geo.SHAPES[t.id];
    if (!shape) continue;
    const path = el('path', { class: 'cm-terr', d: shape.d, 'data-terr': t.id, stroke: '#fff', 'vector-effect': 'non-scaling-stroke' }, landG);
    const title = el('title', null, path);
    title.textContent = t.name;
    const dim = el('path', { class: 'cm-dim', d: shape.d, 'fill-opacity': 0 }, dimG);
    const outline = el('path', { class: 'cm-outline', d: shape.d, fill: 'none', 'vector-effect': 'non-scaling-stroke' }, outlineG);
    const x = shape.label ? shape.label.x : 0;
    const y = shape.label ? shape.label.y : 0;
    const badge = el('g', { class: 'cm-badge', 'data-terr': t.id }, badgeG);
    const inner = el('g', { class: 'cm-badge-inner' }, badge);
    const core = el('g', { class: 'cm-badge-core' }, inner);
    const mine = el('circle', { class: 'cm-badge-mine', r: BADGE_R + 3.5, fill: 'none', opacity: 0 }, core);
    const ring = el('circle', { class: 'cm-badge-ring', r: BADGE_R, fill: '#fff', 'stroke-width': 2.6 }, core);
    const num = el('text', { class: 'cm-badge-num', 'text-anchor': 'middle', dy: '0.36em' }, core);
    const label = el('text', { class: 'cm-badge-name', 'text-anchor': 'middle', y: BADGE_R + 13, opacity: 0 }, inner);
    label.textContent = t.name;
    T[t.id] = { t, path, dim, outline, badge, core, ring, mine, num, x, y, d: shape.d, last: {} };
  }
  container.appendChild(svg);

  // ---------- Plaquinhas das regiões: nome e bônus ----------
  const textWidth = (() => {
    const ctx = document.createElement('canvas').getContext('2d');
    if (ctx) ctx.font = `700 ${REGION_FONT}px -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, system-ui, sans-serif`;
    return (t) => (ctx ? ctx.measureText(t).width : t.length * 6.4);
  })();
  // Nome em duas linhas, o mais equilibradas possível.
  function twoLines(words) {
    let best = null;
    for (let i = 1; i < words.length; i++) {
      const l = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
      const w = Math.max(...l.map(textWidth));
      if (!best || w < best.w) best = { l, w };
    }
    return best && best.l;
  }
  const L = {}; // região -> { g, link, box, options, … }
  for (const r of regionList) {
    const bonus = `+${r.bonus}`;
    const lines = [[r.name], twoLines(r.name.split(' '))].filter(Boolean);
    const options = lines.map((l) => ({
      lines: l,
      nameW: Math.max(...l.map(textWidth)),
      w: Math.max(...l.map(textWidth)) + textWidth(bonus) + 19,
      h: l.length * REGION_ROW + 6,
    }));
    const link = el('path', { class: 'cm-region-link', stroke: regionInk(r.tint, 0.42), 'vector-effect': 'non-scaling-stroke' }, labelG);
    const g = el('g', { class: 'cm-region-label', 'data-region': r.id }, labelG);
    L[r.id] = { r, bonus, options, link, g, ink: regionInk(r.tint, 0.33, 0.6), line: regionInk(r.tint, 0.42), pos: null, owner: null };
  }

  function drawLabel(l) {
    const { box } = l.pos;
    l.g.replaceChildren();
    const fill = l.owner || '#ffffff';
    const ink = l.owner ? inkOn(l.owner) : null;
    el('rect', { class: 'cm-region-pill', x: -box.w / 2, y: -box.h / 2, width: box.w, height: box.h, rx: 6, fill, stroke: l.line }, l.g);
    const y0 = (-(box.lines.length - 1) * REGION_ROW) / 2;
    box.lines.forEach((t, i) => {
      el('text', { class: 'cm-region-name', x: -box.w / 2 + 7, y: y0 + i * REGION_ROW, dy: '0.36em', fill: ink || '#1c2026' }, l.g).textContent = t;
    });
    el('text', { class: 'cm-region-bonus', x: box.w / 2 - 7, y: 0, dy: '0.36em', 'text-anchor': 'end', fill: ink || l.ink }, l.g).textContent = l.bonus;
  }

  // Presas a pontos do mapa, as plaquinhas acompanham qualquer mudança de tamanho; o melhor lugar
  // só é procurado de novo quando a tela para de mudar.
  let labelKey = '';
  let labelTimer = null;
  const areaKey = () => [vis.x, vis.y, vis.w, vis.h, corner ? corner.x : 0, corner ? corner.y : 0].map((v) => Math.round(v)).join();
  function queueLabels() {
    clearTimeout(labelTimer);
    if (!labelKey) layoutLabels();
    else if (areaKey() !== labelKey) labelTimer = setTimeout(() => { layoutLabels(); applyView(); }, 180);
  }
  function layoutLabels() {
    if (!regionList.length || !svg.clientWidth) return;
    labelKey = areaKey();
    const placed = placeLabels({
      regions: regionList.map((r) => r.id),
      points: shapes.points,
      coast: shapes.coast,
      badges: Object.values(T).map((t) => ({ x: (t.x - vis.x) / upp, y: (t.y - vis.y) / upp, region: t.t.region })),
      badgeR: BADGE_R * badgeFactor(1) + 2,
      area: { x: 0, y: 0, w: vis.w / upp, h: vis.h / upp },
      corner: corner && { x: (corner.x - vis.x) / upp, y: (corner.y - vis.y) / upp },
      toPx: (x, y) => [(x - vis.x) / upp, (y - vis.y) / upp],
      boxes: Object.fromEntries(regionList.map((r) => [r.id, L[r.id].options])),
    });
    for (const r of regionList) {
      const l = L[r.id];
      const p = placed[r.id];
      l.pos = p ? { x: p.x * upp + vis.x, y: p.y * upp + vis.y, box: p.box } : null;
      l.g.style.display = p ? '' : 'none';
      // longe da região: um fio liga a plaquinha a ela
      l.link.setAttribute('d', p && p.d > 9 ? `M${l.pos.x} ${l.pos.y}L${p.at[0] * upp + vis.x} ${p.at[1] * upp + vis.y}` : '');
      if (p) drawLabel(l);
    }
    lastLabelScale = 0;
  }
  let lastLabelScale = 0;

  // Distância de cada selo ao vizinho mais próximo, em unidades do viewBox.
  const gaps = Object.values(T).map((a) => Math.min(...Object.values(T).filter((b) => b !== a).map((b) => Math.hypot(a.x - b.x, a.y - b.y)))).sort((a, b) => a - b);
  const minGap = gaps[0] || 100;
  const tightGap = gaps[Math.floor(gaps.length * 0.2)] || minGap;

  // ---------- Vista (zoom/pan) ----------
  let maxK = BASE_MAX_K;
  let k = 1;
  let tx = 0;
  let ty = 0;
  let upp = 1; // unidades do viewBox por px de tela (com k = 1)
  let vis = { x: vbX, y: vbY, w: vbW, h: vbH }; // área visível em unidades do viewBox
  let corner = null; // canto de baixo à esquerda tapado pelo painel flutuante: { x: borda direita, y: borda de cima }
  let anim = null;
  let goal = null; // vista de destino da animação em curso: [k, tx, ty]
  let beforeFit = null; // vista de antes do zoom automático (fit); some se a pessoa ampliar por conta própria

  // Centro da terra desenhada: é ela, e não a moldura do desenho, que fica no meio da tela.
  const coastX = shapes.coast.flatMap((s) => [s[0], s[2]]);
  const landX = coastX.length ? (coastX.reduce((a, b) => Math.min(a, b)) + coastX.reduce((a, b) => Math.max(a, b))) / 2 : vbX + vbW / 2;
  const midY = vbY + vbH / 2;

  // Espaço coberto pelo HUD, publicado pela UI em data-hud-insets: topo, direita, baixo, esquerda e,
  // com o painel flutuante no canto de baixo à esquerda, a borda direita e a borda de cima dele.
  function hudInsets() {
    const v = String(container.dataset.hudInsets || '').split(',').map((n) => Math.max(0, Number(n) || 0));
    return [0, 1, 2, 3, 4, 5].map((i) => v[i] || 0);
  }

  // Com o painel no canto: o maior mapa no meio da tela sem selo atrás do painel, encostado no topo
  // se precisar. Só sai do meio, e o mínimo possível, quando ali ele ficaria pequeno demais.
  // Devolve [unidades por px, x do centro da terra, y do centro do desenho], em px da tela.
  function placeAroundCorner(cw, ch, t, px, py) {
    const ah = Math.max(1, ch - t);
    const whole = Math.max(vbW / cw, vbH / ah);
    const beside = Math.max(vbW / Math.max(1, cw - px), vbH / ah);
    const stops = Object.values(T);
    const least = ch < 500 ? 0.8 : 0.7; // iPhone deitado: ali cada px conta mais para o toque
    const free = (u, x, y) => {
      const r = BADGE_R * badgeFactor(1, u) + 4;
      return stops.every((s) => x + (s.x - landX) / u - r >= px || y + (s.y - midY) / u + r <= py);
    };
    for (let dx = 0; dx <= px; dx += 6) {
      for (let u = whole; u <= beside / least + 1e-9; u *= 1.02) {
        // o desenho inteiro continua dentro da tela
        const x = clamp(cw / 2 + dx, (landX - vbX) / u, cw - (vbX + vbW - landX) / u);
        const y0 = t + vbH / u / 2;
        for (const y of [t + ah / 2, y0]) if (free(u, x, y)) return [u, x, y];
      }
    }
    return [beside, px + (cw - px) / 2, t + ah / 2];
  }

  function measure() {
    const cw = svg.clientWidth || container.clientWidth || 1;
    const ch = svg.clientHeight || container.clientHeight || 1;
    let [t, r, b, l, px, py] = hudInsets();
    // nunca deixa o HUD engolir mais de 60% da tela
    if (t + b > ch * 0.6) { const f = (ch * 0.6) / (t + b); t *= f; b *= f; }
    if (l + r > cw * 0.6) { const f = (cw * 0.6) / (l + r); l *= f; r *= f; }
    const aw = Math.max(1, cw - l - r);
    const ah = Math.max(1, ch - t - b);
    upp = Math.max(vbW / aw, vbH / ah);
    // centro da terra (x) e do desenho (y) na tela, com zoom 1
    let x = clamp(l + aw / 2, l + (landX - vbX) / upp, l + aw - (vbX + vbW - landX) / upp);
    let y = t + ah / 2;
    if (px && py) [upp, x, y] = placeAroundCorner(cw, ch, t, px, py);
    // Zoom máximo que separa até os dois selos mais próximos.
    maxK = clamp((BADGE_R * 2.4 * upp) / minGap, BASE_MAX_K, 9);
    // traço das regiões acompanha o tamanho do mapa na tela (mais fino no iPhone)
    const halo = clamp(Math.min(vbW, vbH * 1.3) / upp / 65, 6, 9);
    svg.style.setProperty('--cm-halo', `${halo.toFixed(1)}px`);
    svg.style.setProperty('--cm-line', `${clamp(halo / 3, 2.3, 2.8).toFixed(1)}px`);
    // área livre (sem HUD) onde o mapa inteiro cabe com zoom 1
    const [ox, oy] = [landX - x * upp, midY - y * upp]; // canto de cima à esquerda da tela
    vis = { x: ox + l * upp, y: oy + t * upp, w: aw * upp, h: ah * upp };
    corner = px && py ? { x: ox + px * upp, y: oy + py * upp } : null;
    // o viewBox cobre a tela toda, com a área livre na posição certa
    svg.setAttribute('viewBox', `${ox.toFixed(2)} ${oy.toFixed(2)} ${(cw * upp).toFixed(2)} ${(ch * upp).toFixed(2)}`);
  }

  // Área sem HUD onde os territórios de uma jogada são enquadrados: ao lado do painel.
  const clear = () => (corner ? { x: corner.x, y: vis.y, w: vis.x + vis.w - corner.x, h: vis.h } : vis);

  // Limites do arraste num eixo. O desenho que cabe na área fica onde estava com zoom 1.
  function range(rest, start, size, from, room) {
    const [a, b] = [from - start, from + room - size - start];
    return size <= room ? [clamp(rest, a, b), clamp(rest, a, b)] : [b, a];
  }

  function clampPan() {
    let [x0, x1] = range(landX * (1 - k), vbX * k, vbW * k, vis.x, vis.w);
    // ampliado, dá para puxar o mapa até tudo sair de trás do painel
    if (corner) x1 += Math.max(0, corner.x - vbX * k - x1) * clamp((k - 1) * 2, 0, 1);
    const [y0, y1] = range(midY * (1 - k), vbY * k, vbH * k, vis.y, vis.h);
    tx = clamp(tx, x0, x1);
    ty = clamp(ty, y0, y1);
  }

  // Selos encolhem um pouco quando o mapa inteiro aparece apertado e voltam ao normal com zoom.
  const badgeFactor = (zoom, u = upp) => clamp((tightGap * zoom) / u / (BADGE_R * 2.1), MIN_BADGE, 1);

  let lastBadgeScale = 0;
  function applyView() {
    clampPan();
    view.setAttribute('transform', `translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${k.toFixed(4)})`);
    const s = (upp / k) * badgeFactor(k);
    if (Math.abs(s - lastBadgeScale) > 1e-6) {
      lastBadgeScale = s;
      const sf = s.toFixed(5);
      for (const id in T) T[id].badge.setAttribute('transform', `translate(${T[id].x} ${T[id].y}) scale(${sf})`);
    }
    const ls = upp / k;
    if (Math.abs(ls - lastLabelScale) > 1e-6) {
      lastLabelScale = ls;
      for (const id in L) if (L[id].pos) L[id].g.setAttribute('transform', `translate(${L[id].pos.x} ${L[id].pos.y}) scale(${ls.toFixed(5)})`);
    }
    svg.classList.toggle('is-zoomed', k >= NAME_ZOOM - 0.01);
    svg.dataset.zoom = k.toFixed(3);
  }

  function clientToSvg(cx, cy) {
    const m = svg.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const p = svg.createSVGPoint();
    p.x = cx;
    p.y = cy;
    const r = p.matrixTransform(m.inverse());
    return { x: r.x, y: r.y };
  }
  const svgToContent = (p) => ({ x: (p.x - tx) / k, y: (p.y - ty) / k });

  function zoomAt(newK, svgPt) {
    const c = svgToContent(svgPt);
    k = clamp(newK, MIN_K, maxK);
    tx = svgPt.x - c.x * k;
    ty = svgPt.y - c.y * k;
    applyView();
  }

  function stopAnim() {
    if (anim) cancelAnimationFrame(anim);
    anim = null;
    goal = null;
  }

  function animateView(toK, toTx, toTy, ms = 260) {
    stopAnim();
    // calcula destino já limitado
    const save = [k, tx, ty];
    k = clamp(toK, MIN_K, maxK);
    tx = toTx;
    ty = toTy;
    clampPan();
    const end = [k, tx, ty];
    [k, tx, ty] = save;
    if (reduced() || ms <= 0) {
      [k, tx, ty] = end;
      applyView();
      return;
    }
    goal = end;
    const t0 = performance.now();
    const from = [k, tx, ty];
    const step = (now) => {
      const p = Math.min(1, (now - t0) / ms);
      const e = 1 - Math.pow(1 - p, 3);
      k = from[0] + (end[0] - from[0]) * e;
      tx = from[1] + (end[1] - from[1]) * e;
      ty = from[2] + (end[2] - from[2]) * e;
      applyView();
      anim = p < 1 ? requestAnimationFrame(step) : null;
      if (!anim) goal = null;
    };
    anim = requestAnimationFrame(step);
  }

  function centerOn(x, y, toK, ms) {
    const kk = clamp(toK, MIN_K, maxK);
    const a = clear();
    const cx = a.x + a.w / 2;
    const cy = a.y + a.h / 2;
    animateView(kk, cx - x * kk, cy - y * kk, ms);
  }

  function resetView() {
    beforeFit = null;
    animateView(1, 0, 0);
  }

  function focus(terrId) {
    const r = T[terrId];
    if (!r) return;
    centerOn(r.x, r.y, Math.max(k, 2));
  }

  // Enquadra um grupo de territórios (só aproxima, nunca afasta).
  function fit(ids) {
    const pts = ids.map((id) => T[id]).filter(Boolean);
    if (!pts.length) return;
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const pad = 60 * upp;
    const a = clear();
    const zoom = Math.min(a.w / (x1 - x0 + pad), a.h / (y1 - y0 + pad), 3.2);
    if (zoom > k * 1.15) {
      const from = goal || [k, tx, ty];
      centerOn((x0 + x1) / 2, (y0 + y1) / 2, zoom);
      if (!beforeFit) beforeFit = from;
    }
  }

  // Desfaz o zoom automático. Não faz nada se a pessoa ampliou ou reduziu o mapa depois dele.
  function undoFit() {
    if (!beforeFit) return;
    const [toK, x, y] = beforeFit;
    beforeFit = null;
    animateView(toK, x, y);
  }

  // Só mexe na vista se algum dos territórios estiver fora da área livre. Devolve se mexeu.
  function reveal(ids, ms) {
    const pts = ids.map((id) => T[id]).filter(Boolean);
    if (!pts.length || pointers.size) return false; // com o dedo no mapa, quem manda é a pessoa
    const [vk, vx, vy] = goal || [k, tx, ty];
    if (vk <= MIN_K) return false; // o mapa inteiro já está à vista
    const m = BADGE_R * upp;
    const hidden = pts.some((p) => {
      const x = p.x * vk + vx;
      const y = p.y * vk + vy;
      return x < vis.x + m || x > vis.x + vis.w - m || y < vis.y + m || y > vis.y + vis.h - m
        || (corner && x < corner.x + m && y > corner.y - m);
    });
    if (!hidden) return false;
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const w = Math.max(...xs) - Math.min(...xs) + 4 * m;
    const h = Math.max(...ys) - Math.min(...ys) + 4 * m;
    const a = clear();
    centerOn((Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...ys) + Math.min(...ys)) / 2, Math.min(vk, a.w / w, a.h / h), ms);
    return true;
  }

  // Espera a vista parar (as setas dos efeitos usam a posição final). Nunca passa de 400 ms:
  // com a página escondida os quadros não rodam.
  async function settled() {
    const limit = performance.now() + 400;
    while (anim && performance.now() < limit) await new Promise((r) => setTimeout(r, 16));
  }

  // ---------- Toque ----------
  const tapCbs = [];
  const pointers = new Map(); // id -> {x,y}
  let gesture = null; // { mode:'idle'|'pan'|'pinch', ... }
  let lastTap = null; // { time, x, y }

  function hitTest(cx, cy) {
    // 1) selo mais próximo dentro do raio de toque
    let best = null;
    let bestD = BADGE_HIT;
    const p = clientToSvg(cx, cy);
    const c = svgToContent(p);
    const pxPerUnit = k / upp;
    for (const id in T) {
      const d = Math.hypot(T[id].x - c.x, T[id].y - c.y) * pxPerUnit;
      if (d <= bestD) {
        bestD = d;
        best = id;
      }
    }
    if (best) return best;
    // 2) polígono sob o dedo
    const hit = document.elementFromPoint(cx, cy);
    const terr = hit && hit.closest && hit.closest('[data-terr]');
    if (terr && svg.contains(terr)) return terr.getAttribute('data-terr');
    return null;
  }

  // Plaquinha de região sob o dedo (um selo por baixo do dedo tem preferência).
  let regionCb = null;
  function regionAt(cx, cy) {
    const hit = document.elementFromPoint(cx, cy);
    const label = hit && hit.closest && hit.closest('[data-region]');
    if (!label || !svg.contains(label)) return null;
    const c = svgToContent(clientToSvg(cx, cy));
    const r = (BADGE_R * badgeFactor(k) + 2) * (upp / k);
    if (Object.values(T).some((t) => Math.hypot(t.x - c.x, t.y - c.y) <= r)) return null;
    return label.getAttribute('data-region');
  }

  function startGesture() {
    const pts = [...pointers.values()];
    if (pts.length === 1) {
      const p = pts[0];
      gesture = {
        mode: gesture && gesture.mode !== 'idle' ? 'pan' : 'idle',
        tap: !gesture, // só é toque se começou com um dedo e não houve pinça
        sx: p.x,
        sy: p.y,
        start: clientToSvg(p.x, p.y),
        tx0: tx,
        ty0: ty,
      };
    } else if (pts.length >= 2) {
      beforeFit = null; // pinça: o zoom passa a ser da pessoa
      const [a, b] = pts;
      const mid = clientToSvg((a.x + b.x) / 2, (a.y + b.y) / 2);
      gesture = {
        mode: 'pinch',
        tap: false,
        d0: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        k0: k,
        c: svgToContent(mid),
      };
    }
  }

  function onDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    stopAnim();
    try {
      svg.setPointerCapture(e.pointerId);
    } catch (_) {
      /* ok */
    }
    const wasEmpty = pointers.size === 0;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (wasEmpty) gesture = null;
    startGesture();
    e.preventDefault();
  }

  function onMove(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!gesture) return;
    const pts = [...pointers.values()];
    if (gesture.mode === 'pinch' && pts.length >= 2) {
      const [a, b] = pts;
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const mid = clientToSvg((a.x + b.x) / 2, (a.y + b.y) / 2);
      k = clamp((gesture.k0 * d) / gesture.d0, MIN_K, maxK);
      tx = mid.x - gesture.c.x * k;
      ty = mid.y - gesture.c.y * k;
      applyView();
    } else if (pts.length === 1) {
      const p = pts[0];
      if (gesture.mode === 'idle' && Math.hypot(p.x - gesture.sx, p.y - gesture.sy) > TAP_SLOP) {
        gesture.mode = 'pan';
        gesture.tap = false;
      }
      if (gesture.mode === 'pan') {
        const cur = clientToSvg(p.x, p.y);
        tx = gesture.tx0 + (cur.x - gesture.start.x);
        ty = gesture.ty0 + (cur.y - gesture.start.y);
        applyView();
      }
    }
    e.preventDefault();
  }

  function onUp(e) {
    if (!pointers.has(e.pointerId)) return;
    const p = pointers.get(e.pointerId);
    pointers.delete(e.pointerId);
    const g = gesture;
    if (pointers.size > 0) {
      // ainda há dedo na tela: continua como arraste, nunca como toque
      gesture = { mode: 'pan' };
      startGesture();
      gesture.tap = false;
      return;
    }
    gesture = null;
    if (e.type === 'pointercancel' || !g || !g.tap || g.mode !== 'idle') return;
    const region = regionAt(p.x, p.y);
    const id = region ? null : hitTest(p.x, p.y);
    if (region && regionCb) {
      lastTap = null;
      regionCb(region);
      return;
    }
    const now = performance.now();
    if (!id) {
      // duplo toque no mar alterna o zoom no ponto
      if (lastTap && now - lastTap.time < DOUBLE_TAP_MS && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < DOUBLE_TAP_DIST) {
        lastTap = null;
        const sp = clientToSvg(p.x, p.y);
        const c = svgToContent(sp);
        beforeFit = null;
        if (k < 1.75) animateView(2.5, sp.x - c.x * 2.5, sp.y - c.y * 2.5);
        else resetView();
        return;
      }
      lastTap = { time: now, x: p.x, y: p.y };
    } else {
      lastTap = null;
    }
    for (const cb of tapCbs) {
      try {
        cb(id);
      } catch (err) {
        console.error(err);
      }
    }
  }

  function onWheel(e) {
    e.preventDefault();
    stopAnim();
    beforeFit = null;
    const f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0022));
    zoomAt(k * f, clientToSvg(e.clientX, e.clientY));
  }
  const stopNative = (e) => e.preventDefault();

  svg.addEventListener('pointerdown', onDown);
  svg.addEventListener('pointermove', onMove);
  svg.addEventListener('pointerup', onUp);
  svg.addEventListener('pointercancel', onUp);
  svg.addEventListener('wheel', onWheel, { passive: false });
  svg.addEventListener('gesturestart', stopNative); // Safari: impede o zoom da página
  svg.addEventListener('gesturechange', stopNative);
  svg.addEventListener('dblclick', stopNative);
  svg.addEventListener('contextmenu', stopNative);

  let ro = null;
  const onResize = () => {
    measure();
    queueLabels();
    lastBadgeScale = 0;
    applyView();
  };
  if (typeof ResizeObserver === 'function') {
    ro = new ResizeObserver(onResize);
    ro.observe(svg);
  } else {
    window.addEventListener('resize', onResize);
  }
  let mo = null;
  if (typeof MutationObserver === 'function') {
    mo = new MutationObserver(onResize);
    mo.observe(container, { attributes: true, attributeFilter: ['data-hud-insets'] });
  }
  onResize();

  // ---------- Render ----------
  function playerColor(state, pid) {
    if (pid == null || !state || !state.players) return null;
    const i = state.players.findIndex((p) => p.id === pid);
    if (i < 0) return null;
    const c = state.players[i].color;
    if (typeof c === 'string' && c.charAt(0) === '#') return c;
    if (c && colorById[c]) return colorById[c];
    return palette[i % palette.length] || '#888888';
  }

  function set(r, key, val, apply) {
    if (r.last[key] === val) return;
    r.last[key] = val;
    apply(val);
  }

  function render(state, opts = {}) {
    const selected = opts.selected || null;
    const targets = new Set(opts.targets || []);
    const myId = opts.myId == null ? null : opts.myId;
    // dim: escurece o que não é seleção nem alvo (por padrão, quando há seleção).
    const dim = opts.dim == null ? !!selected : !!opts.dim;
    const owner = (state && state.owner) || {};
    const armies = (state && state.armies) || {};
    for (const id in T) {
      const r = T[id];
      const pid = owner[id];
      const color = playerColor(state, pid);
      const fill = color || regionTint[r.t.region] || '#e6e9ee';
      set(r, 'fill', fill, (v) => r.path.setAttribute('fill', v));
      set(r, 'ring', color || '#9aa3ad', (v) => {
        r.ring.setAttribute('stroke', v);
        r.mine.setAttribute('stroke', v);
      });
      const n = armies[id];
      const txt = n == null ? '' : String(n);
      set(r, 'num', txt, (v) => {
        r.num.textContent = v;
        r.badge.classList.toggle('is-empty', v === '');
        r.badge.classList.toggle('is-wide', v.length >= 3);
      });
      const isSel = id === selected;
      const isTgt = !isSel && targets.has(id);
      const isMine = myId != null && pid === myId;
      const state3 = `${isSel ? 's' : ''}${isTgt ? 't' : ''}${dim && !isSel && !isTgt ? 'd' : ''}${isMine ? 'm' : ''}`;
      set(r, 'cls', state3, () => {
        r.outline.classList.toggle('is-selected', isSel);
        r.outline.classList.toggle('is-target', isTgt);
        r.dim.classList.toggle('is-dim', dim && !isSel && !isTgt);
        r.path.classList.toggle('is-selected', isSel);
        r.path.classList.toggle('is-target', isTgt);
        r.badge.classList.toggle('is-selected', isSel);
        r.badge.classList.toggle('is-target', isTgt);
        r.badge.classList.toggle('is-dim', dim && !isSel && !isTgt);
        r.badge.classList.toggle('is-mine', isMine);
        r.path.classList.toggle('is-mine', isMine);
      });
    }
    for (const id in L) {
      const l = L[id];
      const owners = new Set(territories.filter((t) => t.region === id).map((t) => owner[t.id]));
      const color = owners.size === 1 ? playerColor(state, [...owners][0]) : null;
      if (color !== l.owner) {
        l.owner = color;
        if (l.pos) drawLabel(l);
      }
    }
    // contorno do selecionado por cima dos alvos
    const sel = selected && T[selected];
    if (sel && outlineG.lastChild !== sel.outline) outlineG.appendChild(sel.outline);
    if (sel && badgeG.lastChild !== sel.badge) badgeG.appendChild(sel.badge);
    svg.classList.toggle('has-selection', !!selected);
  }

  // ---------- Peças para os efeitos (js/fx.js) ----------
  // Centro do selo em px, relativo ao contêiner do mapa.
  function pointOf(id) {
    const r = T[id];
    const m = r && view.getScreenCTM();
    if (!m) return null;
    const box = container.getBoundingClientRect();
    return { x: r.x * m.a + m.e - box.left, y: r.y * m.d + m.f - box.top };
  }

  // Onda da cor nova cobrindo o território a partir do centro.
  let waveSeq = 0;
  function wave(id, color, ms) {
    const r = T[id];
    if (!r) return;
    const cid = `cm-wave-${(waveSeq += 1)}`;
    const g = el('g', {}, waveG);
    el('path', { d: r.d }, el('clipPath', { id: cid }, g));
    const box = r.path.getBBox();
    const far = Math.max(Math.hypot(r.x - box.x, r.y - box.y), Math.hypot(box.x + box.width - r.x, box.y + box.height - r.y), box.width, box.height);
    const c = el('circle', { class: 'cm-wave', cx: r.x, cy: r.y, r: far, fill: color }, el('g', { 'clip-path': `url(#${cid})` }, g));
    c.animate([{ transform: 'scale(0.05)' }, { transform: 'scale(1)' }], { duration: ms, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)', fill: 'both' });
    setTimeout(() => g.remove(), ms + 260); // o mapa já trocou a cor por baixo
  }

  // Brilho de região fechada.
  function glow(id, ms) {
    const r = T[id];
    if (!r) return;
    const p = el('path', { class: 'cm-glow', d: r.d, 'vector-effect': 'non-scaling-stroke' }, waveG);
    p.animate([{ opacity: 0 }, { opacity: 0.85, offset: 0.25 }, { opacity: 0 }], { duration: ms, easing: 'ease-out', fill: 'both' });
    setTimeout(() => p.remove(), ms + 40);
  }

  // Mostra até onde vai uma região: contorno forte nela e o resto do mapa esmaecido.
  let hiTimer = null;
  function showRegion(id, ms = 4000) {
    clearTimeout(hiTimer);
    const on = !!(id && shapes.outline[id]);
    svg.classList.toggle('has-region', on);
    regionHi.setAttribute('d', on ? shapes.outline[id] : '');
    for (const t of Object.values(T)) t.dim.classList.toggle('is-out', on && t.t.region !== id);
    if (on) {
      outlineG.appendChild(regionHi);
      hiTimer = setTimeout(() => showRegion(null), ms);
    }
  }

  function onRegion(cb) { regionCb = cb; }

  function onTap(cb) {
    if (typeof cb === 'function') tapCbs.push(cb);
    return () => {
      const i = tapCbs.indexOf(cb);
      if (i >= 0) tapCbs.splice(i, 1);
    };
  }

  function destroy() {
    clearTimeout(hiTimer);
    clearTimeout(labelTimer);
    stopAnim();
    if (mo) mo.disconnect();
    if (ro) ro.disconnect();
    else window.removeEventListener('resize', onResize);
    svg.remove();
  }

  return {
    render,
    onTap,
    onRegion,
    showRegion,
    focus,
    fit,
    undoFit,
    reveal,
    settled,
    pointOf,
    badgeOf: (id) => (T[id] ? T[id].core : null),
    wave,
    glow,
    resetView,
    destroy,
    get zoom() {
      return k;
    },
    get maxZoom() {
      return maxK;
    },
    // Territórios pequenos demais para tocar com conforto sem ampliar.
    get crowded() {
      return badgeFactor(1) < 0.85;
    },
    el: svg,
  };
}
