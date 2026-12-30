// Rede FALSA para testar a UI sem PeerJS (segue a API de Session da SPEC).
// Simula: anfitrião com convidado remoto automático, convidado com anfitrião automático e modo local.
// As regras são as do engine real; só a rede é de mentira.
import * as E from '../../js/engine.js';

const DELAY = () => (typeof window !== 'undefined' && window.__STUB_DELAY != null ? window.__STUB_DELAY : 450);

function emitter() {
  const m = new Map();
  return {
    on(evt, cb) { if (!m.has(evt)) m.set(evt, new Set()); m.get(evt).add(cb); return () => m.get(evt).delete(cb); },
    emit(evt, ...a) { for (const cb of m.get(evt) || []) { try { cb(...a); } catch (e) { console.error(e); } } },
  };
}

export { REACTIONS, CHAT_MAX } from '../../js/net.js';
export const __debug = { current: null };

// players: [{id,name,isBot,online}], autoIds: ids humanos remotos que jogam sozinhos
function makeSession({ code, isHost, me, players, mode, mapId = 'americas', turnLimit = 0, autoIds = [], local = false }) {
  const ev = emitter();
  let full = null;
  let timer = null;
  let deadline = null;
  let clockKey = null;
  const nextId = players.length + 1;
  const viewerOf = () => {
    if (!local) return me;
    const cur = full.players[full.turn.idx];
    return cur.isBot ? session.viewer : cur.id;
  };
  const session = {
    code, isHost, me: local ? null : me, viewer: null,
    lobby: { players: players.map((p) => ({ online: true, ...p })), mode, mapId, turnLimit },
    state: null,
    status: 'online',
    on: ev.on,
    send(action) {
      const cur = full.players[full.turn.idx];
      const pid = local ? cur.id : me;
      if (local && cur.isBot) { ev.emit('error', 'Aguarde a vez do computador.'); return false; }
      try { apply(pid, action); return true; } catch (e) { ev.emit('error', e.message); return false; }
    },
    setMode(m) { session.lobby = { ...session.lobby, mode: m }; ev.emit('lobby', session.lobby); },
    setMap(m) { session.lobby = { ...session.lobby, mapId: m }; ev.emit('lobby', session.lobby); },
    setTurnLimit(n) { session.lobby = { ...session.lobby, turnLimit: n }; ev.emit('lobby', session.lobby); },
    setFast(v) { session.__fast = v; },
    beginTurn() { session.__began = (session.__began || 0) + 1; },
    addBot() {
      const n = session.lobby.players.filter((p) => p.isBot).length + 1;
      session.lobby = { ...session.lobby, players: [...session.lobby.players, { id: `p${Math.max(nextId, ...session.lobby.players.map((p) => Number(p.id.slice(1)) + 1))}`, name: `Computador ${n}`, isBot: true, online: true }] };
      ev.emit('lobby', session.lobby);
    },
    removePlayer(id) {
      session.lobby = { ...session.lobby, players: session.lobby.players.filter((p) => p.id !== id) };
      ev.emit('lobby', session.lobby);
    },
    start() {
      if (session.lobby.players.length < 2) { ev.emit('error', 'São precisos 2 jogadores.'); return false; }
      full = E.createGame({ players: session.lobby.players.map(({ id, name, isBot }) => ({ id, name, isBot })), mode: session.lobby.mode, mapId: session.lobby.mapId, seed: 11 });
      full.players.sort((a, b) => a.id.localeCompare(b.id)); // ordem fixa: o roteiro do teste começa por p1
      const r = E.reinforcementsFor(full, full.players[0].id); // o reforço inicial era do primeiro sorteado
      Object.assign(full.turn, { free: r.base, regional: Object.fromEntries(r.regions.map((g) => [g.id, g.bonus])), toPlace: r.total });
      deadline = null;
      push([]);
      return true;
    },
    skipOffline() { ev.emit('error', 'Ninguém está offline há mais de 60 s.'); return false; },
    leave() { clearTimeout(timer); full = null; session.__left = true; },
    messages: [],
    heir: null,
    chat(text) { return session.__say(me, { text }); },
    react(react) { return session.__say(me, { react }); },
    __say(who, m) {
      const item = { id: `0-${session.messages.length + 1}`, who, ...m };
      session.messages.push(item);
      ev.emit('chat', item);
      return true;
    },
  };
  if (local) { delete session.chat; delete session.react; }
  // convidado: assumir a sala no lugar do dono
  if (!isHost && !local) {
    session.canTakeOver = false;
    session.takeOver = async () => {
      const lobby = session.lobby;
      const next = makeSession({ code, isHost: true, me, players: lobby.players, mode: lobby.mode, mapId: lobby.mapId, turnLimit: lobby.turnLimit, autoIds });
      next.lobby = { ...lobby, host: me };
      next.__adopt(full);
      clearTimeout(timer);
      return next;
    };
  }
  // convidado: reconectar depois de ficar offline
  if (!isHost && !local) {
    session.reconnect = () => {
      session.__reconnects = (session.__reconnects || 0) + 1;
      session.status = 'online';
      ev.emit('status', 'online');
    };
  }
  function push(events) {
    const v = viewerOf();
    session.viewer = v;
    session.state = E.redactFor(full, v);
    const key = `${full.turn.idx}:${full.turn.round}`;
    if (key !== clockKey) deadline = session.lobby.turnLimit ? Date.now() + session.lobby.turnLimit * 1000 : null;
    clockKey = key;
    session.state.turn.deadline = deadline;
    ev.emit('state', session.state, events);
    schedule();
  }
  function apply(pid, action) {
    const r = E.applyAction(full, pid, action);
    full = r.state;
    push(r.events);
  }
  function schedule() {
    clearTimeout(timer);
    if (!full || full.turn.phase === 'over') return;
    const cur = full.players[full.turn.idx];
    if (cur.isBot || autoIds.includes(cur.id)) {
      timer = setTimeout(() => {
        apply(cur.id, E.botAction(full, cur.id));
      }, DELAY());
    }
  }
  // utilidades de teste
  session.__full = () => full;
  session.__adopt = (f) => { full = f; push([]); };
  session.__patch = (fn) => { fn(full); full.seq += 1; push([]); };
  session.__push = (events) => push(events);
  session.__emit = (...a) => ev.emit(...a);
  session.__setLobby = (l) => { session.lobby = l; ev.emit('lobby', l); };
  session.__start = () => session.start();
  __debug.current = session;
  return session;
}

export async function createHost({ name }) {
  await new Promise((r) => setTimeout(r, 300));
  const s = makeSession({ code: 'KXPRT', isHost: true, me: 'p1', players: [{ id: 'p1', name, isBot: false }], mode: 'objetivos', autoIds: ['p2'] });
  // um convidado "remoto" entra pouco depois
  setTimeout(() => {
    if (s.lobby.players.some((p) => p.id === 'p2')) return;
    s.__setLobby({ ...s.lobby, players: [...s.lobby.players, { id: 'p2', name: 'Ana Beatriz', isBot: false, online: true }] });
  }, 500);
  return s;
}

export async function joinRoom(code, { name }) {
  await new Promise((r) => setTimeout(r, 300));
  if (code === 'ZZZZZ') throw Object.assign(new Error('Sala não encontrada. Confira o código.'), { code: 'peer-unavailable' });
  return makeSession({ code, isHost: false, me: 'p2', players: [{ id: 'p1', name: 'Bruno', isBot: false }, { id: 'p2', name, isBot: false }], mode: 'dominacao', autoIds: ['p1'] });
}

export function createLocal({ names, bots = 0, mode = 'objetivos', mapId, turnLimit }) {
  const players = [
    ...names.map((n, i) => ({ id: `p${i + 1}`, name: n, isBot: false })),
    ...Array.from({ length: bots }, (_, i) => ({ id: `p${names.length + i + 1}`, name: `Computador ${i + 1}`, isBot: true })),
  ];
  const s = makeSession({ code: null, isHost: true, me: null, players, mode, mapId, turnLimit, local: true });
  s.start();
  return s;
}
