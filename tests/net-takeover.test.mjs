// A partida continua quando o dono da sala some ou sai, e a conversa da sala.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createHost, joinRoom, savedHostGame, lastRoom, cleanChat, packBackup, REACTIONS, CHAT_MAX, MAX_STATE_BYTES, PEER_PREFIX,
} from '../js/net.js';
import { createGame, botAction, STATE_VERSION } from '../js/engine.js';

const STORE_HOST = 'conquista-americas:host';
const STORE_GUEST = 'conquista-americas:guest';
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what = 'condição', ms = 15000) {
  const t0 = Date.now();
  while (!fn()) {
    if (Date.now() - t0 > ms) throw new Error(`não aconteceu: ${what}`);
    await tick(5);
  }
}

// Um localStorage por aparelho: troca o global antes de cada passo daquele aparelho.
function device() {
  const mem = new Map();
  const hist = []; // tudo que já foi gravado: os aparelhos do teste dividem o mesmo global
  return {
    mem,
    hist,
    use() {
      globalThis.localStorage = {
        getItem: (k) => (mem.has(k) ? mem.get(k) : null),
        setItem: (k, v) => { mem.set(k, String(v)); hist.push([k, String(v)]); },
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
    byMe: new Map(), // sessão -> { close, mute } da última conexão do aparelho dela
    closeOne: (s) => net.byMe.get(s).close(),
    mute: (s) => { net.byMe.get(s).muted = true; },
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
            send(m) { if (!self.closed && !self.muted) { net.sent.push(m); const c = structuredClone(m); setImmediate(() => !other.closed && !other.muted && other.msg.forEach((cb) => cb(c))); } },
            onMessage(cb) { self.msg.push(cb); },
            onClose(cb) { self.close.push(cb); },
            close() { setImmediate(closeBoth); },
          });
          if (!live.has(id)) live.set(id, new Set());
          live.get(id).add(closeBoth);
          setImmediate(() => on(mk(b, a)));
          mine.last = { close: closeBoth, get muted() { return a.muted; }, set muted(v) { a.muted = v; } };
          return Promise.resolve(mk(a, b));
        },
      };
    },
  };
  return net;
}

const FAST = { takeoverMs: 40, probeMs: 300, hostOptions: { botDelay: 0, checkMovedMs: 30 } };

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
    net.byMe.set(guests[i], ts[i + 1].mine.last);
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
  assert.deepEqual(await got, { from: 'Ana' });
  const seat = () => devs[0].hist.find(([k, v]) => k === STORE_GUEST && JSON.parse(v).name === 'Ana');
  await until(seat, 'lugar guardado');
  assert.equal(JSON.parse(seat()[1]).code, host.code);
  await until(() => !savedHostGame());
  devs[1].use();
  const novo = await beto.takeOver();
  await until(() => caio.status === 'online' && caio.lobby.host === novo.me, 'Caio achar a sala');
  assert.equal(kicked, 0);
  assert.equal(novo.lobby.players.find((p) => p.id === 'p1').online, false);
  devs[0].use();
  devs[0].mem.set(...seat());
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

// ---------- achados da revisão independente ----------

test('quem caiu foi o convidado: com a sala no ar ele volta para ela em vez de assumir', async () => {
  const { net, ts, host, guests: [beto, caio] } = await table();
  const real = ts[1].connect;
  let blocked = true;
  // A rede de Beto só diz que não achou a sala; Ana e Caio seguem jogando.
  ts[1].connect = (id) => (blocked ? Promise.reject(Object.assign(new Error('Sala não encontrada.'), { code: 'peer-unavailable' })) : real(id));
  net.closeOne(beto);
  await until(() => beto.canTakeOver, 'oferta (a rede de Beto está cega)');
  blocked = false;
  await assert.rejects(beto.takeOver(), /A sala voltou/);
  assert.equal(beto.isHost, false);
  await until(() => beto.status === 'online', 'Beto de volta à sala de Ana');
  assert.equal(beto.lobby.host, 'p1');
  assert.ok(!net.listeners.has(`${PEER_PREFIX}${host.code}-1`), 'nenhuma sala paralela');
  [beto, caio].forEach((x) => x.leave());
  host.leave({ closeRoom: true });
});

test('uma falha só não basta para oferecer, e dormir zera a conta', async () => {
  const { ts, host, guests: [beto, caio] } = await table();
  ts[0].cut();
  await tick(400);
  assert.equal(beto.canTakeOver, false, 'ainda não houve duas buscas');
  ts[0].back();
  await until(() => beto.status === 'online');
  [beto, caio].forEach((x) => x.leave());
  host.leave({ closeRoom: true });
});

test('duas salas da mesma partida: vale a mais adiantada, seja qual for a época', async () => {
  const { devs, ts, host, guests: [beto, caio] } = await table();
  // Na vez de Ana, Beto assume com ela isolada; Ana segue jogando a vez dela e fica à frente.
  for (let i = 0; i < 60 && host.state.players[host.state.turn.idx].id !== 'p1'; i++) {
    const st = host.state;
    const cur = st.players[st.turn.idx].id;
    const s = [beto, caio].find((x) => x.me === cur);
    s.send(botAction(s.state, cur));
    await until(() => host.state.seq > st.seq);
    await tick(10);
  }
  ts[0].cut();
  await until(() => beto.canTakeOver);
  devs[1].use();
  const novo = await beto.takeOver();
  await until(() => caio.status === 'online' && caio.lobby.host === novo.me);
  let cedeu = null;
  novo.on('moved', (x) => { cedeu = x; });
  let anaCedeu = false;
  host.on('moved', () => { anaCedeu = true; });
  devs[0].use();
  host.send(botAction(host.state, 'p1'));
  assert.ok(host.state.seq > novo.state.seq);
  ts[0].back();
  await until(() => cedeu || anaCedeu, 'uma das salas ceder');
  assert.equal(anaCedeu, false, 'a partida mais adiantada fica');
  await until(() => caio.status === 'online' && caio.lobby.host === 'p1', 'Caio de volta à sala de Ana');
  assert.equal(caio.state.seq, host.state.seq);
  caio.leave();
  host.leave({ closeRoom: true });
});

test('lugar passado ao computador: quem volta é avisado e não recebe a oferta de assumir', async () => {
  const { net, host, guests: [beto, caio] } = await table();
  net.closeOne(beto);
  host.removePlayer(beto.me);
  const msg = await new Promise((r) => { beto.on('error', r); });
  assert.match(msg, /já começou|disponível/);
  await tick(200);
  assert.equal(beto.canTakeOver, false);
  await assert.rejects(beto.takeOver());
  caio.leave();
  host.leave({ closeRoom: true });
});

test('sala que trocou de dono várias vezes ainda é encontrada por quem ficou fora', async () => {
  const { net, devs, ts, host, guests: [beto, caio] } = await table();
  devs[2].use();
  caio.leave(); // guarda o lugar na época 0
  await until(() => host.lobby.players.some((p) => !p.online));
  let [dono, outro, dDono, dOutro] = [host, beto, devs[0], devs[1]];
  let [tDono, tOutro] = [ts[0], ts[1]];
  for (let i = 0; i < 4; i++) {
    const got = new Promise((r) => { outro.on('inherit', r); });
    await until(() => dono.heir);
    await tick(20);
    dDono.use();
    dono.leave();
    await got;
    await tick(40);
    dOutro.use();
    const novo = await outro.takeOver();
    await tick(350);
    dDono.use();
    const volta = await joinRoom(host.code, { name: 'x', transport: tDono, ...FAST, waitMs: 5000 });
    [dono, outro, dDono, dOutro, tDono, tOutro] = [novo, volta, dOutro, dDono, tOutro, tDono];
    await until(() => outro.state);
  }
  assert.ok(net.listeners.has(`${PEER_PREFIX}${host.code}-4`));
  devs[2].use();
  const de_volta = await joinRoom(host.code, { name: 'Caio', transport: ts[2], ...FAST, waitMs: 20000 });
  assert.equal(de_volta.me, 'p3');
  [de_volta, outro].forEach((x) => x.leave());
  dono.leave({ closeRoom: true });
});

test('dono recarrega a página: as mensagens novas dele chegam', async () => {
  const { devs, ts, host, guests: [beto, caio] } = await table();
  for (let i = 0; i < 3; i++) host.chat(`antes ${i}`);
  await until(() => beto.messages.length === 3);
  const saved = devs[0].mem.get(STORE_HOST);
  ts[0].cut();
  ts[0].mine.saved = [];
  ts[0].back();
  devs[0].use();
  devs[0].mem.set(STORE_HOST, saved);
  const de_novo = await createHost({ transport: ts[0], botDelay: 0, checkMovedMs: 1e6 });
  await until(() => beto.status === 'online' && caio.status === 'online');
  de_novo.chat('depois');
  await until(() => beto.messages.some((m) => m.text === 'depois'), 'mensagem nova');
  [beto, caio].forEach((x) => x.leave());
  de_novo.leave({ closeRoom: true });
  host.leave({ closeRoom: true });
});

test('sair com o herdeiro mudo: tenta o próximo; sem ninguém, a partida fica salva com o dono', async () => {
  const { net, devs, host, guests: [beto, caio] } = await table();
  net.mute(beto);
  const got = new Promise((r) => { caio.on('inherit', r); });
  devs[0].use();
  host.leave();
  await got;
  await until(() => !savedHostGame(), 'entrega confirmada');
  devs[2].use();
  const novo = await caio.takeOver();
  assert.equal(novo.isHost, true);
  beto.leave();
  novo.leave({ closeRoom: true });

  const m = await table(['Beto']);
  m.net.mute(m.guests[0]);
  m.devs[0].use();
  m.host.leave();
  await tick(2900);
  assert.ok(savedHostGame(), 'a partida não se perde');
  m.guests[0].leave();
});

test('sala falsa no endereço seguinte não recebe tokens nem derruba a verdadeira', async () => {
  const { net, ts, host, guests: [beto, caio] } = await table();
  const got = [];
  net.listeners.set(`${PEER_PREFIX}${host.code}-1`, (c) => {
    c.onMessage((m) => { got.push(m); if (m.t === 'who') c.send({ t: 'here', epoch: 1, seq: 1e9, gid: 'x', n: 'abc', h: 'f'.repeat(64) }); });
  });
  let moved = false;
  host.on('moved', () => { moved = true; });
  ts[0].cut();
  await tick(1500);
  ts[0].back();
  await until(() => beto.status === 'online' && caio.status === 'online', 'todos de volta à sala de verdade');
  await tick(300);
  assert.equal(moved, false);
  assert.ok(got.length > 0 && got.every((m) => m.t === 'who' && !('token' in m)), JSON.stringify(got));
  [beto, caio].forEach((x) => x.leave());
  host.leave({ closeRoom: true });
});

// ---------- segunda revisão ----------

test('a sala que volta a um endereço anterior é achada por quem estava dormindo', async () => {
  const { devs, ts, host, guests: [beto, caio] } = await table();
  for (let i = 0; i < 60 && host.state.players[host.state.turn.idx].id !== 'p1'; i++) {
    const st = host.state;
    const cur = st.players[st.turn.idx].id;
    [beto, caio].find((x) => x.me === cur).send(botAction([beto, caio].find((x) => x.me === cur).state, cur));
    await until(() => host.state.seq > st.seq);
    await tick(10);
  }
  ts[0].cut();
  await until(() => beto.canTakeOver);
  devs[1].use();
  const novo = await beto.takeOver();
  await until(() => caio.status === 'online' && caio.lobby.host === novo.me);
  ts[2].cut(); // Caio dorme na época 1
  let cedeu = false;
  novo.on('moved', () => { cedeu = true; });
  host.send(botAction(host.state, 'p1'));
  ts[0].back();
  await until(() => cedeu, 'Beto ceder para Ana, que está à frente');
  ts[2].back();
  await until(() => caio.status === 'online' && caio.lobby.host === 'p1', 'Caio achar a sala no endereço anterior');
  assert.equal(caio.state.seq, host.state.seq);
  caio.leave();
  host.leave({ closeRoom: true });
});

test('reserva com cópia atrasada não leva a partida para trás: quem viu mais recusa e assume', async () => {
  const { net, devs, ts, host, guests: [beto, caio] } = await table();
  ts[1].cut();
  net.closeOne(beto);
  await tick(30);
  const seq0 = beto.state.seq;
  // Ana passa a vez de quem for até a partida andar para Ana e Caio.
  for (let i = 0; i < 6 && host.state.seq < seq0 + 2; i++) {
    const st = host.state;
    const cur = st.players[st.turn.idx].id;
    const s = [host, caio].find((x) => x.me === cur);
    if (!s) break;
    s.send(botAction(s.state, cur));
    await until(() => host.state.seq > st.seq);
  }
  if (host.state.seq === seq0) { [beto, caio].forEach((x) => x.leave()); host.leave({ closeRoom: true }); return; } // a vez era de Beto
  await until(() => caio.state.seq === host.state.seq);
  const best = caio.state.seq;
  ts[0].cut();
  await tick(30);
  ts[1].back();
  await until(() => beto.canTakeOver, 'Beto recebe a oferta');
  devs[1].use();
  const atras = await beto.takeOver();
  assert.equal(atras.state.seq, seq0);
  let cedeu = false;
  atras.on('moved', () => { cedeu = true; });
  await until(() => caio.canTakeOver, 'Caio não entra na sala atrasada');
  assert.equal(caio.state.seq, best);
  devs[2].use();
  const certa = await caio.takeOver();
  assert.equal(certa.state.seq, best);
  await until(() => cedeu, 'a sala atrasada ceder');
  certa.leave({ closeRoom: true });
  host.leave({ closeRoom: true });
});

test('com a oferta na tela a busca continua, mas com pausa, depois da janela de reconexão', async () => {
  const net = memoryNetwork();
  const [da, db] = [device(), device()];
  const [ta, tb] = [net.transport(), net.transport()];
  da.use();
  const host = await createHost({ name: 'Ana', transport: ta, botDelay: 0, resume: false });
  db.use();
  const beto = await joinRoom(host.code, { name: 'Beto', transport: tb, ...FAST, reconnectWindowMs: 1500 });
  da.use();
  host.start();
  await until(() => beto.state);
  await tick(30);
  ta.cut();
  await until(() => beto.canTakeOver);
  await tick(1600);
  let calls = 0;
  const real = tb.connect;
  tb.connect = (id) => { calls += 1; return real(id); };
  await tick(2500);
  assert.ok(calls <= 8, `${calls} conexões em 2,5 s`);
  beto.leave();
  host.leave({ closeRoom: true });
});

test('sala falsa no endereço atual não faz ninguém perder o lugar', async () => {
  const { net, ts, host, guests: [beto, caio] } = await table();
  ts[0].cut();
  net.listeners.set(`${PEER_PREFIX}${host.code}`, (c) => {
    c.onMessage((m) => { if (m.t === 'who') c.send({ t: 'here', epoch: 0, seq: 5, gid: null, n: 'abc', h: null }); else if (m.t === 'hello') c.send({ t: 'welcome', playerId: 'p9', epoch: 0 }); });
  });
  await new Promise((r) => { beto.on('error', r); });
  assert.equal(beto.me, 'p2');
  assert.notEqual(beto.status, 'online');
  net.listeners.delete(`${PEER_PREFIX}${host.code}`);
  ts[0].back();
  beto.reconnect();
  await until(() => beto.status === 'online' && beto.lobby.host === 'p1', 'Beto de volta ao próprio lugar');
  assert.equal(beto.me, 'p2');
  [beto, caio].forEach((x) => x.leave());
  host.leave({ closeRoom: true });
});

test('entrega da sala: o salvo deixa de valer na hora e não atropela uma sala criada em seguida', async () => {
  const { net, devs, host, guests: [beto] } = await table(['Beto']);
  net.mute(beto);
  devs[0].use();
  const done = host.leave();
  assert.equal(savedHostGame(), null, 'a tela inicial não oferece a sala como dono durante a entrega');
  assert.equal(lastRoom().code, host.code);
  const outra = await createHost({ name: 'Ana', transport: net.transport(), resume: false });
  await done;
  assert.equal(savedHostGame().code, outra.code, 'a sala nova continua salva');
  beto.leave();
  outra.leave();
});

// ---------- terceira conferência ----------

test('quem dormiu durante a revanche entra nela, e não ressuscita a partida anterior', async () => {
  const { net, devs, ts, host, guests: [beto, caio] } = await table();
  const salvo = JSON.parse(devs[0].hist.filter(([k]) => k === STORE_HOST).at(-1)[1]);
  assert.match(salvo.gid, /^1-/);
  ts[0].cut();
  await until(() => beto.canTakeOver);
  devs[1].use();
  await beto.takeOver();
  await until(() => caio.status === 'online');
  await tick(50);
  ts[2].cut(); // Caio dorme na época 1
  await tick(30);
  ts[1].cut();
  net.listeners.clear();
  device().use();
  let cedeu = false;
  const revanche = await createHost({
    name: 'Ana', transport: net.transport(), botDelay: 0, checkMovedMs: 30, takeover: { ...salvo, epoch: 0, gid: '2-revanche', full: { ...salvo.full, seq: 0 } },
  });
  revanche.on('moved', () => { cedeu = true; });
  ts[2].back();
  await until(() => caio.status === 'online' && caio.lobby.host === 'p1', 'Caio entrar na revanche');
  await tick(300);
  assert.equal(cedeu, false);
  assert.equal(caio.status, 'online');
  caio.leave();
  host.leave({ closeRoom: true });
  revanche.leave({ closeRoom: true });
});

test('lugar trocado: procura nos vizinhos antes de entrar como gente nova', async () => {
  const net = memoryNetwork();
  const [da, db] = [device(), device()];
  da.use();
  const host = await createHost({ name: 'Ana', transport: net.transport(), botDelay: 0, resume: false });
  db.use();
  localStorage.setItem(STORE_GUEST, JSON.stringify({ code: host.code, name: 'Beto', pid: 'p7', token: 'x'.repeat(24), epoch: 0 }));
  const beto = await joinRoom(host.code, { name: 'Beto', transport: net.transport(), ...FAST });
  assert.equal(beto.status, 'online');
  assert.notEqual(beto.me, 'p7');
  beto.leave();
  host.leave();
});

test('reabrir a sala como dono apaga o lugar de convidado que sobrou da entrega sem resposta', async () => {
  const { net, devs, host, guests: [beto] } = await table(['Beto']);
  net.mute(beto);
  devs[0].use();
  await host.leave();
  assert.ok(savedHostGame());
  const de = await createHost({ name: 'Ana', transport: net.transport(), resume: true });
  assert.equal(de.code, host.code);
  await de.leave({ closeRoom: true });
  assert.equal(lastRoom(), null);
  beto.leave();
});

test('assumir que falha depois da janela de reconexão não desiste da sala', async () => {
  const net = memoryNetwork();
  const [da, db] = [device(), device()];
  const [ta, tb] = [net.transport(), net.transport()];
  da.use();
  const host = await createHost({ name: 'Ana', transport: ta, botDelay: 0, resume: false });
  db.use();
  const beto = await joinRoom(host.code, { name: 'Beto', transport: tb, ...FAST, reconnectWindowMs: 8200 });
  da.use();
  host.start();
  await until(() => beto.state);
  await tick(30);
  ta.cut();
  await until(() => beto.canTakeOver);
  await tick(8400); // a janela precisa passar da maior pausa entre buscas (8 s)
  tb.mine.off = true; // sem rede bem na hora de assumir
  await assert.rejects(beto.takeOver());
  tb.mine.off = false;
  ta.back();
  await until(() => beto.status === 'online', 'Beto voltar sozinho');
  beto.leave();
  host.leave({ closeRoom: true });
});

test('truques: só o dono da sala usa, nada disso vai pela rede e quem assume não os herda', async () => {
  const { net, ts, host, guests: [beto, caio] } = await table();
  assert.equal(beto.trick, undefined);
  assert.equal(beto.tricks, undefined);
  const before = net.sent.length;
  assert.equal(host.trick({ kind: 'luck', on: true }), true);
  assert.equal(host.trick({ kind: 'bad', target: beto.me, on: true }), true);
  assert.equal(host.trick({ kind: 'half', target: caio.me, on: true }), true);
  assert.equal(host.tricks.others.find((p) => p.id === beto.me).bad, true);
  host.trick({ kind: 'joker' }); // este aparece: a mão do dono cresce para todos
  await until(() => beto.state.players.find((p) => p.id === host.me).cards.length === 1);
  const errs = [];
  beto.on('error', (m) => errs.push(m));
  beto.send({ type: 'trick', kind: 'gift' });
  await until(() => errs.length);
  for (let i = 0; i < 4; i++) { // o jogo segue normalmente
    const st = host.state;
    const cur = st.players[st.turn.idx].id;
    const s = [host, beto, caio].find((x) => x.me === cur);
    s.send(botAction(s.state, cur));
    await tick(15);
  }
  const sent = JSON.stringify(net.sent.slice(before).filter((m) => m.t !== 'act'));
  assert.ok(!/"(tricks|luck|half|gift)"/.test(sent), 'nada dos truques sai do aparelho do dono');
  ts[0].cut();
  await until(() => beto.canTakeOver || caio.canTakeOver, 'oferta de assumir');
  const s2 = await (beto.canTakeOver ? beto : caio).takeOver();
  assert.equal(s2.tricks.luck, false);
  assert.ok(s2.tricks.others.every((p) => !p.bad && !p.half));
  s2.leave({ closeRoom: true });
  beto.leave(); caio.leave();
});
