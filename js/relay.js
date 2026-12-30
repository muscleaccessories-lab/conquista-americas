// Conquista — caminho reserva das salas, para quando os aparelhos não se enxergam direto
// (4G, redes de empresa, roteadores fechados). As mensagens passam por servidores públicos de
// MQTT via WebSocket. O conteúdo vai cifrado (ECDH P-256, HKDF, AES-GCM, chave nova por conexão):
// quem só observa o servidor vê bytes embaralhados. As chaves não são autenticadas, então isso não
// protege de um operador que se intrometa ativamente; para um jogo entre amigos, é o suficiente.
// Mesma interface do transporte PeerJS em net.js: listen(id, …) e connect(id).

// O anfitrião escuta em todos; o convidado fica com o primeiro que responder.
export const BROKERS = [
  { url: 'wss://public.cloud.shiftr.io/mqtt', user: 'public', pass: 'public' },
  { url: 'wss://broker.emqx.io:8084/mqtt' },
  { url: 'wss://broker.hivemq.com:8884/mqtt' },
];
const ROOT = 'conquista-am';
const OPEN_MS = 8000;
const KEEPALIVE_S = 30;
const MAX_GUESTS = 60; // apresentações em aberto por servidor
const MAX_FRAME = 200_000;

const enc = new TextEncoder();
const dec = new TextDecoder();
const randomId = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');

function toB64(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// ---------- MQTT 3.1.1 mínimo (QoS 0) ----------

function packet(type, ...parts) {
  const len = parts.reduce((s, p) => s + p.length, 0);
  const head = [type];
  let n = len;
  do {
    const b = n % 128;
    n = Math.floor(n / 128);
    head.push(n ? b | 128 : b);
  } while (n);
  const out = new Uint8Array(head.length + len);
  out.set(head);
  let at = head.length;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
const str = (s) => {
  const b = enc.encode(s);
  return Uint8Array.of(b.length >> 8, b.length & 255, ...b);
};

// Abre a conexão já inscrita em `topic`. Devolve { send(topic, texto), close() }.
export function mqttOpen({ url, user, pass }, topic, { onMessage, onClose }, { Socket = globalThis.WebSocket, timeoutMs = OPEN_MS, pingMs = (KEEPALIVE_S * 1000) / 2 } = {}) {
  return new Promise((resolve, reject) => {
    let ws;
    try { ws = new Socket(url, 'mqtt'); } catch (e) { reject(e); return; }
    ws.binaryType = 'arraybuffer';
    let ready = false;
    let closed = false;
    let ping = null;
    let quiet = 0; // batidas seguidas sem ouvir nada do servidor
    let pending = new Uint8Array(0);
    const end = () => {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      clearInterval(ping);
      try { ws.close(); } catch { /* já fechada */ }
      if (ready) onClose(); else reject(new Error('Servidor reserva fora do ar.'));
    };
    const timer = setTimeout(end, timeoutMs);
    const put = (bytes) => { try { if (!closed && ws.readyState === 1) ws.send(bytes); } catch { end(); } };
    const handle = (type, body) => {
      if (type >> 4 === 2) { // CONNACK
        if (body[1] !== 0) { end(); return; }
        put(packet(0x82, Uint8Array.of(0, 1), str(topic), Uint8Array.of(0)));
      } else if (type >> 4 === 9) { // SUBACK
        if (body[2] === 0x80) { end(); return; }
        if (ready) return;
        ready = true;
        clearTimeout(timer);
        ping = setInterval(() => {
          if (quiet >= 2) { end(); return; } // conexão morta que o navegador não percebeu
          quiet += 1;
          put(packet(0xc0));
        }, pingMs);
        if (ping.unref) ping.unref();
        resolve({
          send: (to, text) => put(packet(0x30, str(to), enc.encode(text))),
          close: () => { if (!closed) { put(packet(0xe0)); end(); } },
        });
      } else if (type >> 4 === 3) { // PUBLISH
        const tl = (body[0] << 8) | body[1];
        const skip = 2 + tl + (type & 6 ? 2 : 0);
        onMessage(dec.decode(body.subarray(skip)));
      }
    };
    ws.onopen = () => {
      const flags = 0x02 | (user ? 0x80 : 0) | (pass ? 0x40 : 0);
      put(packet(0x10, str('MQTT'), Uint8Array.of(4, flags, 0, KEEPALIVE_S), str(`cq${randomId().slice(0, 18)}`), ...(user ? [str(user)] : []), ...(pass ? [str(pass)] : [])));
    };
    ws.onmessage = (e) => {
      quiet = 0;
      const chunk = new Uint8Array(e.data);
      const buf = new Uint8Array(pending.length + chunk.length);
      buf.set(pending);
      buf.set(chunk, pending.length);
      let at = 0;
      while (at < buf.length) {
        let len = 0;
        let mul = 1;
        let p = at + 1;
        let done = false;
        while (p < buf.length && p < at + 5) {
          const b = buf[p];
          p += 1;
          len += (b & 127) * mul;
          mul *= 128;
          if (!(b & 128)) { done = true; break; }
        }
        if (len > MAX_FRAME) { end(); return; }
        if (!done || p + len > buf.length) break;
        handle(buf[at], buf.subarray(p, p + len));
        at = p + len;
      }
      pending = buf.slice(at);
    };
    ws.onclose = end;
    ws.onerror = end;
  });
}

// ---------- canal cifrado ----------

const newKeys = () => crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
const exportPub = async (keys) => toB64(await crypto.subtle.exportKey('raw', keys.publicKey));
// `salt` é sorteado pelo anfitrião a cada canal: repetir quadros antigos nunca reabre a mesma chave.
async function sharedKey(keys, pub, salt, info) {
  const other = await crypto.subtle.importKey('raw', fromB64(pub), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: other }, keys.privateKey, 256);
  const base = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: fromB64(salt), info: enc.encode(info) }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
// O código da sala não aparece no servidor, só um resumo dele.
async function roomTopic(id) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(id)));
  return `${ROOT}/${[...h.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}
const iv = (dir, n) => {
  const b = new Uint8Array(12);
  b[0] = dir;
  new DataView(b.buffer).setUint32(8, n);
  return b;
};

// Conexão sobre o canal. As mensagens são numeradas: se faltar uma, a conexão cai e o convidado
// entra de novo (recebendo o estado inteiro), em vez de seguir com um estado furado.
function channel({ key, room, dir, sendRaw, onOpen, onEnd }) {
  const msgCbs = [];
  const closeCbs = [];
  let closed = false;
  let sent = 0;
  let got = 0;
  let outQ = Promise.resolve();
  let inQ = Promise.resolve();
  const extra = enc.encode(room);
  const push = (body) => {
    outQ = outQ.then(async () => {
      sent += 1;
      const n = sent;
      const d = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv(dir, n), additionalData: extra }, key, enc.encode(JSON.stringify(body)));
      sendRaw({ n, d: toB64(d) });
    }).catch(() => {});
    return outQ;
  };
  const finish = () => {
    if (closed) return;
    closed = true;
    closeCbs.forEach((cb) => cb());
  };
  const conn = {
    send(msg) { if (!closed) push({ m: msg }); },
    onMessage(cb) { msgCbs.push(cb); },
    onClose(cb) { closeCbs.push(cb); },
    close() { if (closed) return; push({ x: 1 }).then(onEnd); finish(); },
  };
  return {
    conn,
    hello: () => push({ o: 1 }),
    drop: () => { finish(); onEnd(); },
    receive({ n, d }) {
      inQ = inQ.then(async () => {
        if (closed || !Number.isInteger(n) || n <= got || typeof d !== 'string') return;
        const body = JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv(1 - dir, n), additionalData: extra }, key, fromB64(d))));
        if (closed) return;
        if (n !== got + 1) { conn.close(); return; }
        got = n;
        if (body.x) { finish(); onEnd(); } else if (body.o) onOpen(conn);
        else if ('m' in body) msgCbs.forEach((cb) => cb(body.m));
      }).catch(() => {}); // quadro falso ou estragado: ignora
    },
  };
}

const parse = (text) => {
  try { const v = JSON.parse(text); return v && typeof v === 'object' ? v : null; } catch { return null; }
};

export function createRelayTransport({ brokers = BROKERS, Socket = globalThis.WebSocket, answerMs = 8000, retryMs = 2000, pingMs } = {}) {
  const usable = typeof Socket === 'function' && !!(globalThis.crypto && globalThis.crypto.subtle);

  return {
    usable,
    // Volta na hora; `ready` resolve quando o primeiro servidor aceitar.
    listen(id, { onConnection, onStatus = () => {} }) {
      let room = null;
      const up = new Set();
      let closed = false;
      let markReady;
      const ready = new Promise((r) => { markReady = r; });
      const keysP = usable ? newKeys().then(async (keys) => { room = await roomTopic(id); return { keys, pub: await exportPub(keys) }; }) : null;

      const links = (usable ? brokers : []).map((broker) => {
        const guests = new Map(); // g -> { k, chan, at, open }
        let link = null;
        let timer = null;
        let tries = 0;
        let run = 0; // descarta respostas de tentativas antigas

        async function onMessage(text) {
          const f = parse(text);
          if (!f || typeof f.g !== 'string' || !/^[0-9a-f]{24}$/.test(f.g)) return;
          let guest = guests.get(f.g);
          if (typeof f.k === 'string') {
            const { keys, pub } = await keysP;
            guest = guests.get(f.g);
            if (!guest) {
              const now = Date.now();
              for (const [g, x] of guests) if (!x.open && now - x.at > 20_000) guests.delete(g);
              if (guests.size >= MAX_GUESTS) return;
              guest = { k: f.k, s: toB64(crypto.getRandomValues(new Uint8Array(16))), chan: null, at: now, open: false };
              guests.set(f.g, guest);
              try {
                const key = await sharedKey(keys, f.k, guest.s, `${room}/${f.g}`);
                const mine = guest;
                guest.chan = channel({
                  key, room, dir: 1,
                  sendRaw: (x) => { if (link) link.send(`${room}/${f.g}`, JSON.stringify(x)); },
                  onOpen: (conn) => { if (!mine.open && !closed) { mine.open = true; onConnection(conn); } },
                  onEnd: () => { if (guests.get(f.g) === mine) guests.delete(f.g); },
                });
              } catch { guests.delete(f.g); return; }
            }
            if (guest.k === f.k && guest.chan && link) link.send(`${room}/${f.g}`, JSON.stringify({ k: pub, s: guest.s }));
          } else if (guest && guest.chan) guest.chan.receive(f);
        }

        function open() {
          clearTimeout(timer);
          run += 1;
          const mine = run;
          const again = () => {
            if (closed || mine !== run) return;
            link = null;
            up.delete(broker);
            if (!up.size) onStatus('reconectando');
            timer = setTimeout(open, Math.min(retryMs * 2 ** tries, 30_000));
            tries += 1;
          };
          keysP.then(() => mqttOpen(broker, `${room}/h`, { onMessage, onClose: again }, { Socket, pingMs })).then((l) => {
            if (closed || mine !== run) { l.close(); return; }
            link = l;
            tries = 0;
            up.add(broker);
            onStatus('online');
            markReady();
          }, again);
        }
        open();
        return {
          // Página voltou do segundo plano: a conexão antiga pode estar morta sem avisar.
          wake() { const old = link; link = null; tries = 0; open(); if (old) old.close(); },
          close() { run += 1; clearTimeout(timer); if (link) link.close(); link = null; },
        };
      });
      return {
        ready,
        wake: () => { if (!closed) links.forEach((l) => l.wake()); },
        close: () => { closed = true; links.forEach((l) => l.close()); },
      };
    },

    async connect(id, { cancelled = () => false } = {}) {
      if (!usable) throw Object.assign(new Error('Não foi possível conectar. Verifique a internet.'), { code: 'network' });
      const room = await roomTopic(id);
      const keys = await newKeys();
      const pub = await exportPub(keys);
      const g = randomId();
      const links = new Set();
      return new Promise((resolve, reject) => {
        let done = false;
        let reached = false;
        let failed = 0;
        const stop = () => { done = true; clearTimeout(limit); clearInterval(knock); };
        const fail = () => {
          if (done) return;
          stop();
          links.forEach((l) => l.close());
          reject(Object.assign(new Error(reached ? 'Sala não encontrada. Confira o código.' : 'Não foi possível conectar. Verifique a internet.'), { code: reached ? 'peer-unavailable' : 'network' }));
        };
        const limit = setTimeout(fail, answerMs);
        const hi = JSON.stringify({ g, k: pub });
        const knock = setInterval(() => { if (cancelled()) fail(); else links.forEach((l) => l.send(`${room}/h`, hi)); }, 1500);
        for (const broker of brokers) {
          let link = null;
          let chan = null;
          mqttOpen(broker, `${room}/${g}`, {
            onClose() { links.delete(link); if (chan) chan.drop(); },
            async onMessage(text) {
              const f = parse(text);
              if (!f) return;
              if (chan) { if (!f.k) chan.receive(f); return; }
              if (done || typeof f.k !== 'string' || typeof f.s !== 'string') return;
              stop(); // o primeiro servidor a responder fica; os outros fecham
              links.forEach((l) => { if (l !== link) l.close(); });
              try {
                const key = await sharedKey(keys, f.k, f.s, `${room}/${g}`);
                if (!links.has(link)) throw Object.assign(new Error('A conexão caiu antes de entrar na sala.'), { code: 'network' });
                chan = channel({ key, room, dir: 0, sendRaw: (x) => link.send(`${room}/h`, JSON.stringify({ g, ...x })), onOpen() {}, onEnd: () => link.close() });
                chan.hello();
                resolve(chan.conn);
              } catch (e) { link.close(); reject(e); }
            },
          }, { Socket, timeoutMs: answerMs, pingMs }).then((l) => {
            if (done) { l.close(); return; }
            link = l;
            reached = true;
            links.add(l);
            l.send(`${room}/h`, hi);
          }, () => { failed += 1; if (failed === brokers.length) fail(); });
        }
      });
    },
  };
}
