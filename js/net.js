// Conquista das Américas — salas multiplayer (PeerJS) e modo local.
// O anfitrião é a autoridade: valida cada ação com o engine e envia a cada
// jogador o estado já redigido para ele. O modo local usa o mesmo engine, sem rede.

import { createGame, applyAction, redactFor, botAction } from './engine.js';

export const PEER_PREFIX = 'conquista-americas-v1-';
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // sem I e O (e sem dígitos)
const MAX_PLAYERS = 6;
const BOT_DELAY = 700;
const OFFLINE_SKIP_MS = 60_000;
const PING_MS = 4_000;
const SILENCE_MS = 15_000;
const STORE_HOST = 'conquista-americas:host';
const STORE_GUEST = 'conquista-americas:guest';
const SAVE_MAX_AGE = 24 * 60 * 60 * 1000;

// ---------- utilidades ----------

const store = {
  get(key) {
    try {
      const raw = globalThis.localStorage && globalThis.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  },
  set(key, value) {
    try { globalThis.localStorage && globalThis.localStorage.setItem(key, JSON.stringify(value)); } catch { /* sem espaço ou modo privado */ }
  },
  remove(key) {
    try { globalThis.localStorage && globalThis.localStorage.removeItem(key); } catch { /* ignora */ }
  },
};

function randomUint32() {
  if (globalThis.crypto && globalThis.crypto.getRandomValues) {
    return globalThis.crypto.getRandomValues(new Uint32Array(1))[0];
  }
  return Math.floor(Math.random() * 2 ** 32) >>> 0;
}

function randomToken() {
  return Array.from({ length: 4 }, () => randomUint32().toString(36)).join('');
}

export function randomCode() {
  let s = '';
  for (let i = 0; i < 5; i++) s += CODE_ALPHABET[randomUint32() % CODE_ALPHABET.length];
  return s;
}

export function normalizeCode(code) {
  const c = String(code || '').trim().toUpperCase().replace(/^.*SALA-/, '');
  return /^[A-HJ-NP-Z]{5}$/.test(c) ? c : null;
}

function cleanName(name, fallback) {
  const n = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 24);
  return n || fallback;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function createEmitter() {
  const map = new Map();
  return {
    on(evt, cb) {
      if (!map.has(evt)) map.set(evt, new Set());
      map.get(evt).add(cb);
      return () => map.get(evt).delete(cb);
    },
    emit(evt, ...args) {
      for (const cb of map.get(evt) || []) {
        try { cb(...args); } catch (e) { console.error(e); }
      }
    },
  };
}

// Partida salva pelo anfitrião (para a tela inicial oferecer "voltar à partida").
export function savedHostGame() {
  const s = store.get(STORE_HOST);
  if (!s || !s.code || Date.now() - (s.savedAt || 0) > SAVE_MAX_AGE) return null;
  if (s.full && s.full.turn.phase === 'over') return null;
  return { code: s.code, started: !!s.full, players: s.players.map(({ id, name, isBot }) => ({ id, name, isBot })) };
}

export function clearSavedHostGame() {
  store.remove(STORE_HOST);
}

// Última sala em que este aparelho entrou como convidado.
export function lastRoom() {
  const s = store.get(STORE_GUEST);
  return s && s.code ? { code: s.code, name: s.name } : null;
}

// ---------- transporte PeerJS (trocável) ----------
// Interface do transporte:
//   listen(id, { onConnection(conn), onStatus(status) }) -> Promise<{ close() }>
//     (rejeita com err.code === 'unavailable-id' se o id já estiver em uso)
//   connect(id) -> Promise<conn>
//   conn = { send(msg), onMessage(cb), onClose(cb), close() }

function wrapPeerConn(c, onClosed) {
  const msgCbs = [];
  const closeCbs = [];
  let closed = false;
  const fireClose = () => {
    if (closed) return;
    closed = true;
    closeCbs.forEach((cb) => cb());
    if (onClosed) onClosed();
  };
  c.on('data', (d) => msgCbs.forEach((cb) => cb(d)));
  c.on('close', fireClose);
  c.on('error', fireClose);
  return {
    send(msg) { if (!closed) { try { c.send(msg); } catch { fireClose(); } } },
    onMessage(cb) { msgCbs.push(cb); },
    onClose(cb) { closeCbs.push(cb); },
    close() { try { c.close(); } catch { /* já fechada */ } fireClose(); },
  };
}

export function createPeerTransport() {
  const Peer = globalThis.Peer;
  if (typeof Peer !== 'function') {
    throw new Error('A biblioteca de conexão (PeerJS) não carregou. Verifique a internet e recarregue a página.');
  }
  return {
    listen(id, { onConnection, onStatus = () => {} }) {
      return new Promise((resolve, reject) => {
        const peer = new Peer(id, { debug: 1 });
        let opened = false;
        let closed = false;
        peer.on('open', () => {
          onStatus('online');
          if (opened) return;
          opened = true;
          resolve({ close() { closed = true; peer.destroy(); } });
        });
        peer.on('connection', (c) => {
          c.on('open', () => onConnection(wrapPeerConn(c)));
        });
        peer.on('disconnected', () => {
          if (closed) return;
          onStatus('reconectando');
          setTimeout(() => { if (!closed && !peer.destroyed) peer.reconnect(); }, 2000);
        });
        peer.on('error', (err) => {
          if (!opened) {
            const e = new Error(err.type === 'unavailable-id' ? 'Código de sala em uso.' : 'Não foi possível conectar ao servidor de salas.');
            e.code = err.type;
            peer.destroy();
            reject(e);
          } else if (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error') {
            onStatus('reconectando');
          }
        });
      });
    },
    connect(id) {
      return new Promise((resolve, reject) => {
        const peer = new Peer({ debug: 1 });
        let done = false;
        const finish = (fn, v) => { if (!done) { done = true; clearTimeout(timer); fn(v); } };
        const timer = setTimeout(() => {
          peer.destroy();
          finish(reject, new Error('A sala não respondeu. Confira o código e a internet.'));
        }, 15000);
        peer.on('open', () => {
          const c = peer.connect(id, { reliable: true, serialization: 'json' });
          c.on('open', () => finish(resolve, wrapPeerConn(c, () => peer.destroy())));
        });
        peer.on('error', (err) => {
          peer.destroy();
          finish(reject, new Error(err.type === 'peer-unavailable'
            ? 'Sala não encontrada. Confira o código.'
            : 'Não foi possível conectar. Verifique a internet.'));
        });
      });
    },
  };
}

// ---------- partida rodando (anfitrião e modo local) ----------
// Guarda o estado completo, aplica ações, agenda os bots e avisa quem ouve.

function createRunner({ full, botDelay, onChange }) {
  let botTimer = null;
  let stopped = false;
  const runner = {
    get full() { return full; },
    set full(v) { full = v; },
    apply(pid, action) {
      const r = applyAction(full, pid, action); // lança Error em ação ilegal
      full = r.state;
      onChange(r.events);
      runner.scheduleBot();
    },
    scheduleBot() {
      if (stopped || botTimer || !full || full.turn.phase === 'over') return;
      const cur = full.players[full.turn.idx];
      if (!cur.isBot) return;
      botTimer = setTimeout(() => {
        botTimer = null;
        if (stopped || full.turn.phase === 'over' || full.players[full.turn.idx].id !== cur.id) return;
        try {
          runner.apply(cur.id, botAction(full, cur.id) || { type: 'endTurn', force: true });
        } catch {
          // Nunca deixa a partida travar por causa de um bot.
          try { runner.apply(cur.id, { type: 'endTurn', force: true }); } catch (e) { console.error(e); }
        }
      }, botDelay);
    },
    stop() {
      stopped = true;
      clearTimeout(botTimer);
      botTimer = null;
    },
  };
  return runner;
}

// ---------- anfitrião ----------

export async function createHost({ name, resume = true, transport, botDelay = BOT_DELAY } = {}) {
  const t = transport || createPeerTransport();
  const ev = createEmitter();
  const saved = resume ? store.get(STORE_HOST) : null;
  const canResume = saved && saved.code && Date.now() - (saved.savedAt || 0) < SAVE_MAX_AGE
    && !(saved.full && saved.full.turn.phase === 'over');

  let code;
  let players;
  let mode = 'objetivos';
  let nextId = 2;
  let runner = null;
  const conns = new Set(); // { conn, pid, lastSeen }
  let session = null;
  let status = 'conectando';
  function setStatus(s) {
    status = s;
    if (!session) return;
    session.status = s;
    ev.emit('status', s);
  }

  if (canResume) {
    ({ code, players, mode, nextId } = saved);
    players.forEach((p) => { if (p.id !== 'p1' && !p.isBot) { p.online = false; p.offlineSince = Date.now(); } });
  } else {
    store.remove(STORE_HOST);
    players = [{ id: 'p1', name: cleanName(name, 'Anfitrião'), isBot: false, online: true, offlineSince: null, token: null }];
  }
  const me = 'p1';

  // Abre a sala. Retomando: insiste no mesmo código (o servidor pode demorar a liberar).
  let listener = null;
  const attempts = canResume ? 10 : 5;
  for (let i = 0; i < attempts && !listener; i++) {
    if (!canResume) code = randomCode();
    try {
      listener = await t.listen(PEER_PREFIX + code, { onConnection, onStatus: (s) => setStatus(s) });
    } catch (e) {
      if (e.code !== 'unavailable-id' || i === attempts - 1) {
        throw new Error(canResume && e.code === 'unavailable-id'
          ? 'Não foi possível reabrir a sala agora. Tente de novo em alguns segundos.'
          : e.message);
      }
      if (canResume) await sleep(3000);
    }
  }
  status = 'online';

  const publicLobby = () => ({
    players: players.map(({ id, name: n, isBot, online, offlineSince }) => ({ id, name: n, isBot, online, offlineSince })),
    mode,
  });

  function save() {
    store.set(STORE_HOST, { code, players, mode, nextId, full: runner ? runner.full : null, savedAt: Date.now() });
  }

  function broadcastLobby() {
    session.lobby = publicLobby();
    for (const c of conns) c.conn.send({ t: 'lobby', lobby: session.lobby });
    ev.emit('lobby', session.lobby);
    save();
  }

  function broadcastState(events = []) {
    const full = runner.full;
    for (const c of conns) if (c.pid) c.conn.send({ t: 'state', state: redactFor(full, c.pid), events });
    session.state = redactFor(full, me);
    ev.emit('state', session.state, events);
    save();
  }

  function startRunner(full) {
    runner = createRunner({ full, botDelay, onChange: broadcastState });
  }

  function onConnection(conn) {
    const entry = { conn, pid: null, lastSeen: Date.now() };
    conns.add(entry);
    conn.onClose(() => {
      conns.delete(entry);
      const p = players.find((x) => x.id === entry.pid);
      // Só marca offline se não houver outra conexão ativa do mesmo jogador.
      if (p && ![...conns].some((c) => c.pid === p.id)) {
        p.online = false;
        p.offlineSince = Date.now();
        broadcastLobby();
      }
    });
    conn.onMessage((msg) => {
      entry.lastSeen = Date.now();
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 'ping') conn.send({ t: 'pong' });
      else if (msg.t === 'hello') onHello(entry, msg);
      else if (msg.t === 'act') onAct(entry, msg.action);
    });
  }

  function onHello(entry, msg) {
    const token = typeof msg.token === 'string' && msg.token.length >= 8 ? msg.token : null;
    let p = token && players.find((x) => x.token === token);
    if (p) {
      // Reconexão: fecha conexões antigas do mesmo jogador.
      for (const c of conns) {
        if (c !== entry && c.pid === p.id) {
          c.pid = null;
          c.conn.send({ t: 'kick', msg: 'Você entrou na sala por outra aba ou aparelho.' });
          const old = c.conn;
          setTimeout(() => old.close(), 300);
        }
      }
    } else {
      const reject = runner ? 'A partida já começou.' : players.length >= MAX_PLAYERS ? 'A sala está cheia.' : null;
      if (reject) {
        entry.conn.send({ t: 'err', msg: reject });
        setTimeout(() => entry.conn.close(), 300);
        return;
      }
      p = { id: `p${nextId++}`, name: cleanName(msg.name, `Jogador ${players.length + 1}`), isBot: false, token, online: true, offlineSince: null };
      players.push(p);
    }
    p.online = true;
    p.offlineSince = null;
    entry.pid = p.id;
    entry.conn.send({ t: 'welcome', playerId: p.id });
    broadcastLobby();
    if (runner) entry.conn.send({ t: 'state', state: redactFor(runner.full, p.id), events: [] });
  }

  function onAct(entry, action) {
    if (!entry.pid) return;
    if (!runner) { entry.conn.send({ t: 'err', msg: 'A partida ainda não começou.' }); return; }
    try {
      runner.apply(entry.pid, action);
    } catch (e) {
      entry.conn.send({ t: 'err', msg: e.message });
    }
  }

  // Batimento: detecta convidados que sumiram (ex.: Safari em segundo plano).
  const heartbeat = setInterval(() => {
    const now = Date.now();
    for (const c of conns) {
      if (now - c.lastSeen > SILENCE_MS) c.conn.close();
      else c.conn.send({ t: 'ping' });
    }
  }, PING_MS);
  if (heartbeat.unref) heartbeat.unref();

  const hostOnly = (fn) => (...args) => {
    try { return fn(...args); } catch (e) { ev.emit('error', e.message); return false; }
  };

  session = {
    code,
    isHost: true,
    me,
    lobby: publicLobby(),
    state: null,
    status,
    inviteHash: `#sala-${code}`,
    on: ev.on,
    send: hostOnly((action) => {
      if (!runner) throw new Error('A partida ainda não começou.');
      runner.apply(me, action);
      return true;
    }),
    setMode: hostOnly((m) => {
      if (runner) throw new Error('A partida já começou.');
      if (m !== 'objetivos' && m !== 'dominacao') throw new Error('Modo de jogo inválido.');
      mode = m;
      broadcastLobby();
      return true;
    }),
    addBot: hostOnly(() => {
      if (runner) throw new Error('A partida já começou.');
      if (players.length >= MAX_PLAYERS) throw new Error('A sala está cheia (máximo de 6).');
      const n = players.filter((p) => p.isBot).length + 1;
      players.push({ id: `p${nextId++}`, name: `Computador ${n}`, isBot: true, token: null, online: true, offlineSince: null });
      broadcastLobby();
      return true;
    }),
    // Antes de começar: tira da sala. Depois: o computador assume o lugar do jogador.
    removePlayer: hostOnly((id) => {
      if (id === me) throw new Error('O anfitrião não pode sair da própria sala.');
      const p = players.find((x) => x.id === id);
      if (!p) throw new Error('Jogador não encontrado.');
      for (const c of conns) {
        if (c.pid === id) {
          c.conn.send({ t: 'kick', msg: runner ? 'O anfitrião passou seu lugar para o computador.' : 'Você foi removido da sala.' });
          c.pid = null;
          const conn = c.conn;
          setTimeout(() => conn.close(), 300);
        }
      }
      if (!runner) {
        players = players.filter((x) => x.id !== id);
      } else {
        p.isBot = true;
        p.token = null;
        p.online = true;
        p.offlineSince = null;
        const full = structuredClone(runner.full);
        const sp = full.players.find((x) => x.id === id);
        if (sp) sp.isBot = true;
        runner.full = full;
        broadcastState([]);
        runner.scheduleBot();
      }
      broadcastLobby();
      return true;
    }),
    start: hostOnly(() => {
      if (runner) throw new Error('A partida já começou.');
      if (players.length < 2) throw new Error('São precisos pelo menos 2 jogadores.');
      startRunner(createGame({
        players: players.map(({ id, name: n, isBot }) => ({ id, name: n, isBot })),
        mode,
        seed: randomUint32(),
      }));
      broadcastLobby();
      broadcastState([]);
      runner.scheduleBot();
      return true;
    }),
    // Passa a vez do jogador da vez se ele estiver offline há mais de 60 s.
    skipOffline: hostOnly(() => {
      if (!runner || runner.full.turn.phase === 'over') throw new Error('Não há partida em andamento.');
      const cur = runner.full.players[runner.full.turn.idx];
      const p = players.find((x) => x.id === cur.id);
      if (!p || p.isBot || p.online || !p.offlineSince || Date.now() - p.offlineSince < OFFLINE_SKIP_MS) {
        throw new Error('Só dá para passar a vez de quem está offline há mais de 1 minuto.');
      }
      runner.apply(cur.id, { type: 'endTurn', force: true });
      return true;
    }),
    leave() {
      clearInterval(heartbeat);
      if (runner) runner.stop();
      for (const c of conns) c.conn.close();
      conns.clear();
      if (listener) listener.close();
      store.remove(STORE_HOST);
      setStatus('offline');
    },
  };

  if (canResume && saved.full) {
    startRunner(saved.full);
    session.state = redactFor(saved.full, me);
    runner.scheduleBot();
  }
  save();
  return session;
}

// ---------- convidado ----------

export async function joinRoom(rawCode, { name, transport } = {}) {
  const code = normalizeCode(rawCode);
  if (!code) throw new Error('Código inválido. São 5 letras.');
  const t = transport || createPeerTransport();
  const ev = createEmitter();

  const savedGuest = store.get(STORE_GUEST);
  const token = savedGuest && savedGuest.code === code && savedGuest.token ? savedGuest.token : randomToken();
  const myName = cleanName(name, savedGuest && savedGuest.name) || 'Jogador';
  store.set(STORE_GUEST, { code, name: myName, token });

  let conn = null;
  let left = false;
  let lastMsg = Date.now();
  let reconnecting = false;
  let kicked = false;

  const session = {
    code,
    isHost: false,
    me: null,
    lobby: { players: [], mode: 'objetivos' },
    state: null,
    status: 'conectando',
    inviteHash: `#sala-${code}`,
    on: ev.on,
    send(action) {
      if (!conn) { ev.emit('error', 'Sem conexão com o anfitrião. Tentando reconectar…'); return false; }
      conn.send({ t: 'act', action });
      return true;
    },
    setMode: () => hostOnlyError(),
    addBot: () => hostOnlyError(),
    removePlayer: () => hostOnlyError(),
    start: () => hostOnlyError(),
    skipOffline: () => hostOnlyError(),
    reconnect: () => { if (!conn && !left) { kicked = false; reconnectLoop(); } },
    leave() {
      left = true;
      clearInterval(watchdog);
      if (globalThis.document) globalThis.document.removeEventListener('visibilitychange', onVisible);
      if (conn) conn.close();
      store.remove(STORE_GUEST);
      setStatus('offline');
    },
  };

  function hostOnlyError() {
    ev.emit('error', 'Só o anfitrião pode fazer isso.');
    return false;
  }

  function setStatus(s) {
    session.status = s;
    ev.emit('status', s);
  }

  // Conecta e faz o "hello"; resolve quando chega o welcome.
  async function connectOnce() {
    const c = await t.connect(PEER_PREFIX + code);
    return new Promise((resolve, reject) => {
      let welcomed = false;
      const timer = setTimeout(() => { reject(new Error('A sala não respondeu.')); c.close(); }, 10000);
      c.onMessage((msg) => {
        lastMsg = Date.now();
        if (!msg || typeof msg !== 'object') return;
        if (msg.t === 'welcome') {
          welcomed = true;
          clearTimeout(timer);
          session.me = msg.playerId;
          resolve(c);
        } else if ((msg.t === 'err' || msg.t === 'kick') && !welcomed) {
          clearTimeout(timer);
          const e = new Error(msg.msg);
          e.fatal = true;
          reject(e);
          c.close();
        } else {
          onMessage(c, msg);
        }
      });
      c.onClose(() => {
        clearTimeout(timer);
        if (!welcomed) reject(new Error('A conexão caiu antes de entrar na sala.'));
        else if (conn === c) { conn = null; if (!left && !kicked) reconnectLoop(); }
      });
      c.send({ t: 'hello', name: myName, token });
    });
  }

  function onMessage(c, msg) {
    if (msg.t === 'ping') c.send({ t: 'pong' });
    else if (msg.t === 'lobby') { session.lobby = msg.lobby; ev.emit('lobby', msg.lobby); }
    else if (msg.t === 'state') { session.state = msg.state; ev.emit('state', msg.state, msg.events || []); }
    else if (msg.t === 'err') ev.emit('error', msg.msg);
    else if (msg.t === 'kick') {
      // Removido pelo anfitrião ou substituído por outra aba: não tenta reconectar.
      kicked = true;
      ev.emit('error', msg.msg);
      setStatus('offline');
    }
  }

  async function reconnectLoop() {
    if (reconnecting || left) return;
    reconnecting = true;
    setStatus('reconectando');
    const started = Date.now();
    let wait = 1000;
    while (!left && Date.now() - started < 5 * 60_000) {
      try {
        conn = await connectOnce();
        reconnecting = false;
        setStatus('online');
        return;
      } catch (e) {
        if (e.fatal) { ev.emit('error', e.message); break; }
        await sleep(wait);
        wait = Math.min(wait * 2, 8000);
      }
    }
    reconnecting = false;
    if (!left) {
      setStatus('offline');
      ev.emit('error', 'Conexão perdida com o anfitrião.');
    }
  }

  // Silêncio longo = conexão morta (o anfitrião manda ping a cada 4 s).
  const watchdog = setInterval(() => {
    if (conn && Date.now() - lastMsg > SILENCE_MS) conn.close();
  }, PING_MS);
  if (watchdog.unref) watchdog.unref();
  function onVisible() {
    if (globalThis.document.visibilityState !== 'visible' || left) return;
    if (!conn) { if (!kicked) reconnectLoop(); }
    else if (Date.now() - lastMsg > PING_MS * 2) conn.close();
  }
  if (globalThis.document) globalThis.document.addEventListener('visibilitychange', onVisible);

  try {
    conn = await connectOnce();
  } catch (e) {
    clearInterval(watchdog);
    if (globalThis.document) globalThis.document.removeEventListener('visibilitychange', onVisible);
    throw e;
  }
  setStatus('online');
  return session;
}

// ---------- modo local (mesmo aparelho e/ou contra bots) ----------

export function createLocal({ names = ['Jogador 1'], bots = 1, mode = 'objetivos', seed, botDelay = BOT_DELAY } = {}) {
  const humans = names.map((n, i) => ({ id: `p${i + 1}`, name: cleanName(n, `Jogador ${i + 1}`), isBot: false }));
  const total = humans.length + bots;
  if (total < 2 || total > MAX_PLAYERS) throw new Error('A partida precisa de 2 a 6 jogadores.');
  const players = [
    ...humans,
    ...Array.from({ length: bots }, (_, i) => ({ id: `p${humans.length + i + 1}`, name: `Computador ${i + 1}`, isBot: true })),
  ];
  const ev = createEmitter();
  let viewer = humans.length ? humans[0].id : null; // de quem os segredos aparecem

  const session = {
    code: null,
    isHost: true,
    me: null,
    viewer,
    lobby: { players: players.map((p) => ({ ...p, online: true, offlineSince: null })), mode },
    state: null,
    status: 'online',
    on: ev.on,
    send(action) {
      const cur = runner.full.players[runner.full.turn.idx];
      if (cur.isBot) { ev.emit('error', 'Aguarde a vez do computador.'); return false; }
      try {
        runner.apply(cur.id, action);
        return true;
      } catch (e) {
        ev.emit('error', e.message);
        return false;
      }
    },
    setMode: () => notLocal(),
    addBot: () => notLocal(),
    removePlayer: () => notLocal(),
    start: () => true, // a partida local já começa criada
    skipOffline: () => false,
    leave() { runner.stop(); },
  };

  function notLocal() {
    ev.emit('error', 'Não disponível no modo local.');
    return false;
  }

  function refresh(events) {
    const full = runner.full;
    const cur = full.players[full.turn.idx];
    if (!cur.isBot) viewer = cur.id;
    session.viewer = viewer;
    session.state = redactFor(full, viewer);
    ev.emit('state', session.state, events);
  }

  const runner = createRunner({
    full: createGame({ players, mode, seed: seed == null ? randomUint32() : seed }),
    botDelay,
    onChange: refresh,
  });
  refresh([]);
  // Quem registrar ouvintes logo após criar recebe o estado inicial.
  queueMicrotask(() => {
    ev.emit('lobby', session.lobby);
    ev.emit('state', session.state, []);
    runner.scheduleBot();
  });
  return session;
}
