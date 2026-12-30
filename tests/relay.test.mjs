// Caminho reserva das salas: MQTT mínimo, canal cifrado e escolha entre conexão direta e reserva.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRelayTransport } from '../js/relay.js';
import { createRoomTransport, createHost, joinRoom, PEER_PREFIX } from '../js/net.js';

const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 4000) {
  const t0 = Date.now();
  while (!fn()) {
    if (Date.now() - t0 > ms) throw new Error('condição não atingida');
    await tick(5);
  }
}

// Servidor MQTT em memória que fala o protocolo de verdade, byte a byte.
function fakeBroker() {
  const socks = new Set();
  const log = [];
  let down = false;
  let dropNext = 0;
  let muted = false;
  let opened = 0;
  const td = new TextDecoder();
  const parts = (b) => {
    let len = 0; let mul = 1; let p = 1;
    for (;;) { const x = b[p]; p += 1; len += (x & 127) * mul; mul *= 128; if (!(x & 128)) break; }
    assert.equal(b.length, p + len, 'tamanho do pacote');
    return b.subarray(p);
  };
  class Socket {
    constructor(url, proto) {
      assert.equal(proto, 'mqtt');
      this.readyState = 0;
      this.topics = new Set();
      setImmediate(() => {
        if (down) { this.readyState = 3; this.onerror?.(); this.onclose?.(); return; }
        this.readyState = 1; socks.add(this); opened += 1; this.onopen?.();
      });
    }
    reply(bytes) {
      if (muted) return;
      // entrega picada, para testar a remontagem
      const b = Uint8Array.from(bytes);
      const cut = Math.min(3, b.length - 1);
      setImmediate(() => { if (this.readyState === 1) { this.onmessage({ data: b.slice(0, cut).buffer }); this.onmessage({ data: b.slice(cut).buffer }); } });
    }
    send(raw) {
      const b = Uint8Array.from(raw);
      const body = parts(b);
      const type = b[0] >> 4;
      if (type === 1) this.reply([0x20, 2, 0, 0]);
      else if (type === 8) { this.topics.add(td.decode(body.subarray(4, 4 + ((body[2] << 8) | body[3])))); this.reply([0x90, 3, body[0], body[1], 0]); }
      else if (type === 3) {
        const tl = (body[0] << 8) | body[1];
        const topic = td.decode(body.subarray(2, 2 + tl));
        log.push({ topic, text: td.decode(body.subarray(2 + tl)) });
        if (dropNext > 0) { dropNext -= 1; return; }
        for (const s of socks) if (s.topics.has(topic)) s.reply(b);
      } else if (type === 12) this.reply([0xd0, 0]);
    }
    close() { if (this.readyState === 3) return; this.readyState = 3; socks.delete(this); setImmediate(() => this.onclose?.()); }
  }
  return {
    Socket, log,
    setDown(v) { down = v; if (v) for (const s of [...socks]) s.close(); },
    dropNext(n) { dropNext = n; },
    mute(v) { muted = v; },
    opened: () => opened,
    inject(topic, text) {
      const [t, p] = [new TextEncoder().encode(topic), new TextEncoder().encode(text)];
      const len = 2 + t.length + p.length;
      const head = len < 128 ? [len] : [(len % 128) | 128, len >> 7];
      for (const s of socks) if (s.topics.has(topic)) s.reply([0x30, ...head, 0, t.length, ...t, ...p]);
    },
  };
}
const relayOn = (b, extra) => createRelayTransport({ brokers: [{ url: 'wss://x', user: 'u', pass: 'p' }], Socket: b.Socket, answerMs: 700, retryMs: 30, ...extra });
const noDirect = {
  listen: () => Promise.reject(Object.assign(new Error('sem servidor'), { code: 'network' })),
  connect: () => new Promise((_, r) => setTimeout(() => r(Object.assign(new Error('rede'), { code: 'network' })), 10)),
};

test('reserva: mensagens vão e voltam em ordem, cifradas, e fechar avisa o outro lado', async () => {
  const b = fakeBroker();
  let host = null;
  const got = [];
  const l = relayOn(b).listen('sala1', { onConnection: (c) => { host = c; c.onMessage((m) => { got.push(m); c.send({ eco: m }); }); } });
  await l.ready;
  const c = await relayOn(b).connect('sala1');
  const back = [];
  c.onMessage((m) => back.push(m));
  const big = 'ação '.repeat(6000);
  for (const m of [1, 'segredo-visivel', { big }]) c.send(m);
  await until(() => back.length === 3);
  assert.deepEqual(got, [1, 'segredo-visivel', { big }]);
  assert.deepEqual(back[2], { eco: { big } });
  assert.ok(!b.log.some((x) => /segredo-visivel|"m"|"eco"/.test(x.text)), 'nada legível no servidor');
  let closed = false;
  host.onClose(() => { closed = true; });
  c.close();
  await until(() => closed);
  l.close();
});

test('reserva: mensagem perdida ou quadro falso', async () => {
  const b = fakeBroker();
  let host = null;
  const got = [];
  const l = relayOn(b).listen('s', { onConnection: (c) => { host = c; c.onMessage((m) => got.push(m)); } });
  await l.ready;
  const c = await relayOn(b).connect('s');
  await until(() => host);
  const g = JSON.parse(b.log.find((x) => x.topic.endsWith('/h')).text).g;
  const spy = await relayOn(b).connect('s'); // outro convidado, com outra chave
  const mid = b.log.findLast((x) => x.topic.endsWith('/h') && JSON.parse(x.text).d);
  const forged = JSON.stringify({ ...JSON.parse(mid.text), g, n: 2 });
  const sock = new b.Socket('wss://x', 'mqtt');
  await tick(30);
  const topic = new TextEncoder().encode(mid.topic);
  const pay = new TextEncoder().encode(forged);
  const len = 2 + topic.length + pay.length;
  sock.send([0x30, (len % 128) | 128, len >> 7, 0, topic.length, ...topic, ...pay]);
  c.send('ok');
  await until(() => got.includes('ok'));
  let closed = false;
  c.onClose(() => { closed = true; });
  b.dropNext(1);
  c.send('some');
  await tick(30);
  c.send('depois');
  await until(() => closed);
  assert.deepEqual(got, ['ok']);
  spy.close();
  l.close();
});

test('reserva: sala que não existe e servidor fora do ar', async () => {
  const b = fakeBroker();
  await assert.rejects(relayOn(b).connect('nada'), (e) => e.code === 'peer-unavailable');
  b.setDown(true);
  await assert.rejects(relayOn(b).connect('nada'), (e) => e.code === 'network');
});

test('sem conexão direta, a sala abre, o convidado entra e joga pelo reserva', async () => {
  const b = fakeBroker();
  const mk = () => createRoomTransport({ p2p: noDirect, relay: relayOn(b), relayDelayMs: 20, p2pRetryMs: 1e6 });
  const host = await createHost({ name: 'Ana', transport: mk(), botDelay: 0, resume: false });
  const guest = await joinRoom(host.code, { name: 'Beto', transport: mk() });
  await until(() => host.lobby.players.length === 2);
  host.start();
  await until(() => guest.state && host.state);
  assert.deepEqual(guest.state.owner, host.state.owner);
  // servidor cai e volta: a sala se inscreve de novo e o convidado reentra no mesmo lugar
  b.setDown(true);
  await until(() => guest.status === 'reconectando');
  b.setDown(false);
  await until(() => guest.status === 'online' && host.lobby.players.length === 2 && host.lobby.players.every((p) => p.online), 9000);
  guest.leave();
  host.leave();
  await tick(400);
});

test('convidado espera a sala voltar, e cancelar interrompe a espera', async () => {
  const b = fakeBroker();
  const mk = () => createRoomTransport({ p2p: noDirect, relay: relayOn(b), relayDelayMs: 1, p2pRetryMs: 1e6 });
  let waits = 0;
  const p = joinRoom('ABCDE', { name: 'Beto', transport: mk(), waitMs: 15000, onWaiting: () => { waits += 1; } });
  await until(() => waits === 1);
  let hello = null;
  const l = relayOn(b).listen(`${PEER_PREFIX}ABCDE`, { onConnection: (c) => c.onMessage((m) => { if (m.t === 'hello') { hello = m; c.send({ t: 'welcome', playerId: 'p2' }); } }) });
  const s = await p;
  assert.equal(hello.name, 'Beto');
  s.leave();
  l.close();
  let stop = false;
  const q = joinRoom('WWWWW', { name: 'Beto', transport: mk(), waitMs: 15000, onWaiting: () => { stop = true; }, cancelled: () => stop });
  await assert.rejects(q);
});

test('servidor direto lento e código preso: a sala já aberta pelo reserva continua', async () => {
  const b = fakeBroker();
  const slow = { listen: () => new Promise((_, r) => setTimeout(() => r(Object.assign(new Error('em uso'), { code: 'unavailable-id' })), 150)) };
  const t = createRoomTransport({ p2p: slow, relay: relayOn(b), p2pWaitMs: 20, p2pRetryMs: 1e6 });
  let seen = 0;
  const l = await t.listen('s', { onConnection: () => { seen += 1; } });
  await tick(250);
  await relayOn(b).connect('s');
  await until(() => seen === 1);
  l.close();
});

test('servidor reserva mudo é percebido e a sala volta a responder', async () => {
  const b = fakeBroker();
  const l = relayOn(b, { pingMs: 30 }).listen('s', { onConnection() {} });
  await l.ready;
  const before = b.opened();
  b.mute(true);
  await tick(150);
  b.mute(false);
  await until(() => b.opened() > before);
  l.close();
});

test('repetir os quadros de um convidado não abre outra conexão', async () => {
  const b = fakeBroker();
  let opens = 0;
  const l = relayOn(b).listen('s', { onConnection: () => { opens += 1; } });
  await l.ready;
  const c = await relayOn(b).connect('s');
  await until(() => opens === 1);
  const frames = b.log.filter((x) => x.topic.endsWith('/h')).map((x) => x.text);
  c.close();
  await tick(60);
  for (const f of frames) b.inject(b.log.find((x) => x.topic.endsWith('/h')).topic, f);
  await tick(80);
  assert.equal(opens, 1);
  l.close();
});

test('partida retomada: ninguém entra antes de ela estar montada; cancelar não apaga o lugar', async () => {
  const mem = new Map();
  globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  const b = fakeBroker();
  const mk = () => createRoomTransport({ p2p: noDirect, relay: relayOn(b), relayDelayMs: 1, p2pRetryMs: 1e6 });
  const host = await createHost({ name: 'Ana', transport: mk(), botDelay: 0, resume: false });
  const guest = await joinRoom(host.code, { name: 'Beto', transport: mk() });
  await until(() => host.lobby.players.length === 2);
  host.start();
  await until(() => guest.state);
  guest.leave(); // partida em andamento: o lugar fica guardado
  const seat = mem.get('conquista-americas:guest');
  assert.ok(seat);
  let n = 0;
  await assert.rejects(joinRoom(host.code, { name: 'Beto', transport: mk(), cancelled: () => { n += 1; return true; } }));
  assert.equal(mem.get('conquista-americas:guest'), seat);
  // transporte que entrega um convidado antes de createHost terminar
  let closedEarly = false;
  const early = { listen: async (id, { onConnection }) => { onConnection({ send() {}, onMessage() {}, onClose() {}, close() { closedEarly = true; } }); return { close() {} }; } };
  const h2 = await createHost({ name: 'Ana', transport: early, botDelay: 0, resume: true });
  assert.ok(closedEarly && h2.state);
  h2.leave();
  host.leave();
  delete globalThis.localStorage;
  await tick(400);
});

test('conexão direta ganha quando funciona, e a do reserva não sobra', async () => {
  const b = fakeBroker();
  let spareUsed = 0;
  const relay = relayOn(b);
  const direct = { close() {}, send() {}, onMessage() {}, onClose() {} };
  const t = createRoomTransport({ p2p: { connect: () => Promise.resolve(direct) }, relay: { ...relay, connect: (...a) => { spareUsed += 1; return relay.connect(...a); } }, relayDelayMs: 20 });
  assert.equal(await t.connect('x'), direct);
  await tick(60);
  assert.equal(spareUsed, 0);
});
