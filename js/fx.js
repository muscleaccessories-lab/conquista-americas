// Conquista — efeitos do jogo: batalha, conquista, reforço, região fechada e vitória.
// Só anima transform e opacity (WAAPI), numa camada HTML por cima do mapa.
// Escala dos efeitos: pequeno (rotina), médio (conquista), grande (eliminação, vitória).

const EASE = 'cubic-bezier(0.2, 0.7, 0.2, 1)';
const POP = 'cubic-bezier(0.3, 1.5, 0.5, 1)';
const TRAUMA = { small: 0.15, medium: 0.4, big: 0.8 };
const PAUSE = { small: 0, medium: 50, big: 120 };
const PARTICLES = { small: 0, medium: 6, big: 30 };
const SHAKE_PX = 26; // deslocamento com trauma 1; o real é proporcional ao quadrado
const SHAKE_DECAY = 1.2; // trauma perdido por segundo

const reduceMQ = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
export const reducedMotion = () => !!(reduceMQ && reduceMQ.matches);

function div(cls, parent, style = {}) {
  const el = document.createElement('div');
  el.className = cls;
  Object.assign(el.style, style);
  parent.append(el);
  return el;
}

// Papel picado (tela de fim e vitória no mapa). Some sozinho.
export function confetti(parent, colors, n = PARTICLES.big) {
  if (reducedMotion()) return;
  const layer = div('fx-confetti', parent, {});
  const w = parent.clientWidth || innerWidth;
  const h = Math.min(parent.clientHeight || innerHeight, innerHeight);
  const all = Array.from({ length: n }, (_, i) => {
    const p = div('fx-paper', layer, { left: `${w / 2}px`, top: `${h * 0.32}px`, background: colors[i % colors.length] });
    const ang = (Math.PI * 2 * i) / n + Math.random() * 0.4;
    const r = (0.35 + Math.random() * 0.65) * Math.min(w, 620) * 0.55;
    const x = Math.cos(ang) * r;
    const y = Math.sin(ang) * r * 0.6 - h * 0.08;
    const spin = 360 + Math.random() * 540;
    return p.animate([
      { transform: 'translate(0,0) rotate(0) scale(0.4)', opacity: 1, easing: 'cubic-bezier(0.1, 0.8, 0.3, 1)' },
      { transform: `translate(${x}px,${y}px) rotate(${spin / 2}deg) scale(1)`, opacity: 1, offset: 0.35, easing: 'cubic-bezier(0.4, 0, 0.8, 0.6)' },
      { transform: `translate(${x * 1.15}px,${y + h * 0.55}px) rotate(${spin}deg) scale(1)`, opacity: 0 },
    ], { duration: 1700 + Math.random() * 700, fill: 'both' }).finished.catch(() => {});
  });
  Promise.all(all).then(() => layer.remove());
}

export function createFx({ map, host, sound, speed = () => 1 }) {
  const layer = div('fx-layer', host);
  const anims = new Set();
  const waits = new Set();
  let rate = 1; // multiplicador de duração da reprodução atual
  let busy = false;
  let destroyed = false;
  const quiet = () => reducedMotion() || rate <= 0;

  function run(el, frames, ms, { ease = EASE, delay = 0, remove = false } = {}) {
    const a = el.animate(frames, { duration: Math.max(1, ms * rate), delay: delay * rate, easing: ease, fill: 'both' });
    anims.add(a);
    const done = a.finished.catch(() => {}).then(() => { anims.delete(a); if (remove) el.remove(); });
    return done;
  }

  function wait(ms) {
    if (ms * rate < 1) return Promise.resolve();
    return new Promise((resolve) => {
      const w = { done: () => { clearTimeout(w.t); waits.delete(w); resolve(); } };
      w.t = setTimeout(w.done, ms * rate);
      waits.add(w);
    });
  }

  // Tocar na tela pula a animação: tudo termina no estado final.
  function skip() {
    if (!busy) return;
    rate = 0;
    for (const w of [...waits]) w.done();
    for (const a of [...anims]) { try { a.finish(); } catch { a.cancel(); } }
  }

  /* ---------- peças ---------- */

  function shake(level) {
    let trauma = TRAUMA[level];
    const frames = [];
    const step = 0.045;
    for (let t = 0; trauma > 0.02 && t < 0.6; t += step) {
      const amp = SHAKE_PX * trauma * trauma;
      const s = frames.length % 2 ? 1 : -1;
      frames.push({ transform: `translate(${(s * amp).toFixed(2)}px,${(Math.sin(t * 60) * amp * 0.6).toFixed(2)}px)` });
      trauma -= SHAKE_DECAY * step * 2.2;
    }
    frames.push({ transform: 'translate(0,0)' });
    run(map.el, frames, frames.length * step * 1000, { ease: 'linear' });
  }

  function particles(terr, n, color) {
    const p = map.pointOf(terr);
    if (!p) return;
    for (let i = 0; i < n; i++) {
      const ang = (Math.PI * 2 * i) / n + Math.random() * 0.6;
      const r = 26 + Math.random() * 30;
      const el = div('fx-bit', layer, { left: `${p.x}px`, top: `${p.y}px`, background: color });
      run(el, [
        { transform: 'translate(-50%,-50%) scale(1)', opacity: 1 },
        { transform: `translate(calc(-50% + ${Math.cos(ang) * r}px), calc(-50% + ${Math.sin(ang) * r}px)) scale(0.2)`, opacity: 0 },
      ], 460, { remove: true });
    }
  }

  function float(terr, text, cls) {
    const p = map.pointOf(terr);
    if (!p) return;
    const el = div(`fx-float ${cls}`, layer, { left: `${p.x + 14}px`, top: `${p.y - 14}px` });
    el.textContent = text;
    run(el, [
      { transform: 'translate(-50%,-30%) scale(0.6)', opacity: 0 },
      { transform: 'translate(-50%,-70%) scale(1.15)', opacity: 1, offset: 0.2 },
      { transform: 'translate(-50%,-90%) scale(1)', opacity: 1, offset: 0.7 },
      { transform: 'translate(-50%,-150%) scale(1)', opacity: 0 },
    ], 760, { remove: true });
  }

  function arrow(from, to, color) {
    const a = map.pointOf(from);
    const b = map.pointOf(to);
    if (!a || !b) return null;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const el = div('fx-arrow', layer, { left: `${a.x}px`, top: `${a.y}px`, width: `${len}px`, transform: `rotate(${Math.atan2(b.y - a.y, b.x - a.x)}rad)` });
    const shaft = div('fx-shaft', el, { background: color });
    const head = div('fx-head', el, { borderLeftColor: color });
    run(shaft, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], 260);
    run(head, [{ transform: `translateX(${-len}px)`, opacity: 0 }, { opacity: 1, offset: 0.2 }, { transform: 'translateX(0)', opacity: 1 }], 260);
    return el;
  }

  // Fichas andando de um território ao outro.
  function march(from, to, color, n = 3, delay = 0) {
    const a = map.pointOf(from);
    const b = map.pointOf(to);
    if (!a || !b) return;
    for (let i = 0; i < n; i++) {
      const el = div('fx-troop', layer, { left: `${a.x}px`, top: `${a.y}px`, background: color });
      const side = (i - (n - 1) / 2) * 9;
      const nx = -(b.y - a.y) / (Math.hypot(b.x - a.x, b.y - a.y) || 1);
      const ny = (b.x - a.x) / (Math.hypot(b.x - a.x, b.y - a.y) || 1);
      const at = (p, s) => `translate(calc(-50% + ${(b.x - a.x) * p + nx * side}px), calc(-50% + ${(b.y - a.y) * p + ny * side}px)) scale(${s})`;
      run(el, [
        { transform: at(0, 0.5), opacity: 0 },
        { transform: at(0.2, 1), opacity: 1, offset: 0.2 },
        { transform: at(0.85, 1), opacity: 1, offset: 0.85 },
        { transform: at(1, 0.5), opacity: 0 },
      ], 440, { delay: delay + i * 60, remove: true });
    }
  }

  // Ficha caindo no território, com um pequeno salto.
  function drop(terr, n, color) {
    const p = map.pointOf(terr);
    if (!p) return;
    const el = div('fx-chip', layer, { left: `${p.x}px`, top: `${p.y}px`, background: color });
    el.textContent = `+${n}`;
    run(el, [
      { transform: 'translate(-50%,-260%) scale(1.1)', opacity: 0, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' },
      { transform: 'translate(-50%,-50%) scale(1)', opacity: 1, offset: 0.45 },
      { transform: 'translate(-50%,-95%) scale(1)', opacity: 1, offset: 0.65, easing: 'ease-in' },
      { transform: 'translate(-50%,-50%) scale(0.9)', opacity: 1, offset: 0.82 },
      { transform: 'translate(-50%,-50%) scale(0.5)', opacity: 0 },
    ], 420, { remove: true });
    pop(terr, 170);
  }

  function pop(terr, delay = 0) {
    const el = map.badgeOf(terr);
    if (el) run(el, [{ transform: 'scale(1)' }, { transform: 'scale(1.24)', offset: 0.4 }, { transform: 'scale(1)' }], 180, { ease: POP, delay });
  }

  const at = (terr, fn) => { if (map.pointOf(terr)) fn(); };

  /* ---------- cenas ---------- */

  // Batalha: dados rolando, tropas avançando, impacto, perdas e onda da conquista.
  // Resolve em até ~1,1 s (menos na velocidade rápida). `backlog` = estados já esperando na fila.
  async function battle(events, { board, colorOf, attacker, defender, backlog = 0 }) {
    const rolls = events.filter((e) => e.type === 'roll');
    const last = rolls[rolls.length - 1];
    if (!last || destroyed) return;
    const sum = { ...last, lossA: 0, lossD: 0, count: 0 };
    for (const e of events) {
      if (e.type !== 'roll' && e.type !== 'rolls') continue;
      sum.lossA += e.lossA;
      sum.lossD += e.lossD;
      sum.count += e.count || 1;
    }
    const conquest = events.find((e) => e.type === 'conquer');
    const out = events.some((e) => e.type === 'eliminate');
    rate = backlog > 3 ? 0 : speed() * (backlog > 1 ? 0.5 : 1);
    if (quiet()) {
      board.show(sum);
      sound.play('hit');
      return;
    }
    busy = true;
    try {
      const { from, to } = last;
      const colorA = colorOf(attacker);
      const ptr = arrow(from, to, colorA);
      march(from, to, colorA, Math.min(3, last.a.length), 200);
      sound.play('dice', 0.6 * rate);
      board.roll(sum, 640 * rate);
      await wait(660);
      board.reveal();
      const level = out ? 'big' : conquest || sum.lossA + sum.lossD > 3 ? 'medium' : 'small';
      if (rate) await wait(PAUSE[level]);
      if (rate) {
        shake(level);
        sound.play('hit');
        if (sum.lossA) { float(from, `−${sum.lossA}`, 'is-loss'); pop(from); }
        if (sum.lossD) { float(to, `−${sum.lossD}`, 'is-loss'); pop(to); }
        particles(to, PARTICLES[level], colorOf(defender));
      }
      if (conquest) {
        sound.play('conquer');
        if (rate) map.wave(to, colorA, 340 * rate);
        await wait(340);
      } else await wait(240);
      if (ptr) run(ptr, [{ opacity: 1 }, { opacity: 0 }], 140, { remove: true });
    } finally {
      busy = false;
      board.reveal();
    }
  }

  // Efeitos que não seguram o jogo: tocam depois que o mapa já mostra o estado novo.
  function after(events, { colorOf, me, regionTerrs, backlog = 0 }) {
    if (destroyed) return;
    rate = speed();
    const still = reducedMotion() || backlog > 3;
    for (const e of events) {
      if (e.type === 'place') {
        sound.play('place');
        if (!still) drop(e.terr, e.n, colorOf(e.who));
      } else if (e.type === 'trade') {
        sound.play('card');
        if (!still) for (const t of e.bonus || []) at(t, () => drop(t, 2, colorOf(e.who)));
      } else if (e.type === 'move' || (e.type === 'occupy' && e.n > 1)) {
        sound.play('move');
        if (!still) { march(e.from, e.to, colorOf(e.who), Math.min(4, e.n)); pop(e.to, 400); }
      } else if (e.type === 'region') {
        sound.play('region');
        if (!still) for (const t of regionTerrs(e.region)) map.glow(t, 900 * rate);
      } else if (e.type === 'eliminate') sound.play('out');
      else if (e.type === 'card' && e.who === me) sound.play('card');
      else if (e.type === 'turn' && e.who === me) sound.play('turn');
      else if (e.type === 'win') {
        sound.play('win');
        if (!still) confetti(host, [colorOf(e.who), '#f3e3c3', '#ffffff', '#8a94a0']);
      }
    }
  }

  return {
    battle,
    after,
    skip,
    get busy() { return busy; },
    destroy() {
      destroyed = true;
      skip();
      layer.remove();
    },
  };
}
