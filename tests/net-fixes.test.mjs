// Testes das correções de rede e de validação (revisão do commit de multiplayer).
// Usa um transporte em memória, como tests/net-local.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createHost, joinRoom, lastRoom, createPeerTransport, createLocal, PEER_PREFIX,
} from '../js/net.js';
import { createGame, applyAction, botAction } from '../js/engine.js';

const STORE_GUEST = 'conquista-americas:guest';
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

function fakeStorage() {
  const mem = new Map();
  globalThis.localStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };
  return mem;
}

function waitFor(session, evt, pred, ms = 20000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { off(); reject(new Error(`tempo esgotado esperando ${evt}`)); }, ms);
    const off = session.on(evt, (...a) => {
      if (pred(...a)) { clearTimeout(timer); off(); resolve(a[0]); }
    });
  });
}

async function until(fn, ms = 3000) {
  const t0 = Date.now();
  while (!fn()) {
    if (Date.now() - t0 > ms) throw new Error('condição não atingida');
    await tick(5);
  }
}

// Transporte em memória com "queda" da sala (drop/restore) e conexões cruas.
function memoryNetwork() {
  const listeners = new Map();
  const dropped = new Map();
  const live = new Map(); // id -> Set(fecha)
  function pair() {
    const a = { msg: [], close: [], closed: false };
    const b = { msg: [], close: [], closed: false };
    const closeBoth = () => { for (const s of [a, b]) if (!s.closed) { s.closed = true; s.close.forEach((cb) => cb()); } };
    const mk = (self, other) => ({
      send(m) { if (!self.closed) { const c = structuredClone(m); setImmediate(() => !other.closed && other.msg.forEach((cb) => cb(c))); } },
      onMessage(cb) { self.msg.push(cb); },
      onClose(cb) { self.close.push(cb); },
      close: closeBoth,
      get closed() { return self.closed; },
    });
    return [mk(a, b), mk(b, a), closeBoth];
  }
  return {
    listen(id, { onConnection }) {
      if (listeners.has(id)) return Promise.reject(Object.assign(new Error('em uso'), { code: 'unavailable-id' }));
      listeners.set(id, onConnection);
      return Promise.resolve({ close() { listeners.delete(id); } });
    },
    connect(id) {
      const on = listeners.get(id);
      if (!on) return Promise.reject(new Error('Sala não encontrada. Confira o código.'));
      const [guestSide, hostSide, closeBoth] = pair();
      if (!live.has(id)) live.set(id, new Set());
      live.get(id).add(closeBoth);
      setImmediate(() => on(hostSide));
      return Promise.resolve(guestSide);
    },
    // Sala some da rede (anfitrião sem internet): derruba as conexões.
    drop(id) {
      dropped.set(id, listeners.get(id));
      listeners.delete(id);
      for (const close of live.get(id) || []) close();
      live.delete(id);
    },
    restore(id) {
      listeners.set(id, dropped.get(id));
      dropped.delete(id);
    },
    // Conexão crua, para simular um cliente com defeito ou mal-intencionado.
    async raw(id) {
      const c = await this.connect(id);
      const got = [];
      c.onMessage((m) => got.push(m));
      return { c, got };
    },
  };
}

// Joga como bot sempre que for a vez da sessão.
function autoplay(sess) {
  return sess.on('state', (st) => setImmediate(() => {
    if (st.turn.phase !== 'over' && st.players[st.turn.idx].id === sess.me) sess.send(botAction(st, sess.me));
  }));
}

test('item 1: "Nova partida nesta sala" recria o jogo com os mesmos jogadores', async () => {
  const net = memoryNetwork();
  const host = await createHost({ name: 'Ana', transport: net, botDelay: 0, resume: false, limits: { msgsPerSec: Infinity } });
  const guest = await joinRoom(host.code, { name: 'Beto', transport: net });
  host.addBot();
  host.setMode('dominacao');
  const errs = [];
  host.on('error', (m) => errs.push(m));
  const offH = autoplay(host);
  const offG = autoplay(guest);
  host.start();
  // Com a partida rodando, start() continua recusado.
  assert.equal(host.start(), false);
  assert.ok(errs.some((m) => /já começou/.test(m)));
  await waitFor(host, 'state', (st) => st.turn.phase === 'over', 60000);
  await until(() => guest.state && guest.state.turn.phase === 'over');
  offH(); offG();
  const ids = host.state.players.map((p) => p.id);

  const guestBack = waitFor(guest, 'state', (st) => st.turn.phase !== 'over');
  assert.equal(host.start(), true, 'nova partida aceita depois do fim');
  assert.notEqual(host.state.turn.phase, 'over');
  assert.equal(host.state.turn.phase, 'reinforce');
  assert.equal(host.state.turn.round, 1);
  // Os mesmos jogadores; a ordem de jogar é sorteada de novo.
  assert.deepEqual(host.state.players.map((p) => p.id).sort(), ids.sort());
  const gs = await guestBack;
  assert.equal(gs.turn.phase, 'reinforce');
  assert.equal(guest.me, 'p2');
  guest.leave();
  host.leave();
});

test('itens 2 e 3: convidado sai pelo menu no meio da partida e volta ao mesmo lugar', async () => {
  const mem = fakeStorage();
  try {
    const net = memoryNetwork();
    // Lugar guardado de outra sala: uma tentativa que falha não pode apagá-lo.
    mem.set(STORE_GUEST, JSON.stringify({ code: 'QQQQQ', name: 'Beto', token: 'tokenvelho123' }));
    await assert.rejects(joinRoom('WWWWW', { name: 'Beto', transport: net }), /não encontrada/);
    assert.equal(JSON.parse(mem.get(STORE_GUEST)).token, 'tokenvelho123', 'token da outra sala intacto');

    const host = await createHost({ name: 'Ana', transport: net, botDelay: 0, resume: false });
    const g1 = await joinRoom(host.code, { name: 'Beto', transport: net });
    assert.equal(g1.me, 'p2');
    const saved = JSON.parse(mem.get(STORE_GUEST));
    assert.equal(saved.code, host.code, 'gravado depois do welcome');
    host.start();
    await until(() => g1.state && g1.state.turn.phase === 'reinforce');

    g1.leave();
    assert.deepEqual(lastRoom(), { code: host.code, name: 'Beto' }, 'sala continua salva');
    await tick(30);
    assert.equal(host.lobby.players.find((p) => p.id === 'p2').online, false);

    const g2 = await joinRoom(host.code, { name: 'Beto', transport: net });
    assert.equal(g2.me, 'p2', 'voltou ao mesmo lugar');
    assert.equal(host.lobby.players.length, 2, 'sem jogador duplicado');
    await tick(30);
    assert.ok(g2.state && g2.state.turn.phase === 'reinforce', 'recebe o estado da partida');

    // Removido pelo anfitrião: o lugar salvo é apagado.
    const kicked = waitFor(g2, 'kicked', () => true);
    host.removePlayer('p2');
    const info = await kicked;
    assert.equal(info.reason, 'removed');
    assert.equal(lastRoom(), null);
    g2.leave();
    host.leave();
  } finally {
    delete globalThis.localStorage;
  }
});

test('item 2: sair da sala de espera libera o lugar e apaga o salvo', async () => {
  fakeStorage();
  try {
    const net = memoryNetwork();
    const host = await createHost({ name: 'Ana', transport: net, botDelay: 0, resume: false });
    const g = await joinRoom(host.code, { name: 'Beto', transport: net });
    await tick(20);
    assert.equal(host.lobby.players.length, 2);
    g.leave();
    assert.equal(lastRoom(), null);
    await tick(250);
    assert.equal(host.lobby.players.length, 1, 'anfitrião tirou o convidado da sala');
    host.leave();
  } finally {
    delete globalThis.localStorage;
  }
});

test('item 2: no fim da partida o lugar salvo do convidado é apagado', async () => {
  fakeStorage();
  try {
    const net = memoryNetwork();
    const host = await createHost({ name: 'Ana', transport: net, botDelay: 0, resume: false, limits: { msgsPerSec: Infinity } });
    const g = await joinRoom(host.code, { name: 'Beto', transport: net });
    host.setMode('dominacao');
    autoplay(host);
    autoplay(g);
    host.start();
    await until(() => lastRoom() !== null);
    await waitFor(host, 'state', (st) => st.turn.phase === 'over', 60000);
    await until(() => g.state.turn.phase === 'over');
    assert.equal(lastRoom(), null);
    g.leave();
    host.leave();
  } finally {
    delete globalThis.localStorage;
  }
});

test('item 4: segundo hello na mesma conexão é ignorado (sem fantasmas)', async () => {
  const net = memoryNetwork();
  const host = await createHost({ name: 'Ana', transport: net, botDelay: 0, resume: false });
  const { c, got } = await net.raw(PEER_PREFIX + host.code);
  c.send({ t: 'hello', name: 'X', token: 'aaaaaaaaaaaa' });
  await tick(20);
  c.send({ t: 'hello', name: 'Y', token: 'bbbbbbbbbbbb' });
  c.send({ t: 'hello', name: 'Z' });
  await tick(30);
  assert.equal(host.lobby.players.length, 2);
  assert.equal(got.filter((m) => m.t === 'welcome').length, 1);
  c.close();
  host.leave();
});

test('item 5: anfitrião recusa endTurn com force vindo do convidado', async () => {
  const net = memoryNetwork();
  const host = await createHost({ name: 'Ana', transport: net, botDelay: 0, resume: false });
  const g = await joinRoom(host.code, { name: 'Beto', transport: net });
  host.start();
  // O anfitrião joga (a ordem é sorteada) até chegar a vez do convidado.
  while (host.state.players[host.state.turn.idx].id === 'p1') host.send(botAction(host.state, 'p1'));
  assert.equal(host.state.players[host.state.turn.idx].id, 'p2');
  const seq = host.state.seq;
  const errs = [];
  g.on('error', (m) => errs.push(m));
  g.send({ type: 'endTurn', force: true });
  g.send({ type: 'endTurn', force: false });
  await tick(30);
  assert.deepEqual(errs, ['Ação não permitida.', 'Ação não permitida.']);
  assert.equal(host.state.seq, seq, 'nada mudou');
  assert.equal(host.state.players[host.state.turn.idx].id, 'p2');
  // O próprio anfitrião (interface) também não usa force.
  const hostErrs = [];
  host.on('error', (m) => hostErrs.push(m));
  assert.equal(host.send({ type: 'endTurn', force: true }), false);
  assert.equal(hostErrs[0], 'Ação não permitida.');
  g.leave();
  host.leave();
});

test('item 5: modo local também recusa force pela interface', () => {
  const s = createLocal({ names: ['Ana'], bots: 1, seed: 3, botDelay: 100000 });
  const errs = [];
  s.on('error', (m) => errs.push(m));
  assert.equal(s.send({ type: 'endTurn', force: true }), false);
  assert.equal(errs[0], 'Ação não permitida.');
  s.leave();
});

test('item 6: anfitrião fecha a sala e avisa os convidados antes', async () => {
  fakeStorage();
  try {
    const net = memoryNetwork();
    const host = await createHost({ name: 'Ana', transport: net, botDelay: 0, resume: false });
    const g = await joinRoom(host.code, { name: 'Beto', transport: net });
    host.start();
    await until(() => g.state);
    const kicked = waitFor(g, 'kicked', () => true);
    host.leave({ closeRoom: true });
    const info = await kicked;
    assert.equal(info.msg, 'O anfitrião fechou a sala.');
    assert.equal(info.reason, 'closed');
    assert.equal(g.status, 'offline');
    assert.equal(lastRoom(), null, 'sala fechada não fica salva');
    g.leave();
  } finally {
    delete globalThis.localStorage;
  }
});

test('item 9: engine aceita só tipos próprios em objetos simples', () => {
  const st = createGame({ players: [{ id: 'p1', name: 'A' }, { id: 'p2', name: 'B' }], seed: 1 });
  const cur = st.players[0].id;
  for (const type of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf']) {
    assert.throws(() => applyAction(st, cur, { type }), /Ação desconhecida/, type);
  }
  assert.throws(() => applyAction(st, cur, ['place']), /Ação inválida/);
  assert.throws(() => applyAction(st, cur, 'place'), /Ação inválida/);
  class Fake { constructor() { this.type = 'place'; } }
  assert.throws(() => applyAction(st, cur, new Fake()), /Ação inválida/);
  // Objeto sem protótipo (como vem de alguns parsers) continua valendo.
  const terr = Object.keys(st.owner).find((t) => st.owner[t] === cur);
  const a = Object.assign(Object.create(null), { type: 'place', terr, n: 1 });
  assert.equal(applyAction(st, cur, a).state.armies[terr], st.armies[terr] + 1);
});

test('item 10: limites por conexão (ritmo, tamanho, hello, vagas)', async () => {
  const net = memoryNetwork();
  const host = await createHost({
    name: 'Ana', transport: net, botDelay: 0, resume: false,
    limits: { msgsPerSec: 20, maxBytes: 8192, helloMs: 80, maxConns: 3 },
  });
  const id = PEER_PREFIX + host.code;

  // Enxurrada de mensagens: ignora e fecha.
  const flood = await net.raw(id);
  flood.c.send({ t: 'hello', name: 'F', token: 'ffffffffffff' });
  await tick(20);
  for (let i = 0; i < 150; i++) flood.c.send({ t: 'ping' });
  await tick(40);
  assert.ok(flood.c.closed, 'conexão inundando foi fechada');
  assert.ok(flood.got.filter((m) => m.t === 'pong').length <= 20, 'no máximo 20 respostas no segundo');

  // Mensagem grande demais: fecha.
  const big = await net.raw(id);
  big.c.send({ t: 'hello', name: 'B', token: 'gggggggggggg', pad: 'x'.repeat(9000) });
  await tick(30);
  assert.ok(big.c.closed, 'mensagem de mais de 8 KB fecha a conexão');
  assert.equal(big.got.filter((m) => m.t === 'welcome').length, 0);

  // Sem hello: fecha depois do prazo.
  const quiet = await net.raw(id);
  await tick(30);
  assert.ok(!quiet.c.closed);
  await tick(120);
  assert.ok(quiet.c.closed, 'conexão muda fechada após o prazo');

  // Vagas: 3 conexões simultâneas no máximo.
  const a = await net.raw(id);
  const b = await net.raw(id);
  const c = await net.raw(id);
  await tick(20);
  const d = await net.raw(id);
  await tick(20);
  assert.ok(d.got.some((m) => m.t === 'err' && /cheia/.test(m.msg)));
  await tick(320);
  assert.ok(d.c.closed);
  for (const x of [a, b, c]) x.c.close();
  host.leave();
});

test('item 8: depois de desistir (offline), reconnect() e pageshow reconectam', async () => {
  const et = new EventTarget();
  globalThis.addEventListener = et.addEventListener.bind(et);
  globalThis.removeEventListener = et.removeEventListener.bind(et);
  try {
    const net = memoryNetwork();
    const host = await createHost({ name: 'Ana', transport: net, botDelay: 0, resume: false });
    const id = PEER_PREFIX + host.code;
    const g = await joinRoom(host.code, { name: 'Beto', transport: net, reconnectWindowMs: 150 });
    assert.equal(g.status, 'online');

    net.drop(id);
    await waitFor(g, 'status', (s) => s === 'offline', 3000);
    net.restore(id);
    g.reconnect();
    await waitFor(g, 'status', (s) => s === 'online', 3000);
    assert.equal(g.me, 'p2');

    net.drop(id);
    await waitFor(g, 'status', (s) => s === 'offline', 3000);
    net.restore(id);
    const back = waitFor(g, 'status', (s) => s === 'online', 3000);
    et.dispatchEvent(new Event('pageshow'));
    await back;
    assert.equal(g.me, 'p2');
    assert.equal(host.lobby.players.length, 2);
    g.leave();
    host.leave();
  } finally {
    delete globalThis.addEventListener;
    delete globalThis.removeEventListener;
  }
});

test('extra: sala PeerJS tenta reabrir com espera crescente quando reconnect() falha', async () => {
  const peers = [];
  let reconnects = 0;
  class FakePeer {
    constructor(id) {
      this.id = id;
      this.handlers = {};
      this.open = false;
      this.disconnected = false;
      this.destroyed = false;
      peers.push(this);
      setImmediate(() => { this.open = true; this.emit('open', id); });
    }
    on(e, cb) { (this.handlers[e] ||= []).push(cb); }
    emit(e, ...a) { (this.handlers[e] || []).forEach((cb) => cb(...a)); }
    reconnect() {
      reconnects += 1;
      this.disconnected = false;
      setImmediate(() => {
        if (reconnects < 3) {
          // Como o PeerJS: id ainda preso no servidor -> erro e desconecta de novo.
          this.disconnected = true;
          this.emit('error', { type: 'unavailable-id' });
          this.emit('disconnected');
        } else {
          this.open = true;
          this.emit('open', this.id);
        }
      });
    }
    destroy() { this.destroyed = true; this.open = false; this.emit('close'); }
  }
  globalThis.Peer = FakePeer;
  try {
    const statuses = [];
    const t = createPeerTransport({ retryBaseMs: 10, retryMaxMs: 40 });
    const l = await t.listen('sala-x', { onConnection() {}, onStatus: (s) => statuses.push(s) });
    const p = peers[0];
    p.open = false;
    p.disconnected = true;
    p.emit('disconnected');
    await until(() => statuses.at(-1) === 'online' && reconnects === 3, 3000);
    assert.equal(reconnects, 3, 'tentou de novo depois das falhas');
    // Peer destruído de vez: cria outro com o mesmo id.
    p.destroy();
    await until(() => peers.length === 2 && statuses.at(-1) === 'online', 3000);
    assert.equal(peers[1].id, 'sala-x');
    l.close();
  } finally {
    delete globalThis.Peer;
  }
});

test('2ª revisão: quem saiu na tela final não entra na nova partida', async () => {
  const net = memoryNetwork();
  const host = await createHost({ name: 'Ana', transport: net, botDelay: 0, resume: false, limits: { msgsPerSec: Infinity } });
  const g1 = await joinRoom(host.code, { name: 'Beto', transport: net });
  host.start();
  await until(() => g1.state && g1.state.turn.phase === 'reinforce');
  const play = (s) => s.on('state', (st) => {
    if (st.turn.phase !== 'over' && st.players[st.turn.idx].id === s.me) {
      const a = botAction(st, s.me);
      if (a) setImmediate(() => s.send(a));
    }
  });
  play(host); play(g1);
  const over = waitFor(g1, 'state', (st) => st.turn.phase === 'over', 60000);
  // A ordem é sorteada: quem começa dá o primeiro lance.
  const first = host.state.players[host.state.turn.idx].id === host.me ? host : g1;
  first.send(botAction(first.state, first.me));
  await over;
  await tick(30);
  g1.leave();
  await tick(300);
  host.start();
  const p2 = host.state.players.find((p) => p.id === 'p2');
  assert.ok(p2.isBot, 'o computador assume quando sobraria só 1 jogador');
  host.leave();
});

test('2ª revisão: sair durante a reconexão não regrava a sala nem deixa fantasma', async () => {
  fakeStorage();
  try {
    const net = memoryNetwork();
    const slow = { ...net, connect: async (id) => { await tick(150); return net.connect(id); } };
    const host = await createHost({ name: 'Ana', transport: net, botDelay: 0, resume: false });
    const g = await joinRoom(host.code, { name: 'Beto', transport: slow });
    net.drop(`${PEER_PREFIX}${host.code}`);
    await until(() => g.status === 'reconectando');
    net.restore(`${PEER_PREFIX}${host.code}`);
    await tick(1050);
    g.leave();
    await tick(600);
    assert.equal(lastRoom(), null);
    assert.equal(host.lobby.players.length, 1);
    host.leave();
  } finally { delete globalThis.localStorage; }
});
