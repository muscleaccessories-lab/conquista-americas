// Conquista das Américas — telas e HUD (Front-end 2).
// Só DOM e apresentação. Nenhuma regra do jogo aqui: main.js calcula o "modelo"
// de cada painel e passa os callbacks. Nomes digitados por jogadores entram
// sempre como texto (textContent), nunca como HTML.

/* ------------------------------------------------------------------ */
/* Utilidades                                                          */
/* ------------------------------------------------------------------ */

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'value') el.value = v;
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
  }
  for (const c of kids.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}

function svg(markup) {
  // Só recebe marcação escrita neste arquivo (ícones próprios), nunca texto de usuário.
  const t = document.createElement('template');
  t.innerHTML = markup.trim();
  return t.content.firstChild;
}

const S = 'xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';
const ICONS = {
  plus: `<svg ${S} viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>`,
  minus: `<svg ${S} viewBox="0 0 24 24"><path d="M5 12h14"/></svg>`,
  close: `<svg ${S} viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>`,
  back: `<svg ${S} viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>`,
  chevron: `<svg ${S} viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>`,
  arrow: `<svg ${S} viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg>`,
  copy: `<svg ${S} viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8"/></svg>`,
  share: `<svg ${S} viewBox="0 0 24 24"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>`,
  flag: `<svg ${S} viewBox="0 0 24 24"><path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/></svg>`,
  cards: `<svg ${S} viewBox="0 0 24 24"><rect x="7" y="5" width="11" height="15" rx="2"/><path d="M4.5 16.5 4 8a2 2 0 0 1 1.9-2.1"/></svg>`,
  history: `<svg ${S} viewBox="0 0 24 24"><path d="M3.5 12a8.5 8.5 0 1 0 2.5-6"/><path d="M3.5 4.5V8H7"/><path d="M12 7.5V12l3 2"/></svg>`,
  chat: `<svg ${S} viewBox="0 0 24 24"><path d="M20.5 11.5c0 4-3.8 7-8.5 7-1.1 0-2.2-.2-3.2-.5L4.5 20l1-3.4c-1.3-1.3-2-3-2-5.1 0-4 3.8-7 8.5-7s8.5 3 8.5 7z"/><path d="M8.5 10.2h7M8.5 13.2h4.5"/></svg>`,
  more: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>`,
  users: `<svg ${S} viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.2"/><path d="M3 19c.6-3.2 3-5 6-5s5.4 1.8 6 5"/><path d="M16 5.2a3 3 0 0 1 0 5.6M18 14.3c1.6.7 2.6 2.2 3 4.7"/></svg>`,
  link: `<svg ${S} viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>`,
  device: `<svg ${S} viewBox="0 0 24 24"><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M10.5 18.5h3"/></svg>`,
  chip: `<svg ${S} viewBox="0 0 24 24"><rect x="5" y="7" width="14" height="11" rx="3"/><path d="M12 7V4M9 12h.01M15 12h.01M9.5 15h5"/></svg>`,
  swap: `<svg ${S} viewBox="0 0 24 24"><path d="M4 8h13l-3-3M20 16H7l3 3"/></svg>`,
  check: `<svg ${S} viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`,
  expand: `<svg ${S} viewBox="0 0 24 24"><path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/></svg>`,
  exit: `<svg ${S} viewBox="0 0 24 24"><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M10 8l-4 4 4 4M6 12h10"/></svg>`,
  skip: `<svg ${S} viewBox="0 0 24 24"><path d="M6 6l8 6-8 6V6zM18 6v12"/></svg>`,
  sound: `<svg ${S} viewBox="0 0 24 24"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11"/></svg>`,
  map: `<svg ${S} viewBox="0 0 24 24"><path d="M4 6.5l5-2 6 2 5-2v13l-5 2-6-2-5 2zM9 4.5v13M15 6.5v13"/></svg>`,
  book: `<svg ${S} viewBox="0 0 24 24"><path d="M12 6.5C10 5 7.5 4.5 4 4.5v13.5c3.5 0 6 .5 8 2 2-1.5 4.5-2 8-2V4.5c-3.5 0-6 .5-8 2zM12 6.5V20"/></svg>`,
  clock: `<svg ${S} viewBox="0 0 24 24"><circle cx="12" cy="12.5" r="8"/><path d="M12 8v4.5l3 1.8"/></svg>`,
  moon: `<svg ${S} viewBox="0 0 24 24"><path d="M19.5 14.2A8 8 0 0 1 9.8 4.5a8 8 0 1 0 9.7 9.7z"/></svg>`,
  bolt: `<svg ${S} viewBox="0 0 24 24"><path d="M13 3 5.5 13.5H12L11 21l7.5-10.5H12z"/></svg>`,
  restart: `<svg ${S} viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4h4"/></svg>`,
};

export function icon(name, cls = 'icon') {
  const el = svg(ICONS[name] || ICONS.plus);
  el.setAttribute('class', cls);
  return el;
}

// Marca do jogo: um compasso estilizado sobre uma silhueta abstrata.
function brandMark() {
  return svg(`<svg class="brand-mark" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
    <rect width="48" height="48" rx="13" fill="#0c6b73"/>
    <path d="M17 11c4-1 8 0 9 3s-2 5 0 8 6 3 6 7-3 6-5 9c-1 1.5-2 1-2-.5 0-3-3-4-3-7s-3-4-5-6-3-5-2-8 1-5 2-5.5z" fill="#fff" opacity=".95"/>
    <circle cx="35" cy="14" r="3" fill="none" stroke="#fff" stroke-width="1.8" opacity=".8"/>
  </svg>`);
}

/* Símbolos das cartas — desenhos próprios e simples. */
export function cardSymbol(sym, size = 40) {
  const k = `width="${size}" height="${size}" viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false"`;
  if (sym === 'sol') {
    return svg(`<svg ${k} class="sym sym-sol"><circle cx="20" cy="20" r="7.5" fill="currentColor"/>
      <g stroke="currentColor" stroke-width="2.4" stroke-linecap="round">
      <path d="M20 4.5v5M20 30.5v5M4.5 20h5M30.5 20h5M9 9l3.5 3.5M27.5 27.5 31 31M9 31l3.5-3.5M27.5 12.5 31 9"/></g></svg>`);
  }
  if (sym === 'montanha') {
    return svg(`<svg ${k} class="sym sym-montanha"><path d="M3.5 32 15 12l6.5 11 4-6L36.5 32z" fill="currentColor"/>
      <path d="M15 12l3.2 5.5-3.2-1.5-3 1.6z" fill="#fff" opacity=".85"/></svg>`);
  }
  if (sym === 'onda') {
    return svg(`<svg ${k} class="sym sym-onda"><g stroke="currentColor" stroke-width="2.8" stroke-linecap="round" fill="none">
      <path d="M4 14c4-4 8-4 12 0s8 4 12 0 6-3 8-2"/><path d="M4 22c4-4 8-4 12 0s8 4 12 0 6-3 8-2"/><path d="M4 30c4-4 8-4 12 0s8 4 12 0 6-3 8-2"/></g></svg>`);
  }
  if (sym === 'coringa') {
    // Rosa dos ventos: serve para qualquer rumo.
    return svg(`<svg ${k} class="sym sym-coringa"><path d="M20 3l4.2 12.8L37 20l-12.8 4.2L20 37l-4.2-12.8L3 20l12.8-4.2z" fill="currentColor"/>
      <circle cx="20" cy="20" r="3.2" fill="#fff"/><path d="M8.5 8.5l4 4M31.5 8.5l-4 4M8.5 31.5l4-4M31.5 31.5l-4-4" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>`);
  }
  return svg(`<svg ${k} class="sym sym-oculta"><rect x="9" y="6" width="22" height="28" rx="4" fill="none" stroke="currentColor" stroke-width="2"/></svg>`);
}

export const SYMBOL_NAMES = { sol: 'Sol', montanha: 'Montanha', onda: 'Onda', coringa: 'Coringa' };

// Cor de texto legível sobre a cor de um jogador (o amarelo pede tinta escura).
export function inkOn(hex) {
  const n = parseInt(String(hex).slice(1), 16);
  const lum = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return lum > 150 ? '#2a1f00' : '#fff';
}

/* ------------------------------------------------------------------ */
/* Mesa de dados                                                       */
/* ------------------------------------------------------------------ */

// Giro do cubo que deixa cada face de frente.
const FACE_TURN = { 1: [0, 0], 2: [-90, 0], 3: [0, -90], 4: [0, 90], 5: [90, 0], 6: [0, 180] };
const cubeAt = ([x, y], dx = 0, dy = 0) => `translateZ(calc(var(--die) / -2)) rotateX(${x + dx}deg) rotateY(${y + dy}deg)`;

// Três dados de cada lado, em pares: o maior do ataque contra o maior da defesa, e assim por diante.
// Estados: 'ready' (antes de rolar), 'rolling' e 'done' (pares comparados).
function createDiceBoard() {
  const mkDie = (kind) => {
    const cube = h('span', { class: 'cube' }, [1, 2, 3, 4, 5, 6].map((f) => h('i', { class: `face face-${f}` })));
    return { cube, el: h('span', { class: `die3 die3-${kind}` }, cube) };
  };
  const attack = [0, 1, 2].map(() => mkDie('attack'));
  const defense = [0, 1, 2].map(() => mkDie('defense'));
  const marks = [0, 1, 2].map(() => h('span', { class: 'pair-mark' }, icon('chevron')));
  const lossA = h('span', { class: 'board-loss' });
  const lossD = h('span', { class: 'board-loss' });
  const text = h('p', { class: 'board-text', id: 'roll-text', 'aria-live': 'polite' });
  const el = h('div', { class: 'board', id: 'roll', hidden: true },
    h('div', { class: 'board-grid', 'aria-hidden': 'true' },
      h('span', { class: 'board-side' }, 'Ataque'), attack.map((d) => d.el), lossA,
      h('span'), marks, h('span'),
      h('span', { class: 'board-side' }, 'Defesa'), defense.map((d) => d.el), lossD),
    text);
  let roll = null;
  let spins = [];

  const pairs = () => Math.min(roll.a.length, roll.d.length);
  function clear(state) {
    spins.forEach((a) => a.cancel());
    spins = [];
    el.hidden = false;
    el.dataset.state = state;
    lossA.textContent = '';
    lossD.textContent = '';
    for (const m of marks) m.className = 'pair-mark';
  }
  function setDice(list, values, count) {
    list.forEach((d, i) => {
      const v = values && values[i];
      d.el.className = `${d.el.className.split(' ').slice(0, 2).join(' ')}${i >= count ? ' is-empty' : ''}${v ? '' : ' is-blank'}`;
      if (v) d.cube.style.transform = cubeAt(FACE_TURN[v]);
    });
  }
  function describe() {
    const many = (roll.count || 1) > 1;
    const side = (n, who) => (n ? `${who} perdeu ${n}` : `${who} sem perdas`);
    return `${many ? `${roll.count} rolagens: ` : ''}${side(roll.lossA, 'ataque')}, ${side(roll.lossD, 'defesa')}`.replace(/^./, (c) => c.toUpperCase());
  }
  const board = {
    el,
    hide() { roll = null; clear('ready'); el.hidden = true; },
    // Antes de rolar: quantos dados cada lado vai usar.
    ready(a, d) {
      roll = null;
      clear('ready');
      setDice(attack, null, a);
      setDice(defense, null, d);
      text.textContent = `${a} ${a === 1 ? 'dado' : 'dados'} contra ${d}`;
    },
    // Começa a rolar; os valores já estão decididos, a animação só chega neles.
    roll(r, ms) {
      roll = r;
      clear('rolling');
      setDice(attack, r.a, r.a.length);
      setDice(defense, r.d, r.d.length);
      text.textContent = 'Rolando…';
      const spin = (list, values) => values.forEach((v, i) => {
        const x = (i % 2 ? -1 : 1) * (540 + i * 90);
        const y = (i % 2 ? 1 : -1) * (450 + i * 180);
        spins.push(list[i].cube.animate(
          [{ transform: cubeAt(FACE_TURN[v], x, y) }, { transform: cubeAt(FACE_TURN[v]) }],
          { duration: ms * (0.78 + i * 0.11), easing: 'cubic-bezier(0.15, 0.6, 0.25, 1)' }));
        spins.push(list[i].el.animate(
          [{ transform: 'translateY(-70%) scale(1.08)' }, { transform: 'translateY(0)', offset: 0.45 }, { transform: 'translateY(-16%)', offset: 0.65 }, { transform: 'translateY(0)' }],
          { duration: ms * (0.78 + i * 0.11), easing: 'ease-out' }));
      });
      spin(attack, r.a);
      spin(defense, r.d);
    },
    // Dados parados: mostra quem venceu cada par.
    reveal() {
      if (!roll || el.dataset.state === 'done') return;
      const r = roll;
      clear('done');
      const n = pairs();
      for (let i = 0; i < 3; i++) {
        const aWins = i < n && r.a[i] > r.d[i];
        attack[i].el.classList.toggle('is-lost', i < n && !aWins);
        attack[i].el.classList.toggle('is-idle', i >= n && i < r.a.length);
        defense[i].el.classList.toggle('is-lost', i < n && aWins);
        defense[i].el.classList.toggle('is-idle', i >= n && i < r.d.length);
        if (i < n) marks[i].className = `pair-mark ${aWins ? 'to-attack' : 'to-defense'}`;
      }
      lossA.textContent = r.lossA ? `−${r.lossA}` : '';
      lossD.textContent = r.lossD ? `−${r.lossD}` : '';
      text.textContent = describe();
    },
    show(r) {
      roll = r;
      clear('rolling');
      setDice(attack, r.a, r.a.length);
      setDice(defense, r.d, r.d.length);
      board.reveal();
    },
    get current() { return roll; },
  };
  return board;
}

function dot(color, cls = 'dot') {
  return h('span', { class: cls, style: { background: color }, 'aria-hidden': 'true' });
}

function iconButton(name, label, onClick, extra = {}) {
  return h('button', { type: 'button', class: `btn-icon ${extra.class || ''}`, 'aria-label': label, title: label, onClick, ...extra.attrs }, icon(name), extra.badge != null ? h('span', { class: 'badge' }, extra.badge) : null);
}

function button(label, onClick, { variant = 'secondary', iconName, disabled, cls = '', attrs = {} } = {}) {
  return h('button', { type: 'button', class: `btn btn-${variant} ${cls}`, onClick, disabled: !!disabled, ...attrs }, iconName ? icon(iconName) : null, h('span', null, label));
}

function screen(cls, ...kids) {
  return h('main', { class: `screen ${cls}` }, ...kids);
}

function topNav(title, onBack) {
  return h('header', { class: 'nav' },
    onBack ? iconButton('back', 'Voltar', onBack, { class: 'nav-back' }) : h('span', { class: 'nav-spacer' }),
    h('h1', { class: 'nav-title' }, title),
    h('span', { class: 'nav-spacer' }));
}

export function setBusy(btn, busy, label) {
  if (!btn) return;
  btn.disabled = !!busy;
  btn.classList.toggle('is-busy', !!busy);
  const span = btn.querySelector('span');
  if (span && label) span.textContent = label;
}

function segmented(name, options, value, onChange, { disabled = false } = {}) {
  const wrap = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': name });
  for (const o of options) {
    const b = h('button', {
      type: 'button', role: 'radio', class: 'seg', 'aria-checked': String(o.value === value), disabled,
      onClick: () => {
        if (disabled) return;
        wrap.querySelectorAll('.seg').forEach((x) => x.setAttribute('aria-checked', 'false'));
        b.setAttribute('aria-checked', 'true');
        onChange(o.value);
      },
    }, o.label);
    b.dataset.value = String(o.value);
    wrap.append(b);
  }
  wrap.set = (v) => wrap.querySelectorAll('.seg').forEach((x) => x.setAttribute('aria-checked', String(x.dataset.value === String(v))));
  return wrap;
}

function stepper(label, value, min, max, onChange) {
  let v = value;
  const out = h('output', { class: 'stepper-value', 'aria-live': 'polite' }, v);
  const dec = iconButton('minus', `Diminuir ${label}`, () => set(v - 1), { class: 'stepper-btn' });
  const inc = iconButton('plus', `Aumentar ${label}`, () => set(v + 1), { class: 'stepper-btn' });
  function set(n, silent) {
    v = Math.max(min, Math.min(max, n));
    out.textContent = v;
    dec.disabled = v <= min;
    inc.disabled = v >= max;
    if (!silent) onChange(v);
  }
  const el = h('div', { class: 'stepper' }, dec, out, inc);
  set(v, true);
  return { el, set: (n) => set(n, true), setMax: (m) => { max = m; set(v, true); }, setMin: (m) => { min = m; set(v, true); }, get value() { return v; } };
}

const MODE_OPTIONS = [
  { value: 'objetivos', label: 'Objetivos' },
  { value: 'dominacao', label: 'Dominação' },
];
const MODE_HELP = {
  objetivos: 'Cada jogador recebe um objetivo secreto. Vence quem cumprir o seu primeiro.',
  dominacao: 'Vence quem conquistar todos os territórios do mapa.',
};

const LIMIT_OPTIONS = [
  { value: 0, label: 'Livre' },
  { value: 60, label: '60 s' },
  { value: 90, label: '90 s' },
  { value: 120, label: '120 s' },
];
const LIMIT_HELP = 'Livre não tem limite. Quando o tempo acaba, a vez passa sozinha.';
const limitLabel = (n) => (n ? `${n} segundos por turno` : 'Sem limite de tempo');
const mapMeta = (m) => `${m.data.TERRITORIES.length} territórios em ${m.data.REGIONS.length} regiões`;

// Miniatura: um contorno por região, na cor da região.
function mapThumb(m) {
  const box = h('span', { class: 'map-thumb', 'aria-hidden': 'true' });
  Promise.resolve(m.loadGeo()).then((geo) => {
    const NS = 'http://www.w3.org/2000/svg';
    const el = document.createElementNS(NS, 'svg');
    el.setAttribute('viewBox', geo.VIEWBOX);
    for (const r of m.data.REGIONS) {
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', m.data.TERRITORIES.filter((t) => t.region === r.id && geo.SHAPES[t.id]).map((t) => geo.SHAPES[t.id].d).join(''));
      path.setAttribute('fill', r.tint);
      el.append(path);
    }
    box.replaceChildren(el);
  }).catch(() => { /* sem miniatura: o nome basta */ });
  return box;
}

function mapPicker(maps, value, onChange) {
  const wrap = h('div', { class: 'map-grid', role: 'radiogroup', 'aria-label': 'Mapa', id: 'map-picker' });
  for (const m of maps) {
    const b = h('button', { type: 'button', role: 'radio', class: 'map-option', 'aria-checked': String(m.id === value), 'data-map': m.id, onClick: () => { wrap.set(m.id); onChange(m.id); } },
      mapThumb(m), h('span', { class: 'map-name' }, m.name), h('span', { class: 'map-meta' }, mapMeta(m)));
    wrap.append(b);
  }
  wrap.set = (id) => wrap.querySelectorAll('.map-option').forEach((x) => x.setAttribute('aria-checked', String(x.dataset.map === id)));
  return wrap;
}

/* ------------------------------------------------------------------ */
/* Toasts                                                              */
/* ------------------------------------------------------------------ */

let toastHost = null;
export function clearToasts() {
  if (toastHost) toastHost.replaceChildren();
}
export function toast(msg, kind = 'info', ms = 2600) {
  if (!toastHost || !document.body.contains(toastHost)) {
    toastHost = h('div', { class: 'toasts', 'aria-live': 'polite', role: 'status' });
    document.body.append(toastHost);
  }
  const t = h('div', { class: `toast toast-${kind}` }, kind === 'error' ? h('span', { class: 'toast-mark', 'aria-hidden': 'true' }, '!') : null, h('span', null, msg));
  toastHost.append(t);
  while (toastHost.children.length > 3) toastHost.firstChild.remove();
  setTimeout(() => {
    t.classList.add('is-leaving');
    setTimeout(() => t.remove(), 220);
  }, ms);
}

/* ------------------------------------------------------------------ */
/* Folha deslizável (sheet) genérica                                   */
/* ------------------------------------------------------------------ */

let openSheetRef = null;
export function openSheet({ title, subtitle, content, footer, cls = '', onClose }) {
  closeSheet();
  const prevFocus = document.activeElement;
  const panel = h('section', { class: `sheet ${cls}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title, tabindex: '-1' },
    h('div', { class: 'sheet-grip', 'aria-hidden': 'true' }),
    h('header', { class: 'sheet-head' },
      h('div', null, h('h2', { class: 'sheet-title' }, title), subtitle ? h('p', { class: 'sheet-sub' }, subtitle) : null),
      iconButton('close', 'Fechar', () => closeSheet())),
    h('div', { class: 'sheet-body' }, content),
    footer ? h('footer', { class: 'sheet-foot' }, footer) : null);
  const backdrop = h('div', { class: 'sheet-backdrop', onClick: (e) => { if (e.target === backdrop) closeSheet(); } }, panel);
  const onKey = (e) => { if (e.key === 'Escape') closeSheet(); };
  document.addEventListener('keydown', onKey);
  // Com a folha aberta, o resto da página não recebe foco nem é lido (só os avisos).
  const behind = [...document.body.children].filter((el) => !el.inert && !el.classList.contains('toasts'));
  behind.forEach((el) => { el.inert = true; });
  document.body.append(backdrop);
  requestAnimationFrame(() => { backdrop.classList.add('is-open'); panel.focus({ preventScroll: true }); });
  openSheetRef = { backdrop, onKey, onClose, prevFocus, panel, behind };
  return openSheetRef;
}
export function closeSheet() {
  if (!openSheetRef) return;
  const { backdrop, onKey, onClose, prevFocus, behind } = openSheetRef;
  openSheetRef = null;
  document.removeEventListener('keydown', onKey);
  behind.forEach((el) => { el.inert = false; });
  backdrop.remove();
  // O botão que abriu a folha pode ter sido refeito enquanto ela estava aberta.
  const back = prevFocus && !prevFocus.isConnected && prevFocus.id ? document.getElementById(prevFocus.id) : prevFocus;
  if (back && back.focus) back.focus({ preventScroll: true });
  if (onClose) onClose();
}
export function sheetIsOpen(cls) {
  return !!openSheetRef && (!cls || openSheetRef.panel.classList.contains(cls));
}

// Chama fn depois de n toques seguidos no mesmo lugar.
function tapsInARow(n, fn) {
  let times = [];
  return () => {
    const now = performance.now();
    times = [...times.filter((x) => now - x < 2500), now];
    if (times.length >= n) { times = []; fn(); }
  };
}

/* ------------------------------------------------------------------ */
/* Tela: Início                                                        */
/* ------------------------------------------------------------------ */

export function renderHome(root, { name, resume, maps, onName, onCreate, onJoin, onLocal, onBots, onResume, onDismissResume, onRules, theme, onTheme, onSecret }) {
  const nameInput = h('input', {
    id: 'home-name', class: 'input', type: 'text', maxlength: '16', autocomplete: 'nickname',
    autocapitalize: 'words', spellcheck: 'false', placeholder: 'Como quer ser chamado', value: name || '',
    onInput: (e) => onName(e.target.value),
  });
  const getName = () => nameInput.value.trim();
  const need = (fn) => (e) => {
    if (!getName()) {
      nameInput.focus();
      nameInput.classList.add('is-invalid');
      hint.textContent = 'Digite seu nome para os outros saberem quem é você.';
      return;
    }
    fn(getName(), e.currentTarget);
  };
  const hint = h('p', { class: 'field-hint', id: 'home-name-hint', 'aria-live': 'polite' });
  nameInput.setAttribute('aria-describedby', 'home-name-hint');
  nameInput.addEventListener('input', () => { nameInput.classList.remove('is-invalid'); hint.textContent = ''; });

  const row = (iconName, title, desc, onClick, id) => h('button', { type: 'button', class: 'list-row', id, onClick },
    h('span', { class: 'list-icon' }, icon(iconName)),
    h('span', { class: 'list-text' }, h('span', { class: 'list-title' }, title), h('span', { class: 'list-desc' }, desc)),
    icon('chevron', 'icon list-chev'));

  root.replaceChildren(screen('screen-home',
    h('div', { class: 'home-wrap' },
      h('div', { class: 'home-brand' },
        onSecret ? h('span', { id: 'home-mark', onClick: tapsInARow(5, onSecret) }, brandMark()) : brandMark(),
        h('h1', { class: 'home-title' }, 'Conquista das Américas'),
        h('p', { class: 'home-lede' }, 'Estratégia por turnos, com exércitos, dados e objetivos secretos. Jogue com amigos pelo celular ou PC, cada um no seu aparelho.')),
      resume ? h('div', { class: 'resume', id: 'resume-card' },
        h('button', { type: 'button', class: 'resume-go', id: 'btn-resume', onClick: () => onResume(resume) },
          h('span', { class: 'resume-text' },
            h('span', { class: 'resume-title' }, 'Voltar para a sala ', h('strong', null, resume.code)),
            h('span', { class: 'resume-desc' }, resume.isHost ? 'Você é o anfitrião desta sala'
              : resume.missing ? 'O anfitrião não foi encontrado. Tente mais tarde ou dispense este aviso.' : 'Reconectar como o mesmo jogador')),
          icon('arrow')),
        resume.isHost ? null : iconButton('close', `Dispensar a sala ${resume.code}`, (e) => {
          e.currentTarget.closest('.resume').remove();
          nameInput.focus({ preventScroll: true });
          onDismissResume(resume);
        }, { class: 'btn-icon-quiet', attrs: { id: 'btn-resume-dismiss' } })) : null,
      h('div', { class: 'field' },
        h('label', { class: 'label', for: 'home-name' }, 'Seu nome'),
        nameInput, hint),
      h('div', { class: 'home-actions' },
        button('Criar sala', need((n, btn) => onCreate(n, btn)), { variant: 'primary', iconName: 'users', cls: 'btn-lg', attrs: { id: 'btn-create' } }),
        button('Entrar com código', need((n) => onJoin(n)), { variant: 'secondary', iconName: 'link', cls: 'btn-lg', attrs: { id: 'btn-join' } })),
      h('section', { class: 'group' },
        h('h2', { class: 'group-title' }, 'Neste aparelho'),
        h('p', { class: 'group-note' }, 'Jogar neste aparelho funciona sem outras pessoas.'),
        h('div', { class: 'list' },
          row('device', 'Jogar neste aparelho', 'De 2 a 6 pessoas passando o mesmo aparelho', () => onLocal(getName()), 'btn-local'),
          row('chip', 'Contra o computador', 'Você contra 1 a 5 adversários automáticos', () => onBots(getName()), 'btn-bots'),
          row('book', 'Como jogar', 'As regras em dois minutos', onRules, 'btn-rules'))),
      onTheme ? h('div', { class: 'list' }, themeSetting(theme, onTheme)) : null,
      h('p', { class: 'home-foot' }, `Jogo original. ${maps.length > 1 ? 'Mapas' : 'Mapa'}: ${maps.map((m) => m.name).join(', ')}.`))));
}

/* ------------------------------------------------------------------ */
/* Tela: Entrar com código                                             */
/* ------------------------------------------------------------------ */

export function renderJoin(root, { code = '', name = '', onBack, onSubmit, onName, onEdit = () => {} }) {
  const clean = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  const codeInput = h('input', {
    id: 'join-code', class: 'input input-code', type: 'text', inputmode: 'text', maxlength: '5',
    autocapitalize: 'characters', autocomplete: 'off', autocorrect: 'off', spellcheck: 'false',
    placeholder: 'ABCDE', value: clean(code), 'aria-describedby': 'join-hint',
  });
  const nameInput = h('input', { id: 'join-name', class: 'input', type: 'text', maxlength: '16', autocomplete: 'nickname', autocapitalize: 'words', placeholder: 'Como quer ser chamado', value: name, onInput: (e) => onName && onName(e.target.value) });
  const hint = h('p', { class: 'field-hint', id: 'join-hint', 'aria-live': 'polite' }, 'O código tem 5 letras e aparece na tela de quem criou a sala.');
  const submit = button('Entrar na sala', null, { variant: 'primary', cls: 'btn-lg btn-block', attrs: { id: 'btn-join-submit', type: 'submit' } });
  submit.type = 'submit';
  const form = h('form', { class: 'stack', novalidate: true },
    h('div', { class: 'field' }, h('label', { class: 'label', for: 'join-code' }, 'Código da sala'), codeInput, hint),
    h('div', { class: 'field' }, h('label', { class: 'label', for: 'join-name' }, 'Seu nome'), nameInput),
    submit);
  codeInput.addEventListener('input', () => {
    const c = clean(codeInput.value);
    if (c !== codeInput.value) codeInput.value = c;
    onEdit(); // mexeu no código: para de procurar o anterior
    setBusy(submit, false, 'Entrar na sala');
    codeInput.classList.remove('is-invalid');
    hint.classList.remove('is-error');
    hint.textContent = 'O código tem 5 letras e aparece na tela de quem criou a sala.';
  });
  const fail = (msg, el = codeInput) => {
    hint.textContent = msg;
    hint.classList.add('is-error');
    el.classList.add('is-invalid');
    el.focus();
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const c = clean(codeInput.value);
    const n = nameInput.value.trim();
    if (c.length !== 5) return fail('Confira o código: são 5 letras.');
    if (!n) return fail('Digite seu nome.', nameInput);
    onSubmit({ code: c, name: n }, {
      busy: (b) => setBusy(submit, b, b ? 'Conectando…' : 'Entrar na sala'),
      note: (msg) => { hint.classList.remove('is-error'); hint.textContent = msg; },
      fail,
    });
  });
  root.replaceChildren(screen('screen-form', topNav('Entrar com código', onBack), h('div', { class: 'form-wrap' }, form)));
  setTimeout(() => (codeInput.value.length === 5 ? nameInput : codeInput).focus({ preventScroll: true }), 50);
}

/* ------------------------------------------------------------------ */
/* Tela: configuração do modo local (mesmo aparelho / contra bots)     */
/* ------------------------------------------------------------------ */

export function renderLocalSetup(root, { vsBots, name = '', colors, maps, mapId = maps[0].id, onBack, onStart }) {
  let mode = 'objetivos';
  let turnLimit = 0;
  const names = vsBots ? [name || 'Você'] : [name || '', ''];
  let bots = vsBots ? 2 : 0;
  const list = h('div', { class: 'list players-edit' });
  const total = () => names.length + bots;
  const countNote = h('p', { class: 'field-hint' });
  let botStepper;
  const addBtn = button('Adicionar pessoa', () => { if (total() < 6) { names.push(''); draw(); focusLast(); } }, { variant: 'ghost', iconName: 'plus', attrs: { id: 'btn-add-person' } });

  function focusLast() {
    const inputs = list.querySelectorAll('input');
    inputs[inputs.length - 1]?.focus();
  }
  function draw() {
    list.replaceChildren(...names.map((n, i) => {
      const input = h('input', {
        class: 'input input-inline', type: 'text', maxlength: '16', autocapitalize: 'words', autocomplete: 'off',
        value: n, placeholder: `Jogador ${i + 1}`, 'aria-label': `Nome do jogador ${i + 1}`,
        onInput: (e) => { names[i] = e.target.value; },
      });
      return h('div', { class: 'player-edit' },
        dot(colors[i]?.hex || '#999', 'dot dot-lg'),
        input,
        !vsBots && names.length > 2 ? iconButton('close', `Remover jogador ${i + 1}`, () => { names.splice(i, 1); draw(); }, { class: 'btn-icon-quiet' }) : null);
    }));
    addBtn.hidden = vsBots || total() >= 6;
    const maxBots = 6 - names.length;
    const minBots = vsBots ? 1 : 0;
    botStepper?.setMax(maxBots);
    botStepper?.setMin(minBots);
    countNote.textContent = `${total()} de 6 jogadores no total.${total() === 2 ? ' O jogo fica melhor com 3 ou mais.' : ''}`;
  }
  botStepper = stepper('computadores', bots, vsBots ? 1 : 0, 6 - names.length, (v) => { bots = v; draw(); });
  draw();

  const modeHelp = h('p', { class: 'muted small' }, MODE_HELP[mode]);
  const go = button(vsBots ? 'Começar partida' : 'Começar', (e) => {
    const finalNames = names.map((n, i) => n.trim() || `Jogador ${i + 1}`);
    if (finalNames.length + bots < 2) { toast('São precisos pelo menos 2 jogadores.', 'error'); return; }
    onStart({ names: finalNames, bots, mode, mapId, turnLimit }, e.currentTarget);
  }, { variant: 'primary', cls: 'btn-lg btn-block', attrs: { id: 'btn-local-start' } });

  root.replaceChildren(screen('screen-form',
    topNav(vsBots ? 'Contra o computador' : 'Jogar neste aparelho', onBack),
    h('div', { class: 'form-wrap stack-lg' },
      h('p', { class: 'lede' }, vsBots
        ? 'Escolha quantos adversários automáticos vão jogar com você.'
        : 'Escreva o nome de quem vai jogar. Entre um turno e outro o aparelho pede para ser passado adiante.'),
      h('section', { class: 'stack' },
        h('h2', { class: 'section-title' }, vsBots ? 'Você' : 'Pessoas'),
        list,
        addBtn),
      h('section', { class: 'stack' },
        h('div', { class: 'row-between' },
          h('div', null, h('h2', { class: 'section-title' }, 'Computador'), h('p', { class: 'muted small' }, 'Adversários que jogam sozinhos')),
          botStepper.el),
        countNote),
      h('section', { class: 'stack' },
        h('h2', { class: 'section-title' }, 'Mapa'),
        mapPicker(maps, mapId, (v) => { mapId = v; })),
      h('section', { class: 'stack' },
        h('h2', { class: 'section-title' }, 'Tempo por turno'),
        segmented('Tempo por turno', LIMIT_OPTIONS, turnLimit, (v) => { turnLimit = v; }),
        h('p', { class: 'muted small' }, LIMIT_HELP)),
      h('section', { class: 'stack' },
        h('h2', { class: 'section-title' }, 'Modo de vitória'),
        segmented('Modo de vitória', MODE_OPTIONS, mode, (v) => { mode = v; modeHelp.textContent = MODE_HELP[v]; }),
        modeHelp),
      go)));
  if (!vsBots) setTimeout(() => list.querySelector('input')?.focus({ preventScroll: true }), 50);
}

/* ------------------------------------------------------------------ */
/* Tela: Sala de espera                                                */
/* ------------------------------------------------------------------ */

// Mapa, tempo e modo: na sala de espera e, entre uma partida e outra, na tela final do anfitrião.
function matchControls({ maps, onMap, onLimit, onMode }) {
  const section = (title, ...kids) => h('section', { class: 'stack' }, h('h2', { class: 'section-title' }, title), ...kids);
  const map = mapPicker(maps, null, onMap);
  const limit = segmented('Tempo por turno', LIMIT_OPTIONS, 0, onLimit);
  const mode = segmented('Modo de vitória', MODE_OPTIONS, 'objetivos', onMode);
  const help = h('p', { class: 'muted small' });
  return {
    nodes: [
      section('Mapa', map),
      section('Tempo por turno', limit, h('p', { class: 'muted small' }, LIMIT_HELP)),
      section('Modo de vitória', mode, help)],
    set(m) {
      map.set(m.map.id);
      limit.set(m.limit);
      mode.set(m.mode);
      help.textContent = MODE_HELP[m.mode];
    },
  };
}
const matchOf = (lobby, maps) => ({
  map: maps.find((m) => m.id === lobby?.mapId) || maps[0],
  limit: lobby?.turnLimit || 0,
  mode: lobby?.mode || 'objetivos',
});
const matchText = ({ map, limit, mode }) => `${map.name}, ${limitLabel(limit).toLowerCase()}, modo ${mode === 'dominacao' ? 'Dominação' : 'Objetivos'}`;

export function renderLobby(root, h0) {
  const { code, link, canShare, onBack, onCopy, onShare, maps, onAddBot, onRemove, onMode, onMap, onLimit, onRules, onStart, onReconnect } = h0;
  const players = h('ul', { class: 'list lobby-players', id: 'lobby-players' });
  const count = h('span', { class: 'muted' });
  const options = h('div', { class: 'stack-lg', id: 'lobby-options' });
  let controls = null; // seletores do anfitrião, criados uma vez
  let shownOptions = null;
  const footer = h('div', { class: 'lobby-foot' });
  const status = h('span', { class: 'status-inline' });
  const reconnectBtn = button('Reconectar', () => onReconnect && onReconnect(), { variant: 'secondary', cls: 'btn-sm', iconName: 'restart', attrs: { id: 'btn-reconnect-lobby', hidden: true } });
  const statusBox = h('div', { class: 'lobby-status', hidden: true }, status, reconnectBtn);
  const botBtn = button('Adicionar computador', onAddBot, { variant: 'ghost', iconName: 'plus', attrs: { id: 'btn-add-bot' } });

  const codeEl = h('div', { class: 'room-code', 'aria-label': `Código da sala ${code.split('').join(' ')}` }, ...code.split('').map((c) => h('span', { 'aria-hidden': 'true' }, c)));

  root.replaceChildren(screen('screen-lobby',
    topNav('Sala de espera', onBack),
    h('div', { class: 'lobby-wrap' },
      h('section', { class: 'invite' },
        h('p', { class: 'invite-label' }, 'Código da sala'),
        codeEl,
        h('p', { class: 'invite-help' }, 'Mande o link para quem vai jogar. Quem abrir entra direto nesta sala.'),
        h('p', { class: 'invite-help', id: 'invite-keep' }, 'Deixe o jogo aberto na tela. Se você trocar de aplicativo, a sala pausa e volta quando você voltar.'),
        h('div', { class: 'invite-actions' },
          button('Copiar link', onCopy, { variant: 'secondary', iconName: 'copy', attrs: { id: 'btn-copy' } }),
          canShare ? button('Compartilhar', onShare, { variant: 'secondary', iconName: 'share', attrs: { id: 'btn-share' } }) : null),
        h('p', { class: 'invite-link' }, link)),
      h('section', { class: 'stack' },
        h('div', { class: 'row-between' }, h('h2', { class: 'section-title' }, 'Jogadores'), count),
        players,
        botBtn),
      options,
      button('Como jogar', onRules, { variant: 'ghost', iconName: 'book', attrs: { id: 'btn-rules' } }),
      statusBox),
    footer));

  return {
    update({ lobby, me, isHost, statusText, canReconnect = false }) {
      const ps = lobby?.players || [];
      count.textContent = `${ps.length} de 6`;
      players.replaceChildren(...ps.map((p, i) => {
        const tags = [];
        if (p.id === me) tags.push('Você');
        if (lobby.host ? p.id === lobby.host : i === 0) tags.push('Anfitrião');
        if (p.isBot) tags.push('Computador');
        const offline = !p.isBot && p.online === false;
        return h('li', { class: 'player-row' },
          dot(p.color, 'dot dot-lg'),
          h('span', { class: 'player-name' }, h('span', { class: 'player-name-text' }, p.name), h('span', { class: 'player-tags' }, tags.join(' · '))),
          offline ? h('span', { class: 'pill pill-warn' }, 'Desconectado') : null,
          isHost && p.id !== me ? iconButton('close', `Remover ${p.name}`, () => onRemove(p.id), { class: 'btn-icon-quiet' }) : null);
      }));
      botBtn.hidden = !isHost || ps.length >= 6;
      const { map, limit, mode } = matchOf(lobby, maps);
      const section = (title, ...kids) => h('section', { class: 'stack' }, h('h2', { class: 'section-title' }, title), ...kids);
      if (isHost) {
        if (!controls) {
          controls = matchControls({ maps, onMap, onLimit, onMode });
          options.replaceChildren(...controls.nodes);
        }
        controls.set({ map, limit, mode });
      } else if (shownOptions !== `${map.id}:${limit}:${mode}`) {
        shownOptions = `${map.id}:${limit}:${mode}`;
        options.replaceChildren(section('Partida',
          h('div', { class: 'match-info' }, mapThumb(map),
            h('div', null,
              h('p', { class: 'match-map' }, map.name),
              h('p', { class: 'muted small' }, mapMeta(map)),
              h('p', { class: 'muted small' }, limitLabel(limit)))),
          h('p', { class: 'mode-readonly' }, h('strong', null, mode === 'dominacao' ? 'Dominação' : 'Objetivos'), ' · ', MODE_HELP[mode])));
      }
      status.textContent = statusText || '';
      status.hidden = !statusText;
      reconnectBtn.hidden = !(canReconnect && onReconnect);
      statusBox.hidden = status.hidden && reconnectBtn.hidden;
      if (isHost) {
        const ok = ps.length >= 2;
        footer.replaceChildren(...[
          ps.length === 2 ? h('p', { class: 'foot-hint' }, 'Dá para jogar com 2, mas fica melhor com 3 ou mais.') : null,
          ok ? null : h('p', { class: 'foot-hint' }, 'São precisos pelo menos 2 jogadores. Convide alguém ou adicione o computador.'),
          button('Começar partida', onStart, { variant: 'primary', cls: 'btn-lg btn-block', disabled: !ok, attrs: { id: 'btn-start' } })].filter(Boolean));
      } else {
        footer.replaceChildren(h('p', { class: 'foot-wait' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Esperando o anfitrião começar a partida'));
      }
    },
  };
}

/* ------------------------------------------------------------------ */
/* Tela: carregando / erro                                             */
/* ------------------------------------------------------------------ */

export function renderMessage(root, { title, text, action, onAction }) {
  root.replaceChildren(screen('screen-message',
    h('div', { class: 'message-wrap' },
      brandMark(),
      h('h1', { class: 'message-title' }, title),
      text ? h('p', { class: 'muted' }, text) : null,
      action ? button(action, onAction, { variant: 'primary', cls: 'btn-lg' }) : h('span', { class: 'spinner spinner-lg', 'aria-hidden': 'true' }))));
}

/* ------------------------------------------------------------------ */
/* Tela: Jogo (HUD sobre o mapa)                                       */
/* ------------------------------------------------------------------ */

const LOCK_MS = 500;
const LOCK_MAX_MS = 1500;

export function createGameScreen(root, cb) {
  // Toque duplo: logo depois que o painel muda, o segundo toque cairia num botão que a pessoa
  // ainda não viu. Encerrar, ocupar e confirmar a passagem ficam travados por um instante;
  // tocar durante a trava a renova, até LOCK_MAX_MS. Atacar e colocar não têm trava.
  let lockUntil = 0;
  let lockSince = 0;
  let lockTimer = null;
  const now = () => performance.now();
  const paintLock = () => {
    clearTimeout(lockTimer);
    const left = lockUntil - now();
    for (const b of root.querySelectorAll('.is-guarded')) {
      if (left > 0) b.setAttribute('aria-disabled', 'true');
      else b.removeAttribute('aria-disabled');
    }
    if (left > 0) lockTimer = setTimeout(paintLock, left + 1);
  };
  const lock = () => { lockSince = now(); lockUntil = lockSince + LOCK_MS; paintLock(); };
  function guarded(label, onClick, opts) {
    return button(label, () => {
      if (now() < lockUntil) { lockUntil = Math.min(now() + LOCK_MS, lockSince + LOCK_MAX_MS); paintLock(); return; }
      lock(); // e o próprio botão não dispara duas vezes
      onClick();
    }, { ...opts, cls: `${(opts && opts.cls) || ''} is-guarded` });
  }

  const mapEl = h('div', { id: 'map', class: 'map', 'aria-label': 'Mapa' });
  const turnDot = dot('#999', 'dot');
  const turnName = h('span', { class: 'turn-name' });
  const turnMeta = h('span', { class: 'turn-meta' });
  const statusDot = h('span', { class: 'conn', role: 'img' });
  const statusText = h('span', { class: 'conn-text' });
  let metaText = '';
  const paintMeta = () => {
    const [phase, round] = metaText.split(' · ');
    turnMeta.replaceChildren(phase, round ? h('span', { class: 'turn-round' }, ` · ${round}`) : '');
  };
  const cardsBtn = iconButton('cards', 'Cartas', () => cb.onCards(), { class: 'hud-btn', badge: '0', attrs: { id: 'btn-cards' } });
  const missionBtn = iconButton('flag', 'Meu objetivo', () => cb.onMission(), { class: 'hud-btn', attrs: { id: 'btn-mission' } });
  // Nas salas o mesmo botão abre a conversa e o histórico, em abas.
  const logBtn = cb.talk
    ? iconButton('chat', 'Conversa e histórico', () => cb.onLog(), { class: 'hud-btn', badge: '0', attrs: { id: 'btn-log' } })
    : iconButton('history', 'Histórico', () => cb.onLog(), { class: 'hud-btn', attrs: { id: 'btn-log' } });
  if (cb.talk) logBtn.querySelector('.badge').hidden = true;
  const menuBtn = iconButton('more', 'Mais opções', () => cb.onMenu(), { class: 'hud-btn', attrs: { id: 'btn-menu' } });
  // Faixa de "sem conexão" com o botão Reconectar (só aparece com status 'offline').
  const reconnectBtn = button('Reconectar', () => cb.onReconnect && cb.onReconnect(), { variant: 'primary', cls: 'btn-sm', iconName: 'restart', attrs: { id: 'btn-reconnect' } });
  const offlineBar = h('div', { class: 'hud-offline', hidden: true, role: 'status' },
    h('span', { class: 'hud-offline-text' }, 'Sem conexão com a sala.'), reconnectBtn);
  // O dono da sala sumiu e este aparelho pode continuar a partida.
  const takeText = h('span', { class: 'hud-offline-text' });
  const takeBtn = button('Assumir a sala', () => cb.onTakeOver && cb.onTakeOver(), { variant: 'primary', cls: 'btn-sm', attrs: { id: 'btn-takeover' } });
  const takeBar = h('div', { class: 'hud-offline', id: 'takeover', hidden: true, role: 'status' }, takeText, takeBtn);
  const paintBars = () => { offlineBar.hidden = !takeBar.hidden || !offline; };
  let offline = false;

  const clockText = h('span', { class: 'clock-n' });
  const clock = h('span', { class: 'clock', id: 'clock', role: 'timer', hidden: true }, icon('clock'), clockText);
  let clockTimer = null;
  const score = h('ul', { class: 'score', id: 'score', 'aria-label': 'Placar: territórios e exércitos' });
  let scoreKey = null;
  const banner = h('div', { class: 'banner', id: 'banner', 'aria-live': 'polite' });

  const topbar = h('header', { class: 'hud-top' },
    h('div', { class: 'hud-turn', 'aria-live': 'polite' },
      turnDot,
      h('span', { class: 'hud-turn-text' }, turnName, h('span', { class: 'turn-meta-line' }, turnMeta, statusText))),
    clock,
    h('div', { class: 'hud-actions' }, h('span', { class: 'conn-wrap' }, statusDot), missionBtn, cardsBtn, logBtn, menuBtn),
    score,
    offlineBar,
    takeBar);

  const board = createDiceBoard();
  const panelHead = h('div', { class: 'panel-part' });
  const panelBody = h('div', { class: 'panel-part' });
  // A mesa de dados fica sempre no mesmo lugar do painel: trocar o resto não corta a rolagem.
  const panel = h('section', { class: 'hud-panel', id: 'panel', tabindex: '-1', 'aria-label': 'Painel da jogada' }, panelHead, board.el, panelBody);
  const overlay = h('div', { class: 'handoff', hidden: true });
  const recapEl = h('aside', { class: 'recap', id: 'recap', hidden: true, 'aria-label': 'O que aconteceu desde a sua última vez' });

  root.replaceChildren(h('main', { class: 'screen screen-game' }, mapEl, banner, recapEl, topbar, panel, overlay));

  // Publica no contêiner do mapa quanto da tela o HUD cobre (para o map.js enquadrar o mapa):
  // --hud-top / --hud-bottom em px e o atributo data-hud-insets="top,right,bottom,left"
  // (mais a borda direita e a de cima do painel, quando ele é um cartão no canto).
  // Dentro de um turno a altura reservada ao painel só cresce, para o mapa não ficar pulando.
  // Quando os outros jogam, o espaço da mesa de dados já fica reservado.
  let panelReserve = 0;
  const PANEL_ROOM = 360; // altura do cartão com a mesa de dados aberta
  let cornerTop = Infinity;
  let cornerFor = '';
  const boardRoom = () => (panel.classList.contains('is-watching') && board.el.hidden ? 180 : 0);
  const publishInsets = () => {
    const vw = window.innerWidth;
    const top = Math.round(topbar.getBoundingClientRect().bottom);
    const pr = panel.getBoundingClientRect();
    const vh = window.innerHeight;
    // painel largo ou tela em retrato: o painel tira espaço de baixo; em paisagem ele é um cartão no canto
    const fromBottom = pr.width > vw * 0.7 || vh >= vw;
    if (fromBottom) panelReserve = Math.min(Math.max(panelReserve, Math.round(vh - pr.top) + boardRoom()), Math.round(vh * 0.55));
    const bottom = fromBottom ? panelReserve : 0;
    // cartão flutuante: o mapa fica no meio da tela e só desvia do canto que o painel ocupa. A
    // altura já conta com a mesa de dados, para o mapa não mudar de tamanho quando ela aparece.
    if (cornerFor !== `${vw}x${vh}`) { cornerTop = Infinity; cornerFor = `${vw}x${vh}`; }
    cornerTop = Math.min(cornerTop, Math.round(pr.top), Math.round(pr.bottom - Math.min(PANEL_ROOM, vh - 80)));
    const corner = fromBottom ? '' : `,${Math.round(pr.right) + 6},${Math.max(1, cornerTop - 6)}`;
    mapEl.style.setProperty('--hud-top', `${top}px`);
    mapEl.style.setProperty('--hud-bottom', `${bottom}px`);
    mapEl.dataset.hudInsets = `${top},0,${bottom},0${corner}`;
  };
  let ro = null;
  if (typeof ResizeObserver === 'function') {
    ro = new ResizeObserver(publishInsets);
    ro.observe(topbar);
    ro.observe(panel);
  }
  window.addEventListener('resize', publishInsets);
  let destroyed = false;

  let lastKey = null;
  let lastShape = null; // o que muda os botões de lugar: fase e escolhas de origem e destino
  let ui = { dice: null, slider: null };

  // O painel é refeito a cada estado: o foco volta ao controle equivalente ou, se ele não
  // existe mais, ao painel (nunca a um botão novo).
  function keepFocus(rebuild) {
    const a = document.activeElement;
    const inside = a && a !== panel && panel.contains(a);
    const label = inside && a.getAttribute('aria-label');
    rebuild();
    if (!inside || a.isConnected) return;
    const same = [...panel.querySelectorAll('button, input')].find((el) => !el.disabled && (a.id ? el.id === a.id
      : a.dataset.value != null ? el.dataset.value === a.dataset.value
        : label && el.getAttribute('aria-label') === label));
    (same || panel).focus({ preventScroll: true });
  }

  function setPanel(model) {
    const key = JSON.stringify(model);
    if (key === lastKey) return;
    lastKey = key;
    panel.className = `hud-panel panel-${model.kind}${model.compact ? ' is-compact' : ''}${model.watching ? ' is-watching' : ''}`;
    const { head = [], body = [] } = buildPanel(model);
    keepFocus(() => {
      panelHead.replaceChildren(...head.filter(Boolean));
      panelBody.replaceChildren(...body.filter(Boolean));
    });
    const shape = `${model.kind}:${!!model.from}:${!!model.to}`;
    if (shape !== lastShape) lock();
    else paintLock();
    lastShape = shape;
    const b = model.board;
    if (!b) board.hide();
    else if (b.roll) {
      const cur = board.current;
      if (!cur || JSON.stringify(cur) !== JSON.stringify(b.roll)) board.show(b.roll);
    } else board.ready(b.a, b.d);
  }

  function terrLine(from, to, onClear) {
    const end = (t) => h('span', { class: 'route-end' }, h('span', { class: 'route-n', style: `background:${t.color};color:${inkOn(t.color)}` }, t.armies), h('span', { class: 'route-name' }, t.name));
    return h('div', { class: 'route' },
      end(from),
      icon('arrow', 'icon route-arrow'),
      to ? end(to)
        : h('span', { class: 'route-end route-empty' }, 'escolha no mapa'),
      onClear ? iconButton('close', 'Trocar origem', onClear, { class: 'btn-icon-quiet', attrs: { id: 'btn-clear' } }) : null);
  }

  function sliderBlock(min, max, initial, label) {
    let v = Math.max(min, Math.min(max, initial));
    const out = h('output', { class: 'slider-value', id: 'slider-value' }, v);
    const range = h('input', { type: 'range', class: 'slider', id: 'slider', min, max, step: 1, value: v, 'aria-label': label, disabled: min === max });
    const dec = iconButton('minus', 'Menos um', () => set(v - 1), { class: 'stepper-btn' });
    const inc = iconButton('plus', 'Mais um', () => set(v + 1), { class: 'stepper-btn' });
    function paint() {
      const pct = max === min ? 100 : ((v - min) / (max - min)) * 100;
      range.style.setProperty('--fill', `${pct}%`);
      dec.disabled = v <= min;
      inc.disabled = v >= max;
    }
    function set(n) {
      v = Math.max(min, Math.min(max, n));
      range.value = v;
      out.textContent = v;
      paint();
    }
    range.addEventListener('input', () => set(Number(range.value)));
    paint();
    ui.slider = { get value() { return v; } };
    return h('div', { class: 'slider-block' },
      h('div', { class: 'slider-top' }, dec, h('div', { class: 'slider-readout' }, out, h('span', { class: 'slider-label' }, label)), inc),
      range,
      h('div', { class: 'slider-scale', 'aria-hidden': 'true' }, h('span', null, `mín. ${min}`), h('span', null, `máx. ${max}`)));
  }

  function buildPanel(m) {
    ui.slider = null;
    switch (m.kind) {
      case 'wait':
        return {
          head: [h('div', { class: 'wait' },
            dot(m.color, 'dot dot-lg'),
            h('div', null,
              h('p', { class: 'wait-title' }, m.isBot ? `${m.name} está jogando` : `Vez de ${m.name}`),
              h('p', { class: 'wait-sub' }, m.rollTitle || m.sub)),
            m.isBot ? h('span', { class: 'spinner', 'aria-hidden': 'true' }) : null)],
        };

      case 'place': {
        const els = [];
        els.push(h('div', { class: 'place-head' },
          h('div', { class: 'big-count' },
            h('span', { class: 'big-num', id: 'to-place' }, m.toPlace),
            h('span', { class: 'big-label' }, m.toPlace === 1 ? 'exército para colocar' : 'exércitos para colocar')),
          h('button', { type: 'button', class: `chip-btn${m.mustTrade ? ' is-warn' : m.canTrade ? ' is-ready' : ''}`, id: 'btn-panel-cards', onClick: () => cb.onCards() },
            icon('cards'), h('span', null, m.canTrade ? 'Trocar' : 'Cartas'), h('span', { class: 'chip-count' }, m.cardsCount))));
        if (m.calc) els.push(calcLine(m.calc));
        if (m.regional.length) {
          els.push(h('ul', { class: 'quota', id: 'reinf-detail' },
            h('li', { class: `quota-item${m.free ? '' : ' is-spent'}` }, h('strong', null, m.free), ' em qualquer território'),
            m.regional.map((r) => h('li', { class: 'quota-item is-locked' }, h('strong', null, r.n), ` só em ${r.name}`))));
        }
        if (m.mustTrade) {
          els.push(h('div', { class: 'notice notice-warn', id: 'must-trade' },
            h('p', null, `Você tem ${m.cardsCount} cartas. Troque 3 antes de colocar exércitos.`),
            button('Trocar cartas', () => cb.onCards(), { variant: 'primary', cls: 'btn-sm' })));
        } else {
          // Tocar no mapa só escolhe: os exércitos entram quando a pessoa confirma em Colocar.
          // Sem escolha, os controles ficam no lugar, desligados: o painel não muda de altura e o
          // mapa não se mexe debaixo do dedo de quem toca de novo para somar mais um.
          const { name = '', armies = 0, color, room = 0, n = 0 } = m.last || {};
          els.push(
            h('div', { class: 'last-terr', id: 'last-terr', 'data-empty': m.last ? null : '' },
              h('span', { class: 'last-name' }, m.last ? dot(color, 'dot') : null,
                h('span', { class: 'last-text' },
                  h('span', null, m.last ? name : 'Toque num território seu'),
                  h('span', { class: 'last-n', id: 'place-preview' }, m.last ? `de ${armies} para ${armies + n}` : 'e escolha quantos entram'))),
              h('span', { class: 'last-actions' },
                iconButton('minus', 'Menos um', () => cb.onPlaceCount(n - 1), { class: 'stepper-btn', attrs: { id: 'btn-place-less', disabled: n <= 1 } }),
                h('output', { class: 'last-count', id: 'place-count', 'aria-label': 'Exércitos escolhidos' }, n),
                iconButton('plus', 'Mais um', () => cb.onPlaceCount(n + 1), { class: 'stepper-btn', attrs: { id: 'btn-place-more', disabled: n >= room } }))),
            h('div', { class: 'btn-row btn-row-3' },
              button('Cancelar', () => cb.onPlaceCount(0), { variant: 'secondary', disabled: !m.last, attrs: { id: 'btn-place-cancel' } }),
              button('Tudo', () => cb.onPlaceCount(room), { variant: 'secondary', disabled: n >= room, attrs: { id: 'btn-all', 'aria-label': `Escolher tudo que cabe em ${name}` } }),
              button(n ? `Colocar ${n}` : 'Colocar', () => cb.onPlace(), { variant: 'primary', disabled: !m.last, attrs: { id: 'btn-place', 'aria-label': n ? `Colocar ${n} em ${name}` : 'Colocar' } })));
        }
        return { head: els };
      }

      case 'attack': {
        const end = guarded('Encerrar', () => cb.onEndAttack(), { variant: 'quiet', attrs: { id: 'btn-end-attack', 'aria-label': 'Encerrar ataques' } });
        if (!m.from) {
          return {
            head: [h('div', { class: 'row-between' }, h('p', { class: 'panel-title' }, 'Ataque'), end),
              h('p', { class: 'hint' }, m.noSources ? 'Nenhum território seu tem 2 ou mais exércitos ao lado de um inimigo.' : 'Toque num território seu com 2 ou mais exércitos.')],
          };
        }
        const head = [terrLine(m.from, m.to, () => cb.onClear())];
        if (!m.to) {
          return { head: [...head, h('div', { class: 'row-between' }, h('p', { class: 'hint' }, m.targetsCount ? 'Agora toque num alvo destacado.' : 'Sem vizinhos inimigos aqui. Escolha outro.'), end)] };
        }
        ui.dice = m.dice;
        const pct = Math.round(m.chance * 100);
        const pctText = m.chance > 0 && pct < 1 ? '<1%' : m.chance < 1 && pct > 99 ? '>99%' : `${pct}%`;
        return {
          head,
          body: [
            h('div', { class: 'odds-row' },
              h('div', { class: 'dice-pick' },
                h('span', { class: 'dice-pick-label' }, 'Dados'),
                segmented('Quantidade de dados', Array.from({ length: m.maxDice }, (_, i) => ({ value: i + 1, label: String(i + 1) })), m.dice, (v) => { ui.dice = v; cb.onDice(v); })),
              h('p', { class: `odds ${m.chance >= 0.6 ? 'is-good' : m.chance < 0.4 ? 'is-bad' : ''}`, id: 'odds' }, h('strong', null, pctText), ' de chance de conquistar')),
            h('div', { class: 'btn-row btn-row-3' },
              button('Atacar', () => cb.onAttack(ui.dice), { variant: 'danger', attrs: { id: 'btn-attack' } }),
              button('Até o fim', () => cb.onBlitz(ui.dice), { variant: 'secondary', attrs: { id: 'btn-blitz', 'aria-label': 'Atacar até conquistar ou ficar com 1 exército' } }),
              end)],
        };
      }

      case 'occupy':
        return {
          head: [h('p', { class: 'panel-title' }, `${m.to.name} é seu`),
            h('p', { class: 'hint' }, `Quantos exércitos entram, vindos de ${m.from.name}?`)],
          body: [h('div', { class: 'occupy-row' }, Array.from({ length: m.max - m.min + 1 }, (_, i) => m.min + i).map((n) => guarded(String(n), () => cb.onOccupy(n), {
            variant: n === m.max ? 'primary' : 'secondary', cls: 'btn-lg', attrs: { id: `btn-occupy-${n}`, 'aria-label': `Passar ${n}` },
          })))],
        };

      case 'move': {
        // Encerrar turno fica sempre à esquerda e Mover à direita: nenhum ocupa o lugar do outro,
        // nem o de "Encerrar" (ataques), que fica à direita no painel de ataque.
        const actions = h('div', { class: 'btn-row' },
          guarded('Encerrar turno', () => cb.onEndTurn(), { variant: m.to ? 'quiet' : 'primary', attrs: { id: 'btn-end-turn' } }),
          button('Mover', () => cb.onMove(ui.slider.value), { variant: m.to ? 'primary' : 'secondary', disabled: !m.to, attrs: { id: 'btn-move' } }));
        if (!m.from) {
          return {
            head: [h('p', { class: 'panel-title' }, 'Movimento'),
              h('p', { class: 'hint' }, m.anySource
                ? 'Leve exércitos para territórios vizinhos seus, quantas vezes quiser. Cada exército anda uma vez por turno.'
                : 'Nenhum exército pode andar agora.'),
              actions],
          };
        }
        const head = [terrLine(m.from, m.to, () => cb.onClear())];
        if (!m.to) {
          return { head: [...head, h('p', { class: 'hint' }, m.targetsCount ? `${m.max === 1 ? '1 exército pode' : `${m.max} exércitos podem`} sair daqui. Toque no vizinho de destino.` : 'Sem território seu ao lado. Escolha outro.'), actions] };
        }
        return { head: [...head, sliderBlock(1, m.max, m.max, m.max === 1 ? 'exército' : 'exércitos'), actions] };
      }
      default:
        return { head: [h('p', { class: 'hint' }, m.text || '')] };
    }
  }

  return {
    mapEl,
    board,
    // Turno novo: o painel volta a reservar só a altura que usa.
    newTurn() { panelReserve = 0; cornerTop = Infinity; requestAnimationFrame(publishInsets); },
    // Abre a mesa antes de a rolagem começar e resolve quando o mapa já se ajustou à altura do painel
    // (a seta e as tropas são desenhadas nas posições finais).
    openBoard(roll, title) {
      const sub = panelHead.querySelector('.wait-sub');
      if (sub && title) sub.textContent = title;
      if (board.el.hidden) board.ready(roll.a.length, roll.d.length);
      publishInsets();
      return Promise.resolve();
    },
    setScore(rows) {
      const key = JSON.stringify(rows);
      if (key === scoreKey) return;
      scoreKey = key;
      score.replaceChildren(...rows.map((r) => h('li', { class: `score-item${r.current ? ' is-current' : ''}${r.alive ? '' : ' is-out'}`, 'aria-label': `${r.name}: ${r.alive ? `${r.terr} territórios, ${r.armies} exércitos, ${r.cards} cartas` : 'fora do jogo'}` },
        h('span', { class: 'score-dot', style: { background: r.color, color: inkOn(r.color) }, 'aria-hidden': 'true' }, (/ (\d)$/.exec(r.name) || [0, (r.name || '?').trim().charAt(0).toUpperCase()])[1]),
        h('span', { class: 'score-n', 'aria-hidden': 'true' }, r.alive ? r.terr : 'fora'),
        r.alive ? h('span', { class: 'score-sub', 'aria-hidden': 'true' }, r.armies) : null)));
    },
    // deadline: horário local (ms) em que o turno acaba, ou null.
    setClock(deadline) {
      clearInterval(clockTimer);
      clock.hidden = !deadline;
      topbar.classList.toggle('has-clock', !!deadline);
      if (!deadline) return;
      const tick = () => {
        const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
        clockText.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
        clock.classList.toggle('is-low', left <= 10);
        if (!left) clearInterval(clockTimer);
      };
      tick();
      clockTimer = setInterval(tick, 250);
    },
    // Aviso grande e breve no meio do mapa; não recebe toque.
    showBanner(textValue, color) {
      const b = h('div', { class: 'banner-card' }, dot(color, 'dot dot-lg'), h('span', null, textValue));
      banner.replaceChildren(b);
      const a = b.animate([
        { opacity: 0, transform: 'translateY(10px) scale(0.94)' },
        { opacity: 1, transform: 'none', offset: 0.14, easing: 'linear' },
        { opacity: 1, transform: 'none', offset: 0.8 },
        { opacity: 0, transform: 'translateY(-8px)' },
      ], { duration: 1500, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)', fill: 'both' });
      a.finished.then(() => b.remove()).catch(() => {});
    },
    setTop({ name, color, meta }) {
      turnDot.style.background = color;
      turnName.textContent = name;
      metaText = meta;
      paintMeta();
      turnMeta.hidden = !!statusText.textContent;
    },
    setButtons({ cards, showCards, showMission }) {
      cardsBtn.hidden = !showCards;
      cardsBtn.querySelector('.badge').textContent = cards;
      cardsBtn.querySelector('.badge').hidden = !cards;
      cardsBtn.setAttribute('aria-label', `Cartas, ${cards}`);
      missionBtn.hidden = !showMission;
    },
    setStatus(s) {
      if (!s) { statusDot.parentElement.hidden = true; statusText.textContent = ''; turnMeta.hidden = false; return; }
      statusDot.parentElement.hidden = false;
      statusDot.className = `conn conn-${s}`;
      const label = { online: 'Conectado', conectando: 'Conectando…', reconectando: 'Reconectando…', offline: 'Sem conexão' }[s] || s;
      statusDot.setAttribute('aria-label', label);
      statusDot.title = label;
      statusText.textContent = s === 'online' ? '' : label;
      turnMeta.hidden = s !== 'online';
      paintMeta();
      offline = s === 'offline' && typeof cb.onReconnect === 'function';
      paintBars();
    },
    // name: quem é o dono que sumiu; null esconde a faixa.
    setTakeover(name) {
      takeBar.hidden = name == null;
      takeText.textContent = name == null ? '' : `${name} está sem conexão.`;
      paintBars();
      requestAnimationFrame(publishInsets);
    },
    setUnread(n) {
      const b = logBtn.querySelector('.badge');
      if (!b) return;
      b.textContent = n > 9 ? '9+' : n;
      b.hidden = !n;
      logBtn.setAttribute('aria-label', n ? `Conversa e histórico, ${n} ${n === 1 ? 'mensagem nova' : 'mensagens novas'}` : 'Conversa e histórico');
    },
    // Resumo do que mudou enquanto a pessoa esperava. Não bloqueia: some ao jogar.
    showRecap({ lines, onAll }) {
      const max = 4;
      recapEl.style.top = `${Math.round(topbar.getBoundingClientRect().bottom) + 8}px`;
      recapEl.replaceChildren(
        h('div', { class: 'recap-head' }, h('h2', { class: 'recap-title' }, 'Enquanto você esperava'),
          iconButton('close', 'Fechar resumo', () => { recapEl.hidden = true; }, { class: 'btn-icon-quiet', attrs: { id: 'recap-close' } })),
        h('ul', { class: 'recap-list' }, lines.slice(0, max).map((l) => h('li', { class: `recap-item is-${l.kind}` }, dot(l.color || '#9aa0a6', 'dot'), h('span', null, l.text)))),
        button(lines.length > max ? `Ver tudo (mais ${lines.length - max})` : 'Ver jogada por jogada', onAll, { variant: 'ghost', cls: 'btn-sm', attrs: { id: 'recap-all' } }));
      recapEl.hidden = false;
    },
    hideRecap() { recapEl.hidden = true; },
    get recapVisible() { return !recapEl.hidden; },
    setPanel,
    showHandoff({ name, color, sub, onConfirm }) {
      overlay.hidden = false;
      for (const el of overlay.parentElement.children) el.inert = el !== overlay;
      const btn = guarded(`Sou ${name}, mostrar`, () => onConfirm(), { variant: 'primary', cls: 'btn-lg btn-block', attrs: { id: 'btn-handoff' } });
      overlay.replaceChildren(h('div', { class: 'handoff-card', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'handoff-title' },
        h('span', { class: 'handoff-avatar', style: { background: color }, 'aria-hidden': 'true' }, (name || '?').trim().charAt(0).toUpperCase()),
        h('p', { class: 'handoff-kicker' }, 'Passe o aparelho para'),
        h('h1', { class: 'handoff-name', id: 'handoff-title' }, name),
        h('p', { class: 'muted' }, sub),
        btn));
      lock();
      setTimeout(() => btn.focus({ preventScroll: true }), 30);
    },
    hideHandoff() {
      const focused = overlay.contains(document.activeElement);
      overlay.hidden = true;
      overlay.replaceChildren();
      for (const el of overlay.parentElement.children) el.inert = false;
      if (focused) panel.focus({ preventScroll: true });
    },
    get handoffVisible() { return !overlay.hidden; },
    // Desliga observadores e ouvintes da janela (chamar ao sair ou recriar a tela).
    destroy() {
      if (destroyed) return;
      destroyed = true;
      clearInterval(clockTimer);
      clearTimeout(lockTimer);
      if (ro) ro.disconnect();
      ro = null;
      window.removeEventListener('resize', publishInsets);
    },
  };
}

/* ------------------------------------------------------------------ */
/* Conteúdo das folhas do jogo                                          */
/* ------------------------------------------------------------------ */

// cards: [{ name, sym, mine }]; isValid(indices) e suggestion vêm das regras (engine).
export function cardsSheet({ cards, value, canTrade, mustTrade, reason, suggestion, isValid, onTrade }) {
  const selected = new Set(canTrade && suggestion ? suggestion : []);
  const grid = h('div', { class: 'card-grid', role: 'group', 'aria-label': 'Suas cartas' });
  const status = h('p', { class: 'muted small', 'aria-live': 'polite', id: 'trade-status' });
  const tradeBtn = button(`Trocar por ${value} exércitos`, () => onTrade([...selected].sort((a, b) => a - b)), { variant: 'primary', cls: 'btn-lg btn-block', disabled: true, attrs: { id: 'btn-trade' } });

  function refresh() {
    grid.querySelectorAll('.game-card').forEach((el, i) => el.setAttribute('aria-pressed', String(selected.has(i))));
    const ok = selected.size === 3 && isValid([...selected]);
    tradeBtn.disabled = !ok || !canTrade;
    const own = [...selected].filter((i) => cards[i].mine).map((i) => cards[i].name);
    if (!canTrade) status.textContent = reason;
    else if (selected.size < 3) status.textContent = `Escolha 3 iguais ou 3 diferentes (${selected.size} de 3). O coringa completa qualquer trio.`;
    else if (!ok) status.textContent = 'Esse trio não vale: precisam ser 3 iguais ou 3 diferentes.';
    else status.textContent = own.length ? `Trio válido. Mais 2 exércitos em ${own.join(', ')}.` : 'Trio válido.';
  }
  cards.forEach((c, i) => {
    const symName = SYMBOL_NAMES[c.sym] || 'oculta';
    grid.append(h('button', { type: 'button', class: `game-card card-${c.sym || 'oculta'}`, 'aria-pressed': 'false', 'aria-label': `${symName}${c.name ? `, ${c.name}` : ''}${c.mine ? ', território seu' : ''}`, onClick: () => {
      if (selected.has(i)) selected.delete(i);
      else if (selected.size < 3) selected.add(i);
      refresh();
    } },
    cardSymbol(c.sym, 40),
    h('span', { class: 'card-name' }, c.name || symName),
    c.mine ? h('span', { class: 'card-own' }, 'seu, +2') : null,
    h('span', { class: 'card-check' }, icon('check'))));
  });
  refresh();
  const content = cards.length
    ? h('div', { class: 'stack' },
      mustTrade ? h('div', { class: 'notice notice-warn' }, h('p', null, 'Com 5 ou mais cartas a troca é obrigatória antes de colocar exércitos.')) : null,
      grid, status)
    : h('div', { class: 'empty' }, cardSymbol(null, 48), h('p', null, 'Você ainda não tem cartas.'), h('p', { class: 'muted small' }, 'Conquiste pelo menos um território no turno para ganhar uma ao encerrar.'));
  return {
    title: 'Cartas',
    subtitle: `Próxima troca vale ${value} exércitos`,
    content,
    footer: cards.length ? tradeBtn : null,
    cls: 'sheet-cards',
  };
}

// Regras em palavras nossas (docs/SPEC-V2.md, R1 a R15).
// Conta dos exércitos do turno: metade dos territórios, mais regiões completas, mais cartas.
function calcText(c) {
  const half = Math.floor(c.count / 2);
  const main = `${c.count} ${c.count === 1 ? 'território' : 'territórios'} ÷ 2 = ${half}`;
  return [half < c.base ? `${main}, vale o mínimo de ${c.base}` : c.count % 2 ? `${main} (arredondado)` : main,
    ...c.regions.map((r) => `${r.name} +${r.bonus}`),
    ...(c.trade ? [`cartas +${c.trade}`] : []),
    ...(c.trick ? [c.trick > 0 ? `sorte +${c.trick}` : `azar −${-c.trick}`] : [])].join(' · ');
}
const calcLine = (c) => h('p', { class: 'calc', id: 'reinf-calc' }, `Neste turno: ${calcText(c)}`);

// Regiões do mapa: bônus, territórios que compõem cada uma e quanto a pessoa já tem.
export function regionsSheet({ regions, calc, onShow }) {
  return {
    title: 'Regiões e bônus',
    subtitle: 'Quem começa a vez com a região inteira recebe o bônus',
    content: h('div', { class: 'stack' },
      calc ? h('p', { class: 'calc calc-box', id: 'regions-calc' }, h('strong', null, `Com o que você tem agora: ${calc.total} por turno`), h('br'), calcText(calc)) : null,
      h('div', { class: 'regions' }, regions.map((r) => h('button', { type: 'button', class: 'region-row', 'data-region-row': r.id, 'aria-label': `Ver ${r.name} no mapa`, onClick: () => onShow(r.id) },
        h('span', { class: 'region-head' },
          h('span', { class: 'region-swatch', style: `background:${r.ink}`, 'aria-hidden': 'true' }),
          h('span', { class: 'region-name' }, r.name),
          r.mine == null ? null : h('span', { class: `region-count${r.mine === r.terrs.length ? ' is-full' : ''}` }, `${r.mine} de ${r.terrs.length}`),
          h('strong', { class: 'region-bonus' }, `+${r.bonus}`)),
        h('span', { class: 'region-terrs' }, r.terrs.map((t) => h('span', { class: 'region-terr' }, dot(t.color, 'dot'), t.name))))))),
    cls: 'sheet-regions',
  };
}

export function rulesSheet() {
  const part = (title, ...items) => h('section', { class: 'rule' }, h('h3', { class: 'rule-title' }, title), h('ul', { class: 'rule-list' }, items.map((t) => h('li', null, t))));
  const sym = (s) => h('span', { class: `rule-sym card-${s}` }, cardSymbol(s, 30), h('span', null, SYMBOL_NAMES[s]));
  return {
    title: 'Como jogar',
    subtitle: 'De 2 a 6 pessoas; melhor com 3 ou mais',
    content: h('div', { class: 'rules' },
      part('Para vencer',
        'Cumpra o seu objetivo secreto antes dos outros. No modo Dominação, tome o mapa inteiro.',
        'O objetivo só vale da segunda rodada em diante e a vitória é conferida na sua vez.',
        'Também vence quem ficar sozinho no mapa.',
        'Se o seu alvo for eliminado por outro jogador, o seu objetivo vira ter um certo número de territórios. Só você recebe o aviso.'),
      part('Começo',
        'A ordem e os territórios são sorteados, com 1 exército em cada.',
        'Na primeira rodada todo mundo só coloca exércitos.'),
      part('Reforço',
        'Você recebe metade do número de territórios que tem, com mínimo de 3, e coloca onde quiser: toque no território, escolha quantos e confirme em Colocar.',
        'Região completa rende exércitos extras, que só podem ficar nela. No mapa, a linha escura separa as regiões e a plaquinha traz o nome e o bônus; toque nela para ver até onde a região vai.',
        'Com tempo por turno: se ele acabar, o jogo coloca os exércitos que faltam e passa a vez.'),
      part('Ataque',
        'Saia de um território com 2 ou mais exércitos contra um vizinho inimigo. Pode atacar quantas vezes quiser.',
        'Cada lado rola até 3 dados. O ataque sempre deixa 1 exército em casa, que não rola.',
        'O maior dado enfrenta o maior, o segundo enfrenta o segundo, e assim por diante. Empate é da defesa. Cada par perdido custa 1 exército.',
        'Ao conquistar, entram de 1 a 3 exércitos, no máximo o número de dados que você rolou.'),
      part('Movimento',
        'Depois dos ataques, passe exércitos entre territórios vizinhos seus.',
        'Faça quantos movimentos quiser, mas cada exército anda uma vez por turno e sempre fica 1 na origem.',
        'O jogo sempre pede confirmação antes de você passar a vez.'),
      h('section', { class: 'rule' },
        h('h3', { class: 'rule-title' }, 'Cartas'),
        h('div', { class: 'rule-syms' }, ['sol', 'montanha', 'onda', 'coringa'].map(sym)),
        h('ul', { class: 'rule-list' },
          h('li', null, 'Conquistou algo no turno? Ganha 1 carta ao encerrar.'),
          h('li', null, 'Troque 3 iguais ou 3 diferentes no começo do seu turno, antes de colocar o último exército. O coringa vale por qualquer símbolo.'),
          h('li', null, 'As trocas rendem 4, 6, 8, 10, 12, 15, 20 e daí de 5 em 5. A conta é da mesa toda.'),
          h('li', null, 'Carta de um território seu soma 2 exércitos direto nele.'),
          h('li', null, 'Com 5 cartas a troca é obrigatória. Quem elimina um jogador fica com as cartas dele.')))),
    cls: 'sheet-rules',
  };
}

export function missionSheet({ text, mode, lostTarget }) {
  return {
    title: 'Meu objetivo',
    subtitle: mode === 'dominacao' ? 'Modo Dominação' : 'Secreto: não mostre aos outros',
    content: h('div', { class: 'mission' }, h('span', { class: 'mission-icon' }, icon('flag')), h('div', { class: 'stack' }, h('p', { class: 'mission-text', id: 'mission-text' }, text),
      lostTarget ? h('p', { class: 'muted small', id: 'mission-changed' }, `Seu alvo era ${lostTarget}, que foi eliminado por outro jogador. Só você sabe disso.`) : null)),
    cls: 'sheet-mission',
  };
}

// blocks: um por vez de jogar, do mais recente ao mais antigo: { name, color, round, lines }.
function logList(blocks) {
  const full = blocks.filter((b) => b.lines.length);
  if (!full.length) return h('p', { class: 'muted' }, 'Nada aconteceu ainda.');
  return h('div', { class: 'log' }, full.map((b) => h('section', { class: 'log-turn' },
    h('h3', { class: 'log-who' }, b.color ? dot(b.color, 'dot') : null, h('span', null, b.name || 'Começo'),
      b.round ? h('span', { class: 'log-round' }, `rodada ${b.round}`) : null),
    h('ol', { class: 'log-lines' }, b.lines.map((l) => h('li', { class: 'log-item' }, l))))));
}

export function logSheet({ blocks }) {
  return { title: 'Histórico', subtitle: 'Mais recentes primeiro', content: logList(blocks), cls: 'sheet-log' };
}

// Conversa da sala e histórico, em abas. messages: { name, color, mine, text | react }.
export function talkSheet({ tab = 'chat', messages, blocks, reactions, maxLength, onSend, onReact, onTab }) {
  const bubble = (m) => h('li', { class: `msg${m.mine ? ' is-mine' : ''}${m.react ? ' is-react' : ''}` },
    m.mine ? null : h('span', { class: 'msg-who' }, dot(m.color, 'dot'), h('span', null, m.name)),
    h('span', { class: 'msg-text' }, m.react || m.text));
  const empty = h('p', { class: 'muted talk-empty' }, 'Ninguém escreveu ainda. Mande uma reação ou uma mensagem.');
  const list = h('ol', { class: 'talk-list', 'aria-live': 'polite' }, messages.map(bubble));
  empty.hidden = messages.length > 0;
  const scroller = h('div', { class: 'talk-scroll' }, empty, list);
  const toEnd = () => { scroller.scrollTop = scroller.scrollHeight; };
  const input = h('input', { class: 'input talk-input', id: 'talk-input', type: 'text', maxlength: String(maxLength), placeholder: 'Mensagem', 'aria-label': 'Mensagem', autocomplete: 'off', enterkeyhint: 'send' });
  const form = h('form', { class: 'talk-form', onSubmit: (e) => {
    e.preventDefault();
    if (!input.value.trim()) return;
    if (onSend(input.value)) input.value = '';
    input.focus();
  } }, input, h('button', { type: 'submit', class: 'btn btn-primary', id: 'talk-send' }, h('span', null, 'Enviar')));
  const chat = h('div', { class: 'talk-chat' }, scroller,
    h('div', { class: 'talk-reacts', role: 'group', 'aria-label': 'Reações' }, reactions.map((r) => h('button', { type: 'button', class: 'react', 'aria-label': `Reagir com ${r}`, onClick: () => onReact(r) }, r))),
    form);
  const log = h('div', { class: 'talk-log' }, logList(blocks));
  const show = (t) => { chat.hidden = t !== 'chat'; log.hidden = t !== 'log'; if (t === 'chat') requestAnimationFrame(toEnd); };
  show(tab);
  return {
    title: 'Sala',
    content: h('div', { class: 'talk' },
      segmented('Conversa ou histórico', [{ value: 'chat', label: 'Conversa' }, { value: 'log', label: 'Histórico' }], tab, (t) => { show(t); onTab(t); }),
      chat, log),
    cls: 'sheet-talk',
    add(m) {
      empty.hidden = true;
      list.append(bubble(m));
      while (list.children.length > 60) list.firstChild.remove();
      toEnd();
    },
  };
}

// Mensagem que chega com a conversa fechada: balão curto com o nome de quem mandou.
export function chatToast({ name, color, text, react }) {
  toast('', 'chat', react ? 2200 : 4200);
  const t = toastHost.lastChild;
  t.classList.toggle('is-react', !!react);
  t.replaceChildren(dot(color, 'dot'), h('span', { class: 'chat-toast-text' }, h('strong', null, name), ' ', h('span', { class: react ? 'chat-toast-react' : '' }, react || text)));
}

// Aparência: automática (segue o aparelho), clara ou escura.
function themeSetting(theme, onTheme) {
  return h('div', { class: 'setting', id: 'set-theme' }, h('span', { class: 'list-icon' }, icon('moon')), h('span', { class: 'list-title' }, 'Tema'),
    segmented('Tema', [{ value: 'auto', label: 'Auto' }, { value: 'light', label: 'Claro' }, { value: 'dark', label: 'Escuro' }], theme, onTheme));
}

function switchButton(label, on, onChange, id) {
  const b = h('button', { type: 'button', role: 'switch', class: 'switch', id, 'aria-checked': String(!!on), 'aria-label': label, onClick: () => {
    const v = b.getAttribute('aria-checked') !== 'true';
    if (onChange(v) !== false) b.setAttribute('aria-checked', String(v));
  } }, h('i'));
  return b;
}

// Código que libera os truques neste aparelho. onTry devolve uma promessa com true ou false.
export function codeSheet({ open, onTry, onLock }) {
  if (open) {
    return {
      title: 'Truques liberados',
      content: h('p', { class: 'muted' }, 'Quando você for o dono da sala, eles aparecem no menu da partida (os três pontinhos).'),
      footer: button('Esconder os truques deste aparelho', onLock, { variant: 'secondary', cls: 'btn-lg btn-block', attrs: { id: 'btn-lock' } }),
      cls: 'sheet-code',
    };
  }
  const hint = h('p', { class: 'field-hint', id: 'secret-hint', 'aria-live': 'polite' });
  const input = h('input', { id: 'secret-code', class: 'input', type: 'text', maxlength: '40', autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', 'aria-label': 'Código', 'aria-describedby': 'secret-hint' });
  const go = button('Abrir', null, { variant: 'primary', cls: 'btn-lg btn-block', attrs: { id: 'btn-secret', type: 'submit' } });
  return {
    title: 'Código',
    content: h('form', { class: 'stack', onSubmit: async (e) => {
      e.preventDefault();
      if (go.disabled || !input.value.trim()) return;
      go.disabled = true;
      hint.textContent = '';
      const ok = await onTry(input.value);
      go.disabled = false;
      if (!ok) { hint.textContent = 'Código errado.'; hint.classList.add('is-error'); input.select(); }
    } }, input, hint, go),
    cls: 'sheet-code',
  };
}

// Truques do dono da sala. read() devolve a situação atual; onTrick(cmd) aplica e devolve false se não deu.
export function tricksSheet({ read, onTrick, gift }) {
  let picked = null;
  let drawn = '';
  const box = h('div', { class: 'stack' });
  const line = (title, desc, control) => h('div', { class: 'setting' },
    h('span', { class: 'list-text' }, h('span', { class: 'list-title' }, title), desc ? h('span', { class: 'list-desc' }, desc) : null), control);
  const run = (cmd) => {
    const ok = onTrick(cmd) !== false;
    if (ok) draw();
    return ok;
  };
  const once = (label, cmd, id, disabled) => button(label, () => run(cmd), { variant: 'secondary', cls: 'btn-sm', attrs: { id, disabled } });
  function draw() {
    const t = read();
    if (!t) { closeSheet(); return; }
    drawn = JSON.stringify(t);
    const focus = box.contains(document.activeElement) ? document.activeElement.id : null;
    // quem estava escolhido saiu da partida: ninguém fica escolhido, para o próximo toque não pegar outro
    if (picked === null && t.others.length) picked = t.others[0].id;
    const p = t.others.find((x) => x.id === picked);
    box.replaceChildren(
      h('h3', { class: 'section-title' }, 'Para você'),
      h('div', { class: 'list' },
        line(`Mais ${gift} exércitos`, t.gift ? `Guardados para a sua próxima vez: ${t.gift}` : 'Entram no seu reforço', once('Pegar', { kind: 'gift' }, 'trick-gift')),
        line('Ganhar um coringa', 'Vai para as suas cartas', once('Pegar', { kind: 'joker' }, 'trick-joker')),
        line('Dados com sorte', 'Cada rolagem sua fica com a melhor de duas', switchButton('Dados com sorte', t.luck, (on) => run({ kind: 'luck', on }), 'trick-luck'))),
      h('h3', { class: 'section-title' }, 'Nos outros'),
      h('div', { class: 'trick-who', role: 'radiogroup', 'aria-label': 'Jogador' }, t.others.map((x) => h('button', {
        type: 'button', role: 'radio', class: 'trick-player', id: `trick-to-${x.id}`, 'aria-checked': String(x.id === picked), onClick: () => { picked = x.id; draw(); },
      }, dot(x.color, 'dot'), h('span', null, x.name)))),
      p ? h('div', { class: 'list' },
        line('Dados com azar', 'Cada rolagem fica com a pior de duas', switchButton('Dados com azar', p.bad, (on) => run({ kind: 'bad', target: p.id, on }), 'trick-bad')),
        line('Metade do reforço', 'Só na próxima vez', switchButton('Metade do reforço', p.half, (on) => run({ kind: 'half', target: p.id, on }), 'trick-half')),
        line('Perder uma carta', p.cards ? `Tem ${p.cards} ${p.cards === 1 ? 'carta' : 'cartas'}` : 'Ainda não tem cartas', once('Tirar', { kind: 'card', target: p.id }, 'trick-card', !p.cards))) : null,
      h('p', { class: 'muted small' }, 'Ninguém recebe aviso, mas dá para notar: exércitos e número de cartas aparecem para todos, e o reforço cortado sai na conta da pessoa como “azar”. Sorte e azar valem até o fim da partida.'));
    if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
  }
  draw();
  // Só redesenha se algo mudou: refazer um botão sob o dedo faz o toque se perder.
  const sync = () => { if (JSON.stringify(read()) !== drawn) draw(); };
  return { title: 'Truques', content: box, cls: 'sheet-tricks', sync };
}

export function menuSheet({ items, sound, fast, onSound, onFast, theme, onTheme }) {
  const toggle = h('button', { type: 'button', role: 'switch', class: 'switch', id: 'menu-sound', 'aria-checked': String(sound), 'aria-label': 'Som', onClick: () => {
    const v = toggle.getAttribute('aria-checked') !== 'true';
    toggle.setAttribute('aria-checked', String(v));
    onSound(v);
  } }, h('i'));
  return {
    title: 'Partida',
    content: h('div', { class: 'stack' }, h('div', { class: 'list' },
      h('div', { class: 'setting' }, h('span', { class: 'list-icon' }, icon('sound')), h('span', { class: 'list-title' }, 'Som'), toggle),
      h('div', { class: 'setting' }, h('span', { class: 'list-icon' }, icon('bolt')), h('span', { class: 'list-title' }, 'Velocidade'),
        segmented('Velocidade', [{ value: 'normal', label: 'Normal' }, { value: 'fast', label: 'Rápida' }], fast ? 'fast' : 'normal', (v) => onFast(v === 'fast'))),
      onTheme ? themeSetting(theme, onTheme) : null),
    h('div', { class: 'list' }, items.map((it) => h('button', { type: 'button', class: `list-row${it.danger ? ' is-danger' : ''}`, onClick: it.onClick, id: it.id },
      h('span', { class: 'list-icon' }, icon(it.icon)),
      h('span', { class: 'list-text' }, h('span', { class: 'list-title' }, it.label), it.desc ? h('span', { class: 'list-desc' }, it.desc) : null))))),
    cls: 'sheet-menu',
  };
}

// guard: ignora o toque que chega junto com a abertura (toque duplo no botão que abriu a folha).
export function confirmSheet({ title, text, confirm, onConfirm, danger, cancel = 'Cancelar', guard = 0, cls = '' }) {
  const openedAt = performance.now();
  return {
    title,
    content: h('p', { class: 'muted' }, text),
    footer: h('div', { class: 'btn-row' },
      button(cancel, () => closeSheet(), { variant: 'secondary', cls: 'btn-lg', attrs: { id: 'btn-cancel' } }),
      button(confirm, () => { if (performance.now() - openedAt >= guard) onConfirm(); }, { variant: danger ? 'danger' : 'primary', cls: 'btn-lg', attrs: { id: 'btn-confirm' } })),
    cls: `sheet-confirm ${cls}`,
  };
}

/* ------------------------------------------------------------------ */
/* Tela: Fim de jogo                                                   */
/* ------------------------------------------------------------------ */

export function renderOver(root, { winner, isMe, missionText, mode, round, standings, total, onAgain, againLabel, next, onHome }) {
  // Próxima partida na mesma sala: o anfitrião escolhe; os convidados só veem.
  const nextText = h('span', { class: 'next-text', id: 'next-match', 'aria-live': 'polite' });
  const controls = next && next.canChange ? matchControls(next) : null;
  const nextBox = !next ? null : controls
    ? h('details', { class: 'next-match' },
      h('summary', { id: 'next-summary' }, h('span', { class: 'next-title' }, 'Próxima partida'), nextText, h('span', { class: 'next-change' }, 'Trocar mapa, tempo ou modo')),
      h('div', { class: 'stack-lg next-options' }, controls.nodes))
    : h('div', { class: 'next-match' }, h('span', { class: 'next-title' }, 'Próxima partida'), nextText);
  root.replaceChildren(screen('screen-over',
    h('div', { class: 'over-wrap' },
      h('div', { class: 'over-hero' },
        h('span', { class: 'over-avatar', style: { background: winner.color }, 'aria-hidden': 'true' }, (winner.name || '?').charAt(0).toUpperCase()),
        h('p', { class: 'over-kicker' }, round ? `Fim de jogo · rodada ${round}` : 'Fim de jogo'),
        h('h1', { class: 'over-title', id: 'over-title' }, isMe ? 'Você venceu' : `${winner.name} venceu`)),
      h('section', { class: 'over-mission' },
        h('h2', { class: 'section-title' }, mode === 'dominacao' ? 'Como venceu' : 'Objetivo cumprido'),
        h('p', { class: 'over-mission-text', id: 'over-mission' }, missionText)),
      h('section', { class: 'stack' },
        h('h2', { class: 'section-title' }, 'Territórios no final'),
        h('ul', { class: 'standings' }, standings.map((s) => h('li', { class: `standing${s.alive ? '' : ' is-out'}` },
          dot(s.color, 'dot'),
          h('span', { class: 'standing-name' }, s.name),
          h('span', { class: 'standing-bar', 'aria-hidden': 'true' }, h('i', { style: { width: `${Math.round((s.count / total) * 100)}%`, background: s.color } })),
          h('span', { class: 'standing-n' }, s.alive ? s.count : 'fora'))))),
      nextBox,
      h('div', { class: 'over-actions' },
        onAgain ? button(againLabel || 'Jogar de novo', onAgain, { variant: 'primary', cls: 'btn-lg btn-block', iconName: 'restart', attrs: { id: 'btn-again' } }) : null,
        next && !next.canChange ? h('p', { class: 'muted small center' }, 'O anfitrião pode começar outra partida nesta sala. Fique nesta tela para entrar nela.') : null,
        button('Voltar ao início', onHome, { variant: 'secondary', cls: 'btn-lg btn-block', attrs: { id: 'btn-home' } })))));
  return {
    updateNext(lobby) {
      if (!next) return;
      const m = matchOf(lobby, next.maps);
      nextText.textContent = matchText(m);
      if (controls) controls.set(m);
    },
  };
}
