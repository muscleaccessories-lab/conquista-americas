// A partida continua quando o dono da sala some ou sai, e a conversa da sala.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createHost, joinRoom, savedHostGame, lastRoom, cleanChat, packBackup, REACTIONS, CHAT_MAX, MAX_STATE_BYTES, PEER_PREFIX,
} from '../js/net.js';
import { createGame, botAction, STATE_VERSION } from '../js/engine.js';

const STORE_HOST = 'conquista-americas:host';
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what = 'condição', ms = 6000) {
  const t0 = Date.now();
  while (!fn()) {
    if (Date.now() - t0 > ms) throw new Error(`não aconteceu: ${what}`);
    await tick(5);
  }
}

// Um localStorage por aparelho: troca o global antes de cada passo daquele aparelho.
function device() {
  const mem = new Map();
  return {
    mem,
    use() {
      globalThis.localStorage = {
        getItem: (k) => (mem.has(k) ? mem.get(k) : null),
        setItem: (k, v) => mem.set(k, String(v)),
        removeItem: (k) => mem.delete(k),
      };
    },
  };
}

function memoryNetwork() {
  const listeners = new Map();
  const live = new Map();
  const net = {
    listeners,
    sent: [],
    // Cada aparelho tem o seu transporte; `off` corta esse aparelho da rede.
    transport() {
      const mine = { off: false };
      const own = new Set();
      return {
        mine,
        cut() { mine.off = true; for (const id of own) { listeners.delete(id); for (const c of live.get(id) || []) c(); live.delete(id); } },
        back() { mine.off = false; for (const [id, on] of mine.saved || []) if (!listeners.has(id)) listeners.set(id, on); },
        listen(id, { onConnection }) {
          if (mine.off) return Promise.reject(new Error('sem rede'));
          if (listeners.has(id)) return Promise.reject(Object.assign(new Error('em uso'), { code: 'unavailable-id' }));
          listeners.set(id, onConnection);
          own.add(id);
          (mine.saved ||= []).push([id, onConnection]);
          return Promise.resolve({ close() { if (listeners.get(id) === onConnection) listeners.delete(id); own.delete(id); mine.saved = mine.saved.filter(([x]) => x !== id); }, wake() {} });
        },
        connect(id) {
          const on = listeners.get(id);
          if (mine.off || !on) return Promise.reject(Object.assign(new Error('Sala não encontrada. Confira o código.'), { code: 'peer-unavailable' }));
          const a = { msg: [], close: [], closed: false };
          const b = { msg: [], close: [], closed: false };
          const closeBoth = () => { for (const s of [a, b]) if (!s.closed) { s.closed = true; s.close.forEach((cb) => cb()); } };
          const mk = (self, other) => ({
            send(m) { if (!self.closed) { net.sent.push(m); const c = structuredClone(m); setImmediate(() => !other.closed && other.msg.forEach((cb) => cb(c))); } },
            onMessage(cb) { self.msg.push(cb); },
            onClose(cb) { self.close.push(cb); },
            close() { setImmediate(closeBoth); },
          });
          if (!live.has(id)) live.set(id, new Set());
          live.get(id).add(closeBoth);
          setImmediate(() => on(mk(b, a)));
          return Promise.resolve(mk(a, b));
        },
      };
    },
  };
  return net;
}

const FAST = { takeoverMs: 40, hostOptions: { botDelay: 0, checkMovedMs: 30 } };

async function table(names = ['Beto', 'Caio']) {
  const net = memoryNetwork();
  const devs = [device(), ...names.map(device)];
  const ts = devs.map(() => net.transport());
  devs[0].use();
  const host = await createHost({ name: 'Ana', transport: ts[0], botDelay: 0, resume: false, checkMovedMs: 30 });
  const guests = [];
  for (let i = 0; i < names.length; i++) {
    devs[i + 1].use();
    guests.push(await joinRoom(host.code, { name: names[i], transport: ts[i + 1], ...FAST }));
  }
  await until(() => host.lobby.players.length === names.length + 1);
  devs[0].use();
  host.start();
  await until(() => guests.every((g) => g.state));
  await tick(30);
  return { net, devs, ts, host, guests };
}

const whole = (st) => JSON.stringify([st.owner, st.armies, st.turn.idx, st.turn.round, st.seq]);

test('dono some: o 1º reserva assume com a partida intacta, os outros o encontram e o dono volta como convidado', async () => {
  const { devs, ts, host, guests: [beto, caio] } = await table();
  // Algumas jogadas para sair do estado inicial.
  for (let i = 0; i < 6; i++) {
    const st = host.state;
    const cur = st.players[st.turn.idx].id;
    const s = [host, beto, caio].find((x) => x.me === cur);
    s.send(botAction(s.state, cur));
    await tick(15);
  }
  const before = whole(host.state);
  const mission = beto.state.players.find((p) => p.id === beto.me).mission;
  const caioMission = caio.state.players.find((p) => p.id === caio.me).mission;
  assert.equal(beto.canTakeOver, false, 'com a sala no ar ninguém assume');
  await assert.rejects(beto.takeOver(), /Não dá para assumir/);

  ts[0].cut();
  const offers = [];
  beto.on('takeover', (v) => offers.push(['beto', v]));
  caio.on('takeover', (v) => offers.push(['caio', v]));
  await until(() => offers.length, 'oferta de assumir');
  assert.deepEqual(offers[0], ['beto', true], 'a oferta aparece primeiro para um só');

  devs[1].use();
  const novo = await beto.takeOver();
  assert.equal(novo.isHost, true);
  assert.equal(novo.code, host.code, 'mesmo código');
  assert.equal(novo.me, beto.me);
  assert.equal(whole(novo.state), before, 'a partida continua de onde estava');
  assert.deepEqual(novo.state.players.find((p) => p.id === novo.me).mission, mission);
  assert.equal(novo.lobby.host, novo.me);
  assert.ok(savedHostGame(), 'a partida fica salva no aparelho novo');

  devs[2].use();
  await until(() => caio.status === 'online' && caio.lobby.host === novo.me, 'Caio achar a sala');
  assert.equal(caio.canTakeOver, false);
  assert.deepEqual(caio.state.players.find((p) => p.id === caio.me).mission, caioMission);

  // Ana volta: descobre que a sala mudou, para a partida velha e entra como convidada no mesmo lugar.
  devs[0].use();
  let moved = null;
  host.on('moved', (x) => { moved = x; });
  ts[0].back();
  await until(() => moved, 'Ana descobrir a mudança');
  assert.equal(savedHostGame(), null);
  assert.deepEqual(lastRoom(), { code: host.code, name: 'Ana' });
  const ana = await joinRoom(moved.code, { name: moved.name, transport: ts[0], ...FAST });
  assert.equal(ana.me, 'p1');
  await until(() => ana.state && novo.lobby.players.every((p) => p.online), 'todos de volta');
  assert.equal(whole(ana.state), whole(novo.state));

  // E a partida anda: joga quem for da vez.
  const all = [novo, ana, caio];
  const seq = novo.state.seq;
  const cur = novo.state.players[novo.state.turn.idx].id;
  const s = all.find((x) => x.me === cur);
  s.send(botAction(s.state, cur));
  await until(() => all.every((x) => x.state.seq === seq + 1), 'jogada chegar em todos');
  all.forEach((x) => x.leave());
});

test('dono sai pelo menu: a sala passa na hora, sem espera, e o lugar dele fica guardado', async () => {
  const { devs, ts, host, guests: [beto, caio] } = await table();
  assert.equal(host.heir, 'Beto');
  const got = new Promise((r) => { beto.on('inherit', r); });
  let kicked = 0;
  for (const g of [beto, caio]) g.on('kicked', () => { kicked++; });
  devs[0].use();
  host.leave();
  assert.deepEqual(lastRoom(), { code: host.code, name: 'Ana' });
  assert.deepEqual(await got, { from: 'Ana' });
  devs[1].use();
  const novo = await beto.takeOver();
  await until(() => caio.status === 'online' && caio.lobby.host === novo.me, 'Caio achar a sala');
  assert.equal(kicked, 0);
  assert.equal(novo.lobby.players.find((p) => p.id === 'p1').online, false);
  devs[0].use();
  const ana = await joinRoom(host.code, { name: 'Ana', transport: ts[0], ...FAST });
  assert.equal(ana.me, 'p1', 'volta ao mesmo lugar');
  // Segunda troca: o novo dono também pode sair, e a sala segue.
  const again = new Promise((r) => { ana.on('inherit', r); });
  await until(() => novo.heir === 'Ana');
  await tick(30);
  novo.leave();
  await again;
  const terceira = await ana.takeOver();
  await until(() => caio.lobby.host === 'p1' && caio.status === 'online', 'Caio na terceira sala');
  assert.equal(terceira.state.seq, caio.state.seq);
  [terceira, caio].forEach((x) => x.leave());
});

test('dono reabre a página depois que assumiram: a partida velha não volta a valer', async () => {
  const { devs, ts, host, guests: [beto] } = await table(['Beto']);
  const saved = devs[0].mem.get(STORE_HOST);
  ts[0].cut();
  await until(() => beto.canTakeOver);
  devs[1].use();
  const novo = await beto.takeOver();
  host.leave({ closeRoom: true });
  await tick(350);
  // Página recarregada: a partida salva é retomada e logo cede a vez à nova.
  devs[0].use();
  devs[0].mem.set(STORE_HOST, saved);
  const t = ts[0];
  t.mine.saved = [];
  t.back();
  const velho = await createHost({ transport: t, botDelay: 0, checkMovedMs: 30 });
  assert.equal(velho.code, novo.code);
  assert.ok(velho.state, 'retomou a partida salva');
  let mudou = false;
  velho.on('moved', () => { mudou = true; });
  await until(() => mudou, 'partida velha ceder');
  assert.equal(savedHostGame(), null);
  velho.leave();
  novo.leave({ closeRoom: true });
});

test('se o dono volta antes, a oferta some; e quem tenta assumir uma sala já assumida continua convidado', async () => {
  const { net, devs, ts, host, guests: [beto, caio] } = await table();
  ts[0].cut();
  await until(() => beto.canTakeOver);
  ts[0].back();
  await until(() => beto.status === 'online' && !beto.canTakeOver, 'Beto de volta');
  await assert.rejects(beto.takeOver());
  await until(() => caio.status === 'online');
  await tick(40);
  ts[0].cut();
  await until(() => beto.canTakeOver && caio.canTakeOver, 'as duas ofertas');
  // Alguém já está no endereço seguinte.
  net.listeners.set(`${PEER_PREFIX}${host.code}-1`, () => {});
  devs[1].use();
  await assert.rejects(beto.takeOver(), /já assumiu/);
  assert.equal(beto.isHost, false);
  net.listeners.delete(`${PEER_PREFIX}${host.code}-1`);
  await until(() => caio.canTakeOver);
  devs[2].use();
  const novo = await caio.takeOver();
  await until(() => beto.status === 'online' && beto.lobby.host === caio.me, 'Beto achar a sala');
  [novo, beto].forEach((x) => x.leave());
  host.leave({ closeRoom: true });
});

test('sem partida ou sem ninguém: sair fecha a sala; na sala de espera ninguém guarda cópia', async () => {
  const net = memoryNetwork();
  device().use();
  const host = await createHost({ name: 'Ana', transport: net.transport(), resume: false });
  const g = await joinRoom(host.code, { name: 'Beto', transport: net.transport(), ...FAST });
  assert.equal(host.heir, null);
  assert.ok(!net.sent.some((m) => m.t === 'backup'));
  const kicked = new Promise((r) => { g.on('kicked', r); });
  host.leave();
  assert.equal((await kicked).reason, 'closed');
});

test('a cópia só vai para dois reservas, cabe numa mensagem e não aparece no estado de ninguém', async () => {
  const { net, host, guests } = await table(['Beto', 'Caio', 'Davi']);
  await tick(20);
  const ranks = new Set(net.sent.filter((m) => m.t === 'backup').map((m) => m.rank));
  assert.deepEqual([...ranks].sort(), [0, 1]);
  assert.ok(net.sent.filter((m) => m.t !== 'backup').every((m) => !/"token":"(?!undefined)/.test(JSON.stringify(m.lobby || m.state || {}))));
  const full = createGame({ players: Array.from({ length: 6 }, (_, i) => ({ id: `p${i + 1}`, name: 'Ç'.repeat(24) })), mapId: 'mundo', seed: [1, 2, 3, 4] });
  full.log = Array.from({ length: 60 }, () => ({ t: 999, msg: 'Ç'.repeat(170) }));
  const msg = packBackup({ v: STATE_VERSION, code: 'ABCDE', epoch: 0, me: 'p1', players: full.players.map((p) => ({ id: p.id, name: p.name, token: 'x'.repeat(28) })), full }, 0);
  assert.ok(Buffer.byteLength(JSON.stringify(msg)) <= MAX_STATE_BYTES);
  assert.equal(full.log.length, 60, 'não mexe no original');
  guests.forEach((g) => g.leave());
  host.leave();
});

test('conversa: chega a todos com autor certo, limpa o texto, limita o ritmo e quem volta recebe o que perdeu', async () => {
  const { ts, devs, host, guests: [beto, caio] } = await table();
  const errs = [];
  beto.on('error', (m) => errs.push(m));
  host.chat('  Oi,   gente\n\u202Etchau\u0007 ');
  beto.react('😂');
  beto.chat('<b>boa</b>');
  assert.equal(beto.chat('   '), false, 'vazio nem sai');
  beto.react('💣');
  await until(() => caio.messages.length === 3);
  await tick(20);
  const seen = (s) => s.messages.map((m) => [m.who, m.text || m.react]);
  assert.deepEqual(seen(caio), [['p1', 'Oi, gente tchau'], ['p2', '😂'], ['p2', '<b>boa</b>']]);
  assert.deepEqual(seen(host), seen(caio));
  for (let i = 0; i < 8; i++) beto.chat(`linha ${i}`);
  await until(() => errs.length);
  assert.match(errs[0], /Calma/);
  assert.ok(host.messages.length < 10);
  caio.leave();
  devs[2].use();
  const de_volta = await joinRoom(host.code, { name: 'Caio', transport: ts[2], ...FAST });
  await until(() => de_volta.messages.length === host.messages.length, 'mensagens antigas');
  assert.ok(REACTIONS.length >= 6);
  [de_volta, beto].forEach((x) => x.leave());
  host.leave({ closeRoom: true });
});

test('cleanChat: corta no limite sem partir emoji e recusa o que não é texto', () => {
  assert.equal([...cleanChat('😀'.repeat(300))].length, CHAT_MAX);
  for (const bad of [null, 5, {}, ['a'], '', ' \n ', '\u200b']) assert.equal(cleanChat(bad), null);
});
