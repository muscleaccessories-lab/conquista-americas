// Testes do modo local e da sala com transporte em memória (node --test).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLocal, createHost, joinRoom, normalizeCode, randomCode } from '../js/net.js';

function waitFor(session, pred, ms = 20000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { off(); reject(new Error('tempo esgotado')); }, ms);
    const off = session.on('state', (st, ev) => {
      if (pred(st, ev)) { clearTimeout(timer); off(); resolve(st); }
    });
  });
}

test('createLocal: só bots jogam até o fim', async () => {
  for (const mode of ['objetivos', 'dominacao']) {
    const s = createLocal({ names: [], bots: 4, mode, seed: 123, botDelay: 0 });
    assert.equal(s.me, null);
    assert.equal(s.state.players.length, 4);
    const end = await waitFor(s, (st) => st.turn.phase === 'over');
    assert.ok(end.winner);
    assert.ok(end.players.every((p) => p.mission !== null || mode === 'dominacao'), 'fim revela objetivos');
    s.leave();
  }
});

test('createLocal: humano contra bots, humano joga pelo send', async () => {
  const s = createLocal({ names: ['Ana'], bots: 2, mode: 'objetivos', seed: 5, botDelay: 0 });
  const errors = [];
  s.on('error', (m) => errors.push(m));
  assert.equal(s.viewer, 'p1');
  for (const p of s.state.players) {
    if (p.id === 'p1') assert.ok(p.mission, 'vejo meu objetivo');
    else assert.equal(p.mission, null, 'não vejo o do bot');
  }
  // erro vira evento, não exceção
  assert.equal(s.send({ type: 'attack', from: 'x', to: 'y' }), false);
  assert.ok(errors.length === 1);

  // O humano joga como um bot simples até o fim (usa a própria IA do engine).
  const { botAction, applyAction } = await import('../js/engine.js');
  void applyAction;
  let turns = 0;
  await new Promise((resolve) => {
    const step = () => {
      const st = s.state;
      if (st.turn.phase === 'over') return resolve();
      if (st.players[st.turn.idx].id === 'p1') {
        // estado redigido para mim tem o que o bot precisa (minhas cartas e objetivo)
        const a = botAction(st, 'p1');
        turns++;
        s.send(a);
      }
    };
    s.on('state', () => setImmediate(step));
    step();
  });
  assert.equal(s.state.turn.phase, 'over');
  assert.ok(turns > 0);
  s.leave();
});

test('createLocal: valida número de jogadores', () => {
  assert.throws(() => createLocal({ names: ['A'], bots: 0 }), /2 a 6/);
  assert.throws(() => createLocal({ names: ['A', 'B'], bots: 5 }), /2 a 6/);
});

test('códigos de sala: 5 letras sem ambíguas', () => {
  for (let i = 0; i < 200; i++) assert.match(randomCode(), /^[A-HJ-NP-Z]{5}$/);
  assert.equal(normalizeCode(' abcde '), 'ABCDE');
  assert.equal(normalizeCode('https://x/index.html#sala-QWERT'), 'QWERT');
  assert.equal(normalizeCode('ABCD1'), null);
  assert.equal(normalizeCode('ABIDE'), null);
});

// ---------- transporte em memória (simula PeerJS) ----------
function memoryNetwork() {
  const listeners = new Map();
  function pair() {
    const a = { msg: [], close: [], closed: false };
    const b = { msg: [], close: [], closed: false };
    const mk = (self, other) => ({
      send(m) { if (!self.closed) { const c = structuredClone(m); setImmediate(() => !other.closed && other.msg.forEach((cb) => cb(c))); } },
      onMessage(cb) { self.msg.push(cb); },
      onClose(cb) { self.close.push(cb); },
      close() {
        for (const s of [self, other]) if (!s.closed) { s.closed = true; s.close.forEach((cb) => cb()); }
      },
    });
    return [mk(a, b), mk(b, a)];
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
      const [guestSide, hostSide] = pair();
      setImmediate(() => on(hostSide));
      return Promise.resolve(guestSide);
    },
  };
}

test('sala: anfitrião + convidado + bot jogam até o fim com estado redigido', async () => {
  const net = memoryNetwork();
  // O convidado deste teste joga sem pausa (centenas de ações por segundo): sem limite de ritmo.
  const host = await createHost({ name: 'Ana', transport: net, botDelay: 0, resume: false, limits: { msgsPerSec: Infinity } });
  assert.match(host.code, /^[A-HJ-NP-Z]{5}$/);
  const guest = await joinRoom(host.code.toLowerCase(), { name: 'Beto', transport: net });
  assert.equal(guest.me, 'p2');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(host.lobby.players.length, 2);
  assert.equal(guest.lobby.players.length, 2);
  host.addBot();
  host.setMode('dominacao');
  const guestErrors = [];
  guest.on('error', (m) => guestErrors.push(m));
  guest.start();
  assert.ok(guestErrors.some((m) => /anfitrião/.test(m)));

  const { botAction } = await import('../js/engine.js');
  const play = (sess) => sess.on('state', (st) => setImmediate(() => {
    if (st.turn.phase !== 'over' && st.players[st.turn.idx].id === sess.me) sess.send(botAction(st, sess.me));
  }));
  play(host);
  play(guest);
  const seen = [];
  guest.on('state', (st) => seen.push(st));
  host.start();
  assert.ok(host.state);
  const end = await waitFor(host, (st) => st.turn.phase === 'over', 60000);
  assert.ok(end.winner);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(guest.state.turn.phase, 'over');
  // Durante a partida, o convidado nunca viu as cartas dos outros.
  for (const st of seen.filter((x) => x.turn.phase !== 'over')) {
    for (const p of st.players) if (p.id !== 'p2') assert.ok(p.cards.every((c) => c === null));
    assert.deepEqual([st.rng, st.seed, st.deck, st.discard], [0, 0, [], []]);
  }
  guest.leave();
  host.leave();
});

test('sala: convidado reconecta com o mesmo token e recupera o lugar', async () => {
  const mem = new Map();
  globalThis.localStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };
  try {
    const net = memoryNetwork();
    const host = await createHost({ name: 'Ana', transport: net, botDelay: 0, resume: false });
    const g1 = await joinRoom(host.code, { name: 'Beto', transport: net });
    assert.equal(g1.me, 'p2');
    const g1Errors = [];
    g1.on('error', (m) => g1Errors.push(m));
    // Simula a aba do convidado recarregando: nova sessão, mesmo localStorage.
    const g2 = await joinRoom(host.code, { name: 'Beto', transport: net });
    assert.equal(g2.me, 'p2');
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(host.lobby.players.length, 2);
    assert.ok(g1Errors.some((m) => /outra aba/.test(m)), 'aba antiga é avisada');
    assert.equal(g1.status, 'offline');
    assert.ok(host.lobby.players[1].online);
    // Depois de começar, estranho não entra.
    host.start();
    mem.delete('conquista-americas:guest');
    await assert.rejects(joinRoom(host.code, { name: 'Caio', transport: net }), /já começou/);
    // Anfitrião recarrega: retoma a mesma sala e a partida salva.
    const seq = host.state.seq;
    // (não chama host.leave antes, pois isso apagaria a partida salva)
    const host2 = await createHost({ name: 'Ana', transport: memoryNetwork(), botDelay: 0 });
    assert.equal(host2.code, host.code);
    assert.equal(host2.state.seq, seq);
    host2.leave();
    host.leave();
    g1.leave();
    g2.leave();
  } finally {
    delete globalThis.localStorage;
  }
});
