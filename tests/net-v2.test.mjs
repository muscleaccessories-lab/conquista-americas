// Rede da v2: mapa e tempo por turno, relógio, salvo antigo e tamanho das mensagens.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import {
  createHost, joinRoom, createLocal, savedHostGame, PEER_PREFIX, TURN_LIMITS, MAX_STATE_BYTES, compactEvents, packState,
} from '../js/net.js';
import { createGame, applyAction, redactFor, botAction, STATE_VERSION } from '../js/engine.js';
import { MAPS } from '../js/maps/index.js';

const STORE_HOST = 'conquista-americas:host';
const tick = (ms = 15) => new Promise((r) => setTimeout(r, ms));
const bytes = (m) => Buffer.byteLength(JSON.stringify(m));

function fakeStorage() {
  const mem = new Map();
  globalThis.localStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };
  return mem;
}

// Transporte em memória; `sent` guarda tudo que passou para medir tamanhos.
function memoryNetwork() {
  const listeners = new Map();
  const sent = [];
  return {
    sent,
    listen(id, { onConnection }) { listeners.set(id, onConnection); return Promise.resolve({ close() { listeners.delete(id); } }); },
    async connect(id) {
      const a = { msg: [], close: [] };
      const b = { msg: [], close: [] };
      let closed = false;
      const mk = (self, other) => ({
        send(m) { if (closed) return; sent.push(m); const c = structuredClone(m); setImmediate(() => !closed && other.msg.forEach((cb) => cb(c))); },
        onMessage(cb) { self.msg.push(cb); },
        onClose(cb) { self.close.push(cb); },
        close() { if (!closed) { closed = true; [...a.close, ...b.close].forEach((cb) => cb()); } },
      });
      setImmediate(() => listeners.get(id)(mk(b, a)));
      return mk(a, b);
    },
  };
}

const room = async (net, opts = {}) => createHost({ name: 'Ana', transport: net, botDelay: 0, resume: false, ...opts });

test('sala: anfitrião escolhe mapa e tempo por turno; valores estranhos são recusados', async () => {
  const net = memoryNetwork();
  const host = await room(net);
  const guest = await joinRoom(host.code, { name: 'Beto', transport: net });
  await tick();
  assert.deepEqual([guest.lobby.mapId, guest.lobby.turnLimit], ['americas', 0]);
  const errs = [];
  host.on('error', (m) => errs.push(m));
  guest.on('error', (m) => errs.push(m));
  assert.equal(host.setMap('mundo'), true);
  assert.equal(host.setTurnLimit(90), true);
  for (const bad of ['xx', '__proto__', null, {}, ['mundo']]) assert.equal(host.setMap(bad), false);
  for (const bad of [1, -60, '60', NaN, Infinity, null]) assert.equal(host.setTurnLimit(bad), false);
  assert.equal(guest.setMap('brasil'), false);
  assert.equal(guest.setTurnLimit(60), false);
  assert.equal(errs.length, 13);
  await tick();
  assert.deepEqual([guest.lobby.mapId, guest.lobby.turnLimit], ['mundo', 90], 'convidado vê a escolha');
  host.start();
  await tick();
  assert.equal(guest.state.mapId, 'mundo');
  assert.equal(Object.keys(guest.state.owner).length, 40);
  assert.equal(host.setMap('brasil'), false, 'não troca com a partida em andamento');
  assert.equal(host.setTurnLimit(0), false);
  // O tempo restante chega ao convidado como prazo local.
  const human = guest.state.turn.deadline - Date.now();
  assert.ok(human > 88_000 && human <= 90_000, `${human} ms`);
  guest.leave(); host.leave();
});

test('relógio: quando o tempo acaba o turno é encerrado à força e todos são avisados', async () => {
  const net = memoryNetwork();
  const host = await room(net);
  const guest = await joinRoom(host.code, { name: 'Beto', transport: net });
  await tick();
  host.setTurnLimit(60);
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  try {
    host.start();
    const first = host.state.players[0].id;
    const seen = [];
    host.on('state', (st, ev) => seen.push(...ev));
    mock.timers.tick(59_000);
    assert.equal(host.state.turn.idx, 0);
    // Jogar não dá mais tempo.
    const t = Object.keys(host.state.owner).find((x) => host.state.owner[x] === first);
    (first === 'p1' ? host : guest).send({ type: 'place', terr: t, n: 1 });
    await new Promise((r) => setImmediate(r));
    mock.timers.tick(1_000);
    assert.equal(host.state.turn.idx, 1);
    assert.deepEqual(seen.filter((e) => e.type === 'timeout'), [{ type: 'timeout', who: first }]);
    assert.equal(host.state.turn.deadline, Date.now() + 60_000, 'relógio novo para o próximo');
    const total = Object.values(host.state.armies).reduce((a, b) => a + b, 0);
    assert.ok(total > 29 + 3, 'o reforço que faltava foi colocado');
    mock.timers.tick(60_000);
    assert.deepEqual([host.state.turn.round, host.state.turn.idx], [2, 0]);
    host.removePlayer('p2');
    guest.leave(); host.leave();
    mock.timers.tick(200_000);
  } finally { mock.timers.reset(); }
});

test('relógio: bots não têm prazo, e no mesmo aparelho ele só anda depois da passagem', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  try {
    const solo = createLocal({ names: ['Ana'], bots: 1, seed: 3, turnLimit: 60, botDelay: 1e9 });
    const bot = solo.state.players[solo.state.turn.idx].isBot;
    assert.equal(solo.state.turn.deadline === null, bot);
    solo.leave();
    const s = createLocal({ names: ['Ana', 'Beto'], seed: 3, turnLimit: 60 });
    assert.equal(s.state.turn.deadline, null);
    mock.timers.tick(600_000);
    assert.equal(s.state.turn.idx, 0, 'ninguém perde a vez enquanto o aparelho passa de mão');
    s.beginTurn();
    assert.equal(s.state.turn.deadline, Date.now() + 60_000);
    mock.timers.tick(60_000);
    assert.equal(s.state.turn.idx, 1);
    assert.equal(s.state.turn.deadline, null);
    s.leave();
  } finally { mock.timers.reset(); }
});

test('salvo: versão antiga, sorteio antigo, mapa desconhecido ou lixo são descartados; o da v2 volta com mapa e tempo', async () => {
  const mem = fakeStorage();
  try {
    const base = { code: 'QWERT', players: [{ id: 'p1', name: 'Ana' }, { id: 'p2', name: 'B', isBot: true }], mode: 'objetivos', nextId: 3, savedAt: Date.now() };
    const full = createGame({ players: base.players, seed: 1, mapId: 'corpo' });
    const { v, ...noVersion } = full;
    assert.equal(v, STATE_VERSION);
    for (const bad of [
      { ...base, full: noVersion }, { ...base, v: 1, full }, { ...base, v: 2, full: noVersion },
      { ...base, v: 2, full: { ...full, mapId: 'sumiu' } }, { ...base, v: 2, full: { ...full, rng: 123456 } }, { v: 2 }, 'lixo', 7,
    ]) {
      mem.set(STORE_HOST, JSON.stringify(bad));
      assert.equal(savedHostGame(), null);
      const h = await createHost({ name: 'Ana', transport: memoryNetwork(), botDelay: 1e6 });
      assert.notEqual(h.code, 'QWERT');
      assert.equal(h.state, null);
      h.leave();
    }
    mem.set(STORE_HOST, '{estragado');
    assert.equal(savedHostGame(), null);
    mem.set(STORE_HOST, JSON.stringify({ ...base, v: 2, mapId: 'corpo', turnLimit: 120, full }));
    assert.equal(savedHostGame().code, 'QWERT');
    const h = await createHost({ name: 'Ana', transport: memoryNetwork(), botDelay: 1e6 });
    assert.deepEqual([h.code, h.state.mapId, h.lobby.mapId, h.lobby.turnLimit], ['QWERT', 'corpo', 'corpo', 120]);
    h.leave();
  } finally { delete globalThis.localStorage; }
});

test('convidado ignora estado de outra versão ou de mapa que não conhece', async () => {
  let push;
  const guestNet = {
    async connect() {
      let cb;
      push = (m) => cb(m);
      return {
        send(m) { if (m.t === 'hello') setImmediate(() => cb({ t: 'welcome', playerId: 'p2' })); },
        onMessage(f) { cb = f; }, onClose() {}, close() {},
      };
    },
  };
  const g = await joinRoom('ABCDE', { name: 'Beto', transport: guestNet });
  const errs = [];
  g.on('error', (m) => errs.push(m));
  const ok = redactFor(createGame({ players: [{ id: 'p1', name: 'A' }, { id: 'p2', name: 'B' }], seed: 1 }), 'p2');
  push({ t: 'state', state: { ...ok, v: 1 }, events: [] });
  push({ t: 'state', state: { ...ok, mapId: 'sumiu' }, events: [] });
  assert.equal(g.state, null);
  assert.equal(errs.filter((m) => /outra versão/.test(m)).length, 2);
  push({ t: 'state', state: ok, events: [], left: 5000 });
  assert.equal(g.state.mapId, 'americas');
  assert.ok(g.state.turn.deadline > Date.now());
  g.leave();
});

test('mensagens de estado ficam abaixo do limite do PeerJS, mesmo em ataque contínuo gigante', () => {
  assert.ok(MAX_STATE_BYTES < 16 * 1024);
  const players = Array.from({ length: 6 }, (_, i) => ({ id: `p${i + 1}`, name: 'Ç'.repeat(24), isBot: false }));
  for (const map of MAPS) {
    let s = createGame({ players, seed: 4, mapId: map.id });
    const pid = s.players[0].id;
    const from = Object.keys(s.owner).find((t) => s.owner[t] === pid && map.terr[t].adj.some((n) => s.owner[n] !== pid));
    const to = map.terr[from].adj.find((n) => s.owner[n] !== pid);
    s.armies[from] = 900; s.armies[to] = 900;
    s.turn = { ...s.turn, round: 2, phase: 'attack', free: 0, regional: {}, toPlace: 0 };
    s.log = Array.from({ length: 40 }, () => 'Ç'.repeat(24) + ' conquistou Noroeste do Canadá de ' + 'Ç'.repeat(24) + '.');
    s.players.forEach((p) => { p.cards = Array.from({ length: 9 }, () => ({ terr: from, sym: 'montanha' })); });
    const r = applyAction(s, pid, { type: 'attack', from, to, blitz: true });
    assert.ok(r.events.length > 200);
    assert.ok(bytes(r.events) > 16 * 1024, 'sem o resumo, não caberia');
    s = r.state;
    const msg = packState(redactFor(s, pid), r.events, 1000);
    assert.ok(bytes(msg) <= MAX_STATE_BYTES, `${map.id}: ${bytes(msg)} bytes`);
    const last = r.events.filter((e) => e.type === 'roll').at(-1);
    assert.deepEqual(msg.events.filter((e) => e.type === 'roll').at(-1), last, 'a rolagem decisiva vai inteira');
    // O resumo não perde nenhuma baixa.
    const sum = (ev, k) => ev.filter((e) => e.type === 'roll' || e.type === 'rolls').reduce((n, e) => n + e[k], 0);
    for (const k of ['lossA', 'lossD']) assert.equal(sum(compactEvents(r.events), k), sum(r.events, k));
  }
});

test('partidas completas em todos os mapas pela rede: nenhuma mensagem passa do limite', async () => {
  for (const map of MAPS) {
    const net = memoryNetwork();
    const host = await room(net, { limits: { msgsPerSec: Infinity } });
    const guest = await joinRoom(host.code, { name: 'Beto', transport: net });
    host.setMap(map.id);
    host.setMode('dominacao');
    for (let i = 0; i < 4; i++) host.addBot();
    const over = new Promise((resolve) => { guest.on('state', (st) => st.turn.phase === 'over' && resolve(st)); });
    for (const s of [host, guest]) s.on('state', (st) => setImmediate(() => {
      if (st.turn.phase !== 'over' && st.players[st.turn.idx].id === s.me) s.send(botAction(st, s.me));
    }));
    host.start();
    const st = await over;
    assert.ok(st.winner);
    assert.deepEqual(guest.state.owner, host.state.owner);
    assert.deepEqual(guest.state.armies, host.state.armies);
    const max = Math.max(...net.sent.filter((m) => m.t === 'state').map(bytes));
    assert.ok(max <= MAX_STATE_BYTES, `${map.id}: ${max} bytes`);
    guest.leave(); host.leave();
  }
});

test('prefixo da sala mudou com a versão e os tempos são os da SPEC', () => {
  assert.equal(PEER_PREFIX, 'conquista-americas-v2-');
  assert.deepEqual(TURN_LIMITS, [0, 60, 90, 120]);
});

test('anfitrião em segundo plano: pausa longa dá 15 s de folga; pausa curta encerra na hora', () => {
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  globalThis.document = page;
  const show = (v) => { page.visibilityState = v; page.dispatchEvent(new Event('visibilitychange')); };
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  try {
    const open = () => {
      const s = createLocal({ names: ['Ana', 'Beto'], seed: 3, turnLimit: 60 });
      s.beginTurn();
      return s;
    };
    // O Safari para os temporizadores: só o relógio anda (setTime), e a página volta.
    let s = open();
    mock.timers.tick(50_000);
    show('hidden');
    mock.timers.setTime(Date.now() + 40_000);
    show('visible');
    assert.equal(s.state.turn.idx, 0, 'não perde a vez na volta');
    assert.equal(s.state.turn.deadline, Date.now() + 15_000, 'folga avisada à interface');
    mock.timers.tick(15_000);
    assert.equal(s.state.turn.idx, 1, 'a folga também acaba');
    s.leave();
    // O temporizador atrasado dispara antes do aviso de que a página voltou.
    s = open();
    show('hidden');
    mock.timers.tick(90_000);
    assert.deepEqual([s.state.turn.idx, s.state.turn.deadline], [0, Date.now() + 15_000]);
    show('visible');
    mock.timers.tick(15_000);
    assert.equal(s.state.turn.idx, 1);
    s.leave();
    // Com bastante tempo sobrando nada muda.
    s = open();
    const { deadline } = s.state.turn;
    show('hidden');
    mock.timers.tick(20_000);
    show('visible');
    assert.equal(s.state.turn.deadline, deadline);
    // Pausa curta que passou do prazo: encerra.
    mock.timers.tick(38_000);
    show('hidden');
    mock.timers.tick(3_000);
    show('visible');
    assert.equal(s.state.turn.idx, 1);
    s.leave();
  } finally { mock.timers.reset(); delete globalThis.document; }
});

test('entre partidas da mesma sala o anfitrião troca mapa, tempo e modo', async () => {
  const net = memoryNetwork();
  const host = await room(net, { limits: { msgsPerSec: 1e6 } });
  const guest = await joinRoom(host.code, { name: 'Beto', transport: net });
  await tick();
  const errs = [];
  host.on('error', (m) => errs.push(m));
  const over = new Promise((resolve) => {
    for (const sess of [host, guest]) {
      sess.on('state', (st) => {
        if (st.turn.phase === 'over') { if (sess === guest) resolve(); return; }
        if (st.players[st.turn.idx].id === sess.me && host.lobby.mapId === 'americas') sess.send(botAction(st, sess.me));
      });
    }
  });
  host.start();
  assert.equal(host.setMap('mundo'), false);
  assert.equal(host.setMode('dominacao'), false);
  assert.equal(host.setTurnLimit(60), false);
  assert.deepEqual(errs, Array(3).fill('A partida já começou.'));
  await over;
  assert.equal(host.setMap('mundo'), true);
  assert.equal(host.setTurnLimit(90), true);
  assert.equal(host.setMode('dominacao'), true);
  assert.equal(host.setMap('xx'), false);
  await tick();
  assert.deepEqual([guest.lobby.mapId, guest.lobby.turnLimit, guest.lobby.mode], ['mundo', 90, 'dominacao']);
  host.start();
  await tick();
  assert.deepEqual([guest.state.mapId, guest.state.mode, guest.state.turn.phase], ['mundo', 'dominacao', 'reinforce']);
  assert.ok(host.state.turn.deadline > Date.now() + 80_000);
  guest.leave(); host.leave();
});

test('sorteio: a partida nasce com 128 bits de crypto e o estado guarda 4 palavras', () => {
  const mem = fakeStorage();
  const real = crypto.getRandomValues;
  const asked = [];
  crypto.getRandomValues = (a) => { asked.push(a.length); return real.call(crypto, a); };
  try {
    createLocal({ names: ['Ana'], bots: 1, botDelay: 1e6 }).leave();
    assert.deepEqual(asked, [4]);
  } finally { crypto.getRandomValues = real; mem.clear(); delete globalThis.localStorage; }
});
