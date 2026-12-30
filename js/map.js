// Conquista das Américas — mapa interativo em SVG (Front-end 1).
// createMap(container, { geo, data }) -> { render, onTap, animate, focus, resetView, destroy }
// Sem dependências. Recebe a geometria (geo) e os dados (data = módulo map-data.js) por parâmetro.

const NS = 'http://www.w3.org/2000/svg';
const MIN_K = 1;
const MAX_K = 4;
const TAP_SLOP = 8; // px: abaixo disso é toque, acima é arraste
const DOUBLE_TAP_MS = 320;
const DOUBLE_TAP_DIST = 30;
const BADGE_R = 14; // raio do selo em px de tela
const BADGE_HIT = 22; // raio da área de toque do selo (44 px de diâmetro)
const NAME_ZOOM = 2; // nomes dos territórios aparecem a partir deste zoom
const FX_MS = 560;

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

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export function createMap(container, { geo, data }) {
  ensureStylesheet();
  const [vbX, vbY, vbW, vbH] = String(geo.VIEWBOX).trim().split(/[\s,]+/).map(Number);
  const territories = data.TERRITORIES || [];
  const regionTint = Object.fromEntries((data.REGIONS || []).map((r) => [r.id, r.tint]));
  const colorById = Object.fromEntries((data.PLAYER_COLORS || []).map((c) => [c.id, c.hex]));
  const palette = (data.PLAYER_COLORS || []).map((c) => c.hex);
  const reduceMQ = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const reduced = () => !!(reduceMQ && reduceMQ.matches);

  // ---------- DOM ----------
  const svg = el('svg', {
    class: 'cm-map',
    viewBox: `${vbX} ${vbY} ${vbW} ${vbH}`,
    preserveAspectRatio: 'xMidYMid meet',
    role: 'img',
    'aria-label': 'Mapa das Américas',
  });
  const view = el('g', { class: 'cm-view' }, svg);
  const decor = geo.DECOR || {};
  if (decor.sea) el('path', { class: 'cm-sea', d: decor.sea }, view);
  if (decor.graticule) el('path', { class: 'cm-graticule', d: decor.graticule, fill: 'none', stroke: 'none', 'vector-effect': 'non-scaling-stroke' }, view);
  const linksG = el('g', { class: 'cm-links' }, view);
  for (const l of decor.links || []) {
    el('path', { class: 'cm-link', d: l.d, 'data-a': l.a, 'data-b': l.b, fill: 'none', 'vector-effect': 'non-scaling-stroke' }, linksG);
  }
  const landG = el('g', { class: 'cm-land' }, view);
  const dimG = el('g', { class: 'cm-dim-layer' }, view);
  const outlineG = el('g', { class: 'cm-outline-layer' }, view);
  const badgeG = el('g', { class: 'cm-badges' }, view);
  const fxG = el('g', { class: 'cm-fx' }, view);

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
    const name = el('text', { class: 'cm-badge-name', 'text-anchor': 'middle', y: BADGE_R + 13, opacity: 0 }, inner);
    name.textContent = t.name;
    T[t.id] = { t, path, dim, outline, badge, inner, ring, mine, num, name, x, y, last: {} };
  }
  container.appendChild(svg);

  // ---------- Vista (zoom/pan) ----------
  let k = 1;
  let tx = 0;
  let ty = 0;
  let upp = 1; // unidades do viewBox por px de tela (com k = 1)
  let vis = { x: vbX, y: vbY, w: vbW, h: vbH }; // área visível em unidades do viewBox
  let anim = null;

  // Espaço coberto pelo HUD (topo, direita, baixo, esquerda), publicado pela UI em data-hud-insets.
  function hudInsets() {
    const v = String(container.dataset.hudInsets || '').split(',').map((n) => Math.max(0, Number(n) || 0));
    return [v[0] || 0, v[1] || 0, v[2] || 0, v[3] || 0];
  }

  function measure() {
    const cw = svg.clientWidth || container.clientWidth || 1;
    const ch = svg.clientHeight || container.clientHeight || 1;
    let [t, r, b, l] = hudInsets();
    // nunca deixa o HUD engolir mais de 60% da tela
    if (t + b > ch * 0.6) { const f = (ch * 0.6) / (t + b); t *= f; b *= f; }
    if (l + r > cw * 0.6) { const f = (cw * 0.6) / (l + r); l *= f; r *= f; }
    const aw = Math.max(1, cw - l - r);
    const ah = Math.max(1, ch - t - b);
    upp = Math.max(vbW / aw, vbH / ah);
    // área livre (sem HUD) onde o mapa inteiro cabe com zoom 1
    vis = { x: vbX - (aw * upp - vbW) / 2, y: vbY - (ah * upp - vbH) / 2, w: aw * upp, h: ah * upp };
    // o viewBox cobre a tela toda, com a área livre na posição certa
    svg.setAttribute('viewBox', `${(vis.x - l * upp).toFixed(2)} ${(vis.y - t * upp).toFixed(2)} ${(cw * upp).toFixed(2)} ${(ch * upp).toFixed(2)}`);
  }

  function clampPan() {
    // conteúdo transformado: [vbX*k+tx, (vbX+vbW)*k+tx]
    const cw = vbW * k;
    const ch = vbH * k;
    const cx0 = vbX * k;
    const cy0 = vbY * k;
    if (cw <= vis.w) tx = vis.x + (vis.w - cw) / 2 - cx0;
    else tx = clamp(tx, vis.x + vis.w - cw - cx0, vis.x - cx0);
    if (ch <= vis.h) ty = vis.y + (vis.h - ch) / 2 - cy0;
    else ty = clamp(ty, vis.y + vis.h - ch - cy0, vis.y - cy0);
  }

  let lastBadgeScale = 0;
  function applyView() {
    clampPan();
    view.setAttribute('transform', `translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${k.toFixed(4)})`);
    const s = upp / k;
    if (Math.abs(s - lastBadgeScale) > 1e-6) {
      lastBadgeScale = s;
      const sf = s.toFixed(5);
      for (const id in T) T[id].badge.setAttribute('transform', `translate(${T[id].x} ${T[id].y}) scale(${sf})`);
      for (const f of fxG.children) f.setAttribute('transform', `translate(${f.dataset.x} ${f.dataset.y}) scale(${sf})`);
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
    k = clamp(newK, MIN_K, MAX_K);
    tx = svgPt.x - c.x * k;
    ty = svgPt.y - c.y * k;
    applyView();
  }

  function stopAnim() {
    if (anim) cancelAnimationFrame(anim);
    anim = null;
  }

  function animateView(toK, toTx, toTy, ms = 260) {
    stopAnim();
    // calcula destino já limitado
    const save = [k, tx, ty];
    k = clamp(toK, MIN_K, MAX_K);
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
    };
    anim = requestAnimationFrame(step);
  }

  function centerOn(x, y, toK) {
    const kk = clamp(toK, MIN_K, MAX_K);
    const cx = vis.x + vis.w / 2;
    const cy = vis.y + vis.h / 2;
    animateView(kk, cx - x * kk, cy - y * kk);
  }

  function resetView() {
    animateView(1, 0, 0);
  }

  function focus(terrId) {
    const r = T[terrId];
    if (!r) return;
    centerOn(r.x, r.y, Math.max(k, 2));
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
      k = clamp((gesture.k0 * d) / gesture.d0, MIN_K, MAX_K);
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
    const id = hitTest(p.x, p.y);
    const now = performance.now();
    if (!id) {
      // duplo toque no mar alterna o zoom no ponto
      if (lastTap && now - lastTap.time < DOUBLE_TAP_MS && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < DOUBLE_TAP_DIST) {
        lastTap = null;
        const sp = clientToSvg(p.x, p.y);
        const c = svgToContent(sp);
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
  let lastState = null;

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
    lastState = state;
    const selected = opts.selected || null;
    const targets = new Set(opts.targets || []);
    const myId = opts.myId == null ? null : opts.myId;
    const hasSel = !!selected;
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
      const state3 = `${isSel ? 's' : ''}${isTgt ? 't' : ''}${hasSel && !isSel && !isTgt ? 'd' : ''}${isMine ? 'm' : ''}`;
      set(r, 'cls', state3, () => {
        r.outline.classList.toggle('is-selected', isSel);
        r.outline.classList.toggle('is-target', isTgt);
        r.dim.classList.toggle('is-dim', hasSel && !isSel && !isTgt);
        r.path.classList.toggle('is-selected', isSel);
        r.path.classList.toggle('is-target', isTgt);
        r.badge.classList.toggle('is-selected', isSel);
        r.badge.classList.toggle('is-target', isTgt);
        r.badge.classList.toggle('is-dim', hasSel && !isSel && !isTgt);
        r.badge.classList.toggle('is-mine', isMine);
        r.path.classList.toggle('is-mine', isMine);
      });
    }
    // contorno do selecionado por cima dos alvos
    const sel = selected && T[selected];
    if (sel && outlineG.lastChild !== sel.outline) outlineG.appendChild(sel.outline);
    if (sel && badgeG.lastChild !== sel.badge) badgeG.appendChild(sel.badge);
    svg.classList.toggle('has-selection', hasSel);
  }

  // ---------- Animações ----------
  function restartClass(node, cls) {
    node.classList.remove(cls);
    // força reflow para reiniciar a animação CSS
    void node.getBoundingClientRect();
    node.classList.add(cls);
  }

  function floatText(id, text, kind) {
    const r = T[id];
    if (!r) return;
    const g = el('g', { class: `cm-float cm-float-${kind}` }, fxG);
    g.dataset.x = r.x;
    g.dataset.y = r.y;
    g.setAttribute('transform', `translate(${r.x} ${r.y}) scale(${(upp / k).toFixed(5)})`);
    const t = el('text', { 'text-anchor': 'middle', x: BADGE_R + 6, y: -BADGE_R + 2 }, g);
    t.textContent = text;
    setTimeout(() => g.remove(), FX_MS + 40);
  }

  function animate(events) {
    if (!events || !events.length || reduced()) return Promise.resolve();
    const pulse = new Set();
    const loss = {};
    const flash = new Set();
    for (const ev of events) {
      if (!ev) continue;
      if (ev.type === 'roll') {
        pulse.add(ev.from);
        pulse.add(ev.to);
        if (ev.lossA) loss[ev.from] = (loss[ev.from] || 0) + ev.lossA;
        if (ev.lossD) loss[ev.to] = (loss[ev.to] || 0) + ev.lossD;
      } else if (ev.type === 'conquer') {
        flash.add(ev.terr);
      } else if (ev.type === 'win' && lastState && lastState.owner) {
        for (const id in lastState.owner) if (lastState.owner[id] === ev.who) pulse.add(id);
      } else if (ev.type === 'eliminate' && lastState && lastState.owner) {
        for (const id in lastState.owner) if (lastState.owner[id] === ev.by) pulse.add(id);
      }
    }
    if (!pulse.size && !flash.size && !Object.keys(loss).length) return Promise.resolve();
    for (const id of pulse) {
      const r = T[id];
      if (!r) continue;
      restartClass(r.outline, 'fx-pulse');
      restartClass(r.badge, 'fx-pop');
    }
    for (const id of flash) {
      const r = T[id];
      if (!r) continue;
      pulse.delete(id);
      restartClass(r.dim, 'fx-flash');
      restartClass(r.badge, 'fx-pop');
    }
    for (const id in loss) floatText(id, `−${loss[id]}`, 'loss');
    return wait(FX_MS).then(() => {
      for (const id in T) {
        T[id].outline.classList.remove('fx-pulse');
        T[id].badge.classList.remove('fx-pop');
        T[id].dim.classList.remove('fx-flash');
      }
    });
  }

  function onTap(cb) {
    if (typeof cb === 'function') tapCbs.push(cb);
    return () => {
      const i = tapCbs.indexOf(cb);
      if (i >= 0) tapCbs.splice(i, 1);
    };
  }

  function destroy() {
    stopAnim();
    if (mo) mo.disconnect();
    if (ro) ro.disconnect();
    else window.removeEventListener('resize', onResize);
    svg.remove();
  }

  return {
    render,
    onTap,
    animate,
    focus,
    resetView,
    destroy,
    get zoom() {
      return k;
    },
    el: svg,
  };
}
