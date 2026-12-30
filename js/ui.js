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
  more: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>`,
  users: `<svg ${S} viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.2"/><path d="M3 19c.6-3.2 3-5 6-5s5.4 1.8 6 5"/><path d="M16 5.2a3 3 0 0 1 0 5.6M18 14.3c1.6.7 2.6 2.2 3 4.7"/></svg>`,
  link: `<svg ${S} viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>`,
  device: `<svg ${S} viewBox="0 0 24 24"><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M10.5 18.5h3"/></svg>`,
  chip: `<svg ${S} viewBox="0 0 24 24"><rect x="5" y="7" width="14" height="11" rx="3"/><path d="M12 7V4M9 12h.01M15 12h.01M9.5 15h5"/></svg>`,
  swap: `<svg ${S} viewBox="0 0 24 24"><path d="M4 8h13l-3-3M20 16H7l3 3"/></svg>`,
  check: `<svg ${S} viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`,
  signal: `<svg ${S} viewBox="0 0 24 24"><path d="M5 18h.01M9 18v-4M13 18v-8M17 18V6"/></svg>`,
  exit: `<svg ${S} viewBox="0 0 24 24"><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M10 8l-4 4 4 4M6 12h10"/></svg>`,
  skip: `<svg ${S} viewBox="0 0 24 24"><path d="M6 6l8 6-8 6V6zM18 6v12"/></svg>`,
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
  return svg(`<svg ${k} class="sym sym-oculta"><rect x="9" y="6" width="22" height="28" rx="4" fill="none" stroke="currentColor" stroke-width="2"/></svg>`);
}

export const SYMBOL_NAMES = { sol: 'Sol', montanha: 'Montanha', onda: 'Onda' };

/* Dado desenhado em CSS: grade 3x3 de pontos. */
const PIPS = { 1: [5], 2: [3, 7], 3: [3, 5, 7], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
export function die(value, kind, lost = false) {
  const d = h('span', { class: `die die-${kind}${lost ? ' is-lost' : ''}`, role: 'img', 'aria-label': `${kind === 'attack' ? 'Ataque' : 'Defesa'} ${value}` });
  for (let i = 1; i <= 9; i++) d.append(h('i', { class: PIPS[value]?.includes(i) ? 'pip' : 'pip off' }));
  return d;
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
    wrap.append(b);
  }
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
  dominacao: 'Vence quem conquistar todos os 29 territórios.',
};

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
  document.body.append(backdrop);
  requestAnimationFrame(() => { backdrop.classList.add('is-open'); panel.focus({ preventScroll: true }); });
  openSheetRef = { backdrop, onKey, onClose, prevFocus, panel };
  return openSheetRef;
}
export function closeSheet() {
  if (!openSheetRef) return;
  const { backdrop, onKey, onClose, prevFocus } = openSheetRef;
  openSheetRef = null;
  document.removeEventListener('keydown', onKey);
  backdrop.remove();
  if (prevFocus && prevFocus.focus) prevFocus.focus({ preventScroll: true });
  if (onClose) onClose();
}
export function sheetIsOpen(cls) {
  return !!openSheetRef && (!cls || openSheetRef.panel.classList.contains(cls));
}

/* ------------------------------------------------------------------ */
/* Tela: Início                                                        */
/* ------------------------------------------------------------------ */

export function renderHome(root, { name, resume, onName, onCreate, onJoin, onLocal, onBots, onResume }) {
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
        brandMark(),
        h('h1', { class: 'home-title' }, 'Conquista das Américas'),
        h('p', { class: 'home-lede' }, 'Estratégia por turnos do Alasca à Patagônia. Jogue com amigos pelo celular ou PC, cada um no seu aparelho.')),
      resume ? h('button', { type: 'button', class: 'resume', id: 'btn-resume', onClick: () => onResume(resume) },
        h('span', { class: 'resume-text' },
          h('span', { class: 'resume-title' }, 'Voltar para a sala ', h('strong', null, resume.code)),
          h('span', { class: 'resume-desc' }, resume.isHost ? 'Você é o anfitrião desta sala' : 'Reconectar como o mesmo jogador')),
        icon('arrow')) : null,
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
          row('chip', 'Contra o computador', 'Você contra 1 a 5 adversários automáticos', () => onBots(getName()), 'btn-bots'))),
      h('p', { class: 'home-foot' }, 'Jogo original. Mapa com 29 territórios em 5 regiões.'))));
}

/* ------------------------------------------------------------------ */
/* Tela: Entrar com código                                             */
/* ------------------------------------------------------------------ */

export function renderJoin(root, { code = '', name = '', onBack, onSubmit, onName }) {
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
      fail,
    });
  });
  root.replaceChildren(screen('screen-form', topNav('Entrar com código', onBack), h('div', { class: 'form-wrap' }, form)));
  setTimeout(() => (codeInput.value.length === 5 ? nameInput : codeInput).focus({ preventScroll: true }), 50);
}

/* ------------------------------------------------------------------ */
/* Tela: configuração do modo local (mesmo aparelho / contra bots)     */
/* ------------------------------------------------------------------ */

export function renderLocalSetup(root, { vsBots, name = '', colors, onBack, onStart }) {
  let mode = 'objetivos';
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
    countNote.textContent = `${total()} de 6 jogadores no total.`;
  }
  botStepper = stepper('computadores', bots, vsBots ? 1 : 0, 6 - names.length, (v) => { bots = v; draw(); });
  draw();

  const modeHelp = h('p', { class: 'muted small' }, MODE_HELP[mode]);
  const go = button(vsBots ? 'Começar partida' : 'Começar', (e) => {
    const finalNames = names.map((n, i) => n.trim() || `Jogador ${i + 1}`);
    if (finalNames.length + bots < 2) { toast('São precisos pelo menos 2 jogadores.', 'error'); return; }
    onStart({ names: finalNames, bots, mode }, e.currentTarget);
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
        h('h2', { class: 'section-title' }, 'Modo de vitória'),
        segmented('Modo de vitória', MODE_OPTIONS, mode, (v) => { mode = v; modeHelp.textContent = MODE_HELP[v]; }),
        modeHelp),
      go)));
  if (!vsBots) setTimeout(() => list.querySelector('input')?.focus({ preventScroll: true }), 50);
}

/* ------------------------------------------------------------------ */
/* Tela: Sala de espera                                                */
/* ------------------------------------------------------------------ */

export function renderLobby(root, h0) {
  const { code, link, canShare, onBack, onCopy, onShare, onAddBot, onRemove, onMode, onStart, onReconnect } = h0;
  const players = h('ul', { class: 'list lobby-players', id: 'lobby-players' });
  const count = h('span', { class: 'muted' });
  const modeSlot = h('div', { class: 'stack' });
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
        h('div', { class: 'invite-actions' },
          button('Copiar link', onCopy, { variant: 'secondary', iconName: 'copy', attrs: { id: 'btn-copy' } }),
          canShare ? button('Compartilhar', onShare, { variant: 'secondary', iconName: 'share', attrs: { id: 'btn-share' } }) : null),
        h('p', { class: 'invite-link' }, link)),
      h('section', { class: 'stack' },
        h('div', { class: 'row-between' }, h('h2', { class: 'section-title' }, 'Jogadores'), count),
        players,
        botBtn),
      modeSlot,
      statusBox),
    footer));

  return {
    update({ lobby, me, isHost, statusText, canReconnect = false }) {
      const ps = lobby?.players || [];
      count.textContent = `${ps.length} de 6`;
      players.replaceChildren(...ps.map((p, i) => {
        const tags = [];
        if (p.id === me) tags.push('Você');
        if (i === 0) tags.push('Anfitrião');
        if (p.isBot) tags.push('Computador');
        const offline = !p.isBot && p.online === false;
        return h('li', { class: 'player-row' },
          dot(p.color, 'dot dot-lg'),
          h('span', { class: 'player-name' }, h('span', { class: 'player-name-text' }, p.name), h('span', { class: 'player-tags' }, tags.join(' · '))),
          offline ? h('span', { class: 'pill pill-warn' }, 'Desconectado') : null,
          isHost && p.id !== me ? iconButton('close', `Remover ${p.name}`, () => onRemove(p.id), { class: 'btn-icon-quiet' }) : null);
      }));
      botBtn.hidden = !isHost || ps.length >= 6;
      const mode = lobby?.mode || 'objetivos';
      if (isHost) {
        if (!modeSlot.dataset.host || modeSlot.dataset.mode !== mode) {
          modeSlot.dataset.host = '1';
          modeSlot.dataset.mode = mode;
          const help = h('p', { class: 'muted small' }, MODE_HELP[mode]);
          modeSlot.replaceChildren(h('h2', { class: 'section-title' }, 'Modo de vitória'),
            segmented('Modo de vitória', MODE_OPTIONS, mode, (v) => { help.textContent = MODE_HELP[v]; modeSlot.dataset.mode = v; onMode(v); }),
            help);
        }
      } else {
        modeSlot.dataset.host = '';
        modeSlot.replaceChildren(h('h2', { class: 'section-title' }, 'Modo de vitória'),
          h('p', { class: 'mode-readonly' }, h('strong', null, mode === 'dominacao' ? 'Dominação' : 'Objetivos'), ' · ', MODE_HELP[mode]));
      }
      status.textContent = statusText || '';
      status.hidden = !statusText;
      reconnectBtn.hidden = !(canReconnect && onReconnect);
      statusBox.hidden = status.hidden && reconnectBtn.hidden;
      if (isHost) {
        const ok = ps.length >= 2;
        footer.replaceChildren(...[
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

export function createGameScreen(root, cb) {
  const mapEl = h('div', { id: 'map', class: 'map', 'aria-label': 'Mapa das Américas' });
  const turnDot = dot('#999', 'dot');
  const turnName = h('span', { class: 'turn-name' });
  const turnMeta = h('span', { class: 'turn-meta' });
  const statusDot = h('span', { class: 'conn', role: 'img' });
  const statusText = h('span', { class: 'conn-text' });
  let metaText = '';
  const cardsBtn = iconButton('cards', 'Cartas', () => cb.onCards(), { class: 'hud-btn', badge: '0', attrs: { id: 'btn-cards' } });
  const missionBtn = iconButton('flag', 'Meu objetivo', () => cb.onMission(), { class: 'hud-btn', attrs: { id: 'btn-mission' } });
  const logBtn = iconButton('history', 'Histórico', () => cb.onLog(), { class: 'hud-btn', attrs: { id: 'btn-log' } });
  const menuBtn = iconButton('more', 'Mais opções', () => cb.onMenu(), { class: 'hud-btn', attrs: { id: 'btn-menu' } });
  // Faixa de "sem conexão" com o botão Reconectar (só aparece com status 'offline').
  const reconnectBtn = button('Reconectar', () => cb.onReconnect && cb.onReconnect(), { variant: 'primary', cls: 'btn-sm', iconName: 'restart', attrs: { id: 'btn-reconnect' } });
  const offlineBar = h('div', { class: 'hud-offline', hidden: true, role: 'status' },
    h('span', { class: 'hud-offline-text' }, 'Sem conexão com a sala.'), reconnectBtn);

  const topbar = h('header', { class: 'hud-top' },
    h('div', { class: 'hud-turn', 'aria-live': 'polite' },
      turnDot,
      h('span', { class: 'hud-turn-text' }, turnName, h('span', { class: 'turn-meta-line' }, turnMeta, statusText))),
    h('div', { class: 'hud-actions' }, h('span', { class: 'conn-wrap' }, statusDot), missionBtn, cardsBtn, logBtn, menuBtn),
    offlineBar);

  const panel = h('section', { class: 'hud-panel', id: 'panel', 'aria-live': 'polite' });
  const overlay = h('div', { class: 'handoff', hidden: true });

  root.replaceChildren(h('main', { class: 'screen screen-game' }, mapEl, topbar, panel, overlay));

  // Publica no contêiner do mapa quanto da tela o HUD cobre (para o map.js enquadrar o mapa):
  // --hud-top / --hud-bottom em px e o atributo data-hud-insets="top,right,bottom,left".
  const publishInsets = () => {
    const vw = window.innerWidth;
    const top = Math.round(topbar.getBoundingClientRect().bottom);
    const pr = panel.getBoundingClientRect();
    const vh = window.innerHeight;
    // painel largo ou tela em retrato: o painel tira espaço de baixo; em paisagem com cartão flutuante, da esquerda
    const fromBottom = pr.width > vw * 0.7 || vh >= vw;
    const bottom = fromBottom ? Math.max(0, Math.round(vh - pr.top)) : 0;
    const left = fromBottom ? 0 : Math.round(pr.right);
    // tela larga (PC): sobra espaço dos dois lados, então o mapa fica no centro
    const right = left && vw - 2 * left >= vh * 0.6 ? left : 0;
    mapEl.style.setProperty('--hud-top', `${top}px`);
    mapEl.style.setProperty('--hud-bottom', `${bottom}px`);
    mapEl.style.setProperty('--hud-left', `${left}px`);
    mapEl.dataset.hudInsets = `${top},${right},${bottom},${left}`;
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
  let ui = { dice: null, slider: null };

  function setPanel(model) {
    const key = JSON.stringify(model);
    if (key === lastKey) return;
    const prevKind = lastKey ? JSON.parse(lastKey).kind : null;
    lastKey = key;
    panel.className = `hud-panel panel-${model.kind}${model.compact ? ' is-compact' : ''}`;
    panel.replaceChildren(...buildPanel(model, prevKind).filter(Boolean));
  }

  function rollView(r) {
    if (!r) return null;
    const lossA = r.lossA || 0;
    const lossD = r.lossD || 0;
    const aSorted = [...r.a].sort((x, y) => y - x);
    const dSorted = [...r.d].sort((x, y) => y - x);
    // marca como "perdido" o dado que perdeu a comparação em cada par
    const pairs = Math.min(aSorted.length, dSorted.length);
    const aLost = aSorted.map((v, i) => i < pairs && v <= dSorted[i]);
    const dLost = dSorted.map((v, i) => i < pairs && aSorted[i] > v);
    const parts = [];
    parts.push(lossA ? `Ataque perdeu ${lossA}` : 'Ataque sem perdas');
    parts.push(lossD ? `defesa perdeu ${lossD}` : 'defesa sem perdas');
    return h('div', { class: 'roll', id: 'roll' },
      h('div', { class: 'roll-dice' },
        h('span', { class: 'dice-group' }, aSorted.map((v, i) => die(v, 'attack', aLost[i]))),
        h('span', { class: 'roll-vs' }, 'contra'),
        h('span', { class: 'dice-group' }, dSorted.map((v, i) => die(v, 'defense', dLost[i])))),
      h('p', { class: 'roll-text' }, r.title ? h('strong', null, r.title, ' ') : null, parts.join(', ') + '.'));
  }

  function terrLine(from, to) {
    return h('div', { class: 'route' },
      h('span', { class: 'route-end' }, dot(from.color, 'dot'), h('span', { class: 'route-name' }, from.name), h('span', { class: 'route-n' }, from.armies)),
      icon('arrow', 'icon route-arrow'),
      to ? h('span', { class: 'route-end' }, dot(to.color, 'dot'), h('span', { class: 'route-name' }, to.name), h('span', { class: 'route-n' }, to.armies))
        : h('span', { class: 'route-end route-empty' }, 'escolha no mapa'));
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
        return [h('div', { class: 'wait' },
          dot(m.color, 'dot dot-lg'),
          h('div', null,
            h('p', { class: 'wait-title' }, m.isBot ? `${m.name} está jogando` : `Vez de ${m.name}`),
            h('p', { class: 'wait-sub' }, m.sub)),
          m.thinking ? h('span', { class: 'spinner', 'aria-hidden': 'true' }) : null),
          rollView(m.roll)];

      case 'place': {
        const els = [];
        els.push(h('div', { class: 'place-head' },
          h('div', { class: 'big-count' },
            h('span', { class: 'big-num', id: 'to-place' }, m.toPlace),
            h('span', { class: 'big-label' }, m.toPlace === 1 ? 'exército para colocar' : 'exércitos para colocar')),
          m.showCards ? h('button', { type: 'button', class: `chip-btn${m.mustTrade ? ' is-warn' : ''}`, id: 'btn-panel-cards', onClick: () => cb.onCards() },
            icon('cards'), h('span', null, 'Cartas'), h('span', { class: 'chip-count' }, m.cardsCount)) : null));
        if (m.detail) {
          els.push(h('p', { class: 'calc', id: 'reinf-detail' },
            m.detail.map((d, i) => [i ? h('span', { class: 'calc-sep', 'aria-hidden': 'true' }, '+') : null, h('span', { class: 'calc-item' }, h('strong', null, d.n), ' ', d.label)])));
        }
        if (m.mustTrade) {
          els.push(h('div', { class: 'notice notice-warn', id: 'must-trade' },
            h('p', null, `Você tem ${m.cardsCount} cartas. Troque 3 antes de colocar exércitos.`),
            button('Trocar cartas', () => cb.onCards(), { variant: 'primary', cls: 'btn-sm' })));
        } else if (m.last) {
          els.push(h('div', { class: 'last-terr', id: 'last-terr' },
            h('span', { class: 'last-name' }, dot(m.last.color, 'dot'), h('span', null, m.last.name), h('strong', { class: 'last-n' }, m.last.armies)),
            h('span', { class: 'last-actions' },
              button('+5', () => cb.onPlaceBulk(5), { variant: 'secondary', cls: 'btn-sm', disabled: m.toPlace < 2, attrs: { id: 'btn-plus5', 'aria-label': `Colocar mais 5 em ${m.last.name}` } }),
              button('Tudo', () => cb.onPlaceBulk('all'), { variant: 'secondary', cls: 'btn-sm', disabled: m.toPlace < 1, attrs: { id: 'btn-all', 'aria-label': `Colocar tudo em ${m.last.name}` } }))));
        } else {
          els.push(h('p', { class: 'hint' }, 'Toque num território seu. Cada toque soma 1 exército.'));
        }
        return els;
      }

      case 'attack': {
        const els = [];
        if (!m.from) {
          els.push(h('p', { class: 'panel-title' }, 'Ataque'));
          els.push(h('p', { class: 'hint' }, m.noSources ? 'Nenhum território seu tem 2 ou mais exércitos ao lado de um inimigo.' : 'Toque num território seu com 2 ou mais exércitos para atacar a partir dele.'));
        } else {
          els.push(terrLine(m.from, m.to));
          if (!m.to) {
            els.push(h('p', { class: 'hint' }, m.targetsCount ? 'Os alvos possíveis estão destacados no mapa.' : 'Esse território não tem vizinhos inimigos. Escolha outro.'));
          } else {
            const cur = Math.min(m.dice, m.maxDice);
            ui.dice = cur;
            els.push(h('div', { class: 'dice-pick' },
              h('span', { class: 'dice-pick-label', id: 'dice-label' }, 'Dados'),
              segmented('Quantidade de dados', Array.from({ length: m.maxDice }, (_, i) => ({ value: i + 1, label: String(i + 1) })), cur, (v) => { ui.dice = v; cb.onDice(v); })));
            els.push(h('div', { class: 'btn-row' },
              button('Atacar', () => cb.onAttack(ui.dice), { variant: 'danger', cls: 'btn-lg', attrs: { id: 'btn-attack' } }),
              button('Ataque rápido', () => cb.onBlitz(ui.dice), { variant: 'secondary', cls: 'btn-lg', attrs: { id: 'btn-blitz' } })));
          }
        }
        const r = rollView(m.roll);
        if (r) els.push(r);
        els.push(h('div', { class: 'panel-foot' },
          m.from ? button('Trocar origem', () => cb.onClear(), { variant: 'ghost', cls: 'btn-sm' }) : h('span'),
          button('Encerrar ataques', () => cb.onEndAttack(), { variant: 'quiet', cls: 'btn-sm', iconName: 'skip', attrs: { id: 'btn-end-attack' } })));
        return els;
      }

      case 'occupy':
        return [
          h('p', { class: 'panel-title' }, `${m.to.name} conquistado`),
          h('p', { class: 'hint' }, `Quantos exércitos passam de ${m.from.name} para ${m.to.name}?`),
          sliderBlock(m.min, m.max, m.max, 'exércitos'),
          button('Confirmar', () => cb.onOccupy(ui.slider.value), { variant: 'primary', cls: 'btn-lg btn-block', attrs: { id: 'btn-occupy' } }),
        ];

      case 'move': {
        const els = [];
        if (!m.from) {
          els.push(h('p', { class: 'panel-title' }, 'Movimento'));
          els.push(h('p', { class: 'hint' }, m.firstRound
            ? 'Rodada 1: sem ataques. Você pode fazer um movimento ou encerrar o turno.'
            : 'Um movimento por turno. Toque no território de onde os exércitos saem.'));
        } else {
          els.push(terrLine(m.from, m.to));
          if (!m.to) els.push(h('p', { class: 'hint' }, m.targetsCount ? 'Toque no destino destacado no mapa.' : 'Não há destino ligado a este território. Escolha outro.'));
          else {
            els.push(sliderBlock(1, m.max, Math.max(1, Math.floor(m.max / 2)), 'exércitos'));
            els.push(button('Mover', () => cb.onMove(ui.slider.value), { variant: 'primary', cls: 'btn-lg btn-block', attrs: { id: 'btn-move' } }));
          }
        }
        els.push(h('div', { class: 'panel-foot' },
          m.from ? button('Trocar origem', () => cb.onClear(), { variant: 'ghost', cls: 'btn-sm' }) : h('span'),
          button(m.to ? 'Encerrar sem mover' : 'Encerrar turno', () => cb.onEndTurn(), { variant: 'quiet', cls: 'btn-sm', iconName: 'skip', attrs: { id: 'btn-end-turn' } })));
        return els;
      }
      default:
        return [h('p', { class: 'hint' }, m.text || '')];
    }
  }

  return {
    mapEl,
    setTop({ name, color, meta }) {
      turnDot.style.background = color;
      turnName.textContent = name;
      metaText = meta;
      turnMeta.textContent = meta;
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
      if (s !== 'offline') offlineBar.hidden = true;
      statusDot.className = `conn conn-${s}`;
      const label = { online: 'Conectado', conectando: 'Conectando…', reconectando: 'Reconectando…', offline: 'Sem conexão' }[s] || s;
      statusDot.setAttribute('aria-label', label);
      statusDot.title = label;
      statusText.textContent = s === 'online' ? '' : label;
      turnMeta.hidden = s !== 'online';
      turnMeta.textContent = metaText;
      offlineBar.hidden = !(s === 'offline' && typeof cb.onReconnect === 'function');
    },
    setPanel,
    showHandoff({ name, color, sub, onConfirm }) {
      overlay.hidden = false;
      const btn = button(`Sou ${name}, mostrar`, () => onConfirm(), { variant: 'primary', cls: 'btn-lg btn-block', attrs: { id: 'btn-handoff' } });
      overlay.replaceChildren(h('div', { class: 'handoff-card', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'handoff-title' },
        h('span', { class: 'handoff-avatar', style: { background: color }, 'aria-hidden': 'true' }, (name || '?').trim().charAt(0).toUpperCase()),
        h('p', { class: 'handoff-kicker' }, 'Passe o aparelho para'),
        h('h1', { class: 'handoff-name', id: 'handoff-title' }, name),
        h('p', { class: 'muted' }, sub),
        btn));
      setTimeout(() => btn.focus({ preventScroll: true }), 30);
    },
    hideHandoff() { overlay.hidden = true; overlay.replaceChildren(); },
    get handoffVisible() { return !overlay.hidden; },
    // Desliga observadores e ouvintes da janela (chamar ao sair ou recriar a tela).
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (ro) ro.disconnect();
      ro = null;
      window.removeEventListener('resize', publishInsets);
    },
  };
}

/* ------------------------------------------------------------------ */
/* Conteúdo das folhas do jogo                                          */
/* ------------------------------------------------------------------ */

export function cardsSheet({ cards, value, canTrade, mustTrade, reason, onTrade }) {
  const selected = new Set();
  const grid = h('div', { class: 'card-grid', role: 'group', 'aria-label': 'Suas cartas' });
  const status = h('p', { class: 'muted small', 'aria-live': 'polite' });
  const tradeBtn = button(`Trocar por ${value} exércitos`, () => onTrade([...selected].sort((a, b) => a - b)), { variant: 'primary', cls: 'btn-lg btn-block', disabled: true, attrs: { id: 'btn-trade' } });

  const valid = () => {
    if (selected.size !== 3) return false;
    const syms = [...selected].map((i) => cards[i]);
    if (syms.some((s) => !s)) return false;
    const u = new Set(syms).size;
    return u === 1 || u === 3;
  };
  function refresh() {
    grid.querySelectorAll('.game-card').forEach((el, i) => el.setAttribute('aria-pressed', String(selected.has(i))));
    const ok = valid();
    tradeBtn.disabled = !ok || !canTrade;
    if (!canTrade) status.textContent = reason || 'Trocas só no início do seu turno, na fase de reforço.';
    else if (selected.size < 3) status.textContent = `Selecione 3 cartas iguais ou 3 diferentes (${selected.size} de 3).`;
    else status.textContent = ok ? 'Combinação válida.' : 'Essa combinação não vale: precisam ser 3 iguais ou 3 diferentes.';
  }
  cards.forEach((sym, i) => {
    const el = h('button', { type: 'button', class: `game-card card-${sym || 'oculta'}`, 'aria-pressed': 'false', 'aria-label': `Carta ${SYMBOL_NAMES[sym] || 'oculta'}`, onClick: () => {
      if (selected.has(i)) selected.delete(i);
      else if (selected.size < 3) selected.add(i);
      refresh();
    } }, cardSymbol(sym, 44), h('span', { class: 'card-name' }, SYMBOL_NAMES[sym] || ''), h('span', { class: 'card-check' }, icon('check')));
    grid.append(el);
  });
  refresh();
  const content = cards.length
    ? h('div', { class: 'stack' },
      mustTrade ? h('div', { class: 'notice notice-warn' }, h('p', null, 'Com 5 ou mais cartas a troca é obrigatória antes de colocar exércitos.')) : null,
      grid, status)
    : h('div', { class: 'empty' }, cardSymbol(null, 48), h('p', null, 'Você ainda não tem cartas.'), h('p', { class: 'muted small' }, 'Conquiste pelo menos um território no turno para ganhar uma carta ao encerrar.'));
  return {
    title: 'Cartas',
    subtitle: `Próxima troca vale ${value} exércitos`,
    content,
    footer: cards.length ? tradeBtn : null,
    cls: 'sheet-cards',
  };
}

export function missionSheet({ text, mode }) {
  return {
    title: 'Meu objetivo',
    subtitle: mode === 'dominacao' ? 'Modo Dominação' : 'Secreto: não mostre aos outros',
    content: h('div', { class: 'mission' }, h('span', { class: 'mission-icon' }, icon('flag')), h('p', { class: 'mission-text', id: 'mission-text' }, text)),
    cls: 'sheet-mission',
  };
}

export function logSheet({ entries }) {
  const list = entries.length
    ? h('ol', { class: 'log' }, entries.map((e) => h('li', { class: 'log-item' }, e.color ? dot(e.color, 'dot') : h('span', { class: 'dot dot-none' }), h('span', null, e.msg))))
    : h('p', { class: 'muted' }, 'Nada aconteceu ainda.');
  return { title: 'Histórico', subtitle: 'Mais recentes primeiro', content: list, cls: 'sheet-log' };
}

export function menuSheet({ items }) {
  return {
    title: 'Partida',
    content: h('div', { class: 'list' }, items.map((it) => h('button', { type: 'button', class: `list-row${it.danger ? ' is-danger' : ''}`, onClick: it.onClick, id: it.id },
      h('span', { class: 'list-icon' }, icon(it.icon)),
      h('span', { class: 'list-text' }, h('span', { class: 'list-title' }, it.label), it.desc ? h('span', { class: 'list-desc' }, it.desc) : null)))),
    cls: 'sheet-menu',
  };
}

export function confirmSheet({ title, text, confirm, onConfirm, danger }) {
  return {
    title,
    content: h('p', { class: 'muted' }, text),
    footer: h('div', { class: 'btn-row' },
      button('Cancelar', () => closeSheet(), { variant: 'secondary', cls: 'btn-lg' }),
      button(confirm, onConfirm, { variant: danger ? 'danger' : 'primary', cls: 'btn-lg', attrs: { id: 'btn-confirm' } })),
    cls: 'sheet-confirm',
  };
}

/* ------------------------------------------------------------------ */
/* Tela: Fim de jogo                                                   */
/* ------------------------------------------------------------------ */

export function renderOver(root, { winner, isMe, missionText, mode, round, standings, onAgain, againLabel, againNote, onHome }) {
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
          h('span', { class: 'standing-bar', 'aria-hidden': 'true' }, h('i', { style: { width: `${Math.round((s.count / 29) * 100)}%`, background: s.color } })),
          h('span', { class: 'standing-n' }, s.alive ? s.count : 'fora'))))),
      h('div', { class: 'over-actions' },
        onAgain ? button(againLabel || 'Jogar de novo', onAgain, { variant: 'primary', cls: 'btn-lg btn-block', iconName: 'restart', attrs: { id: 'btn-again' } }) : null,
        againNote ? h('p', { class: 'muted small center' }, againNote) : null,
        button('Voltar ao início', onHome, { variant: 'secondary', cls: 'btn-lg btn-block', attrs: { id: 'btn-home' } })))));
}
