// Conquista das Américas — salas multiplayer (PeerJS) e modo local.
// O anfitrião é a autoridade: valida cada ação com o engine e envia a cada
// jogador o estado já redigido para ele. O modo local usa o mesmo engine, sem rede.

import { createGame, applyAction, applyTrick, tricksOf, redactFor, botAction, validRng, STATE_VERSION } from './engine.js';
import { MAPS } from './maps/index.js';
import { createRelayTransport } from './relay.js';

export const PEER_PREFIX = 'conquista-americas-v2-';
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // sem I e O (e sem dígitos)
const MAX_PLAYERS = 6;
const BOT_DELAY = 700;
const BOT_FAST = 0.45; // velocidade rápida
export const TURN_LIMITS = [0, 60, 90, 120]; // segundos por turno (0 = sem limite)
const OFFLINE_SKIP_MS = 60_000;
const PAUSE_MS = 5_000; // aparelho do anfitrião parado por mais que isso (Safari em segundo plano)…
const GRACE_MS = 15_000; // …o turno ganha esta folga em vez de acabar na hora
const PING_MS = 4_000;
const SILENCE_MS = 15_000;
const STORE_HOST = 'conquista-americas:host';
const STORE_GUEST = 'conquista-americas:guest';
const SAVE_MAX_AGE = 24 * 60 * 60 * 1000;
const RECONNECT_WINDOW_MS = 5 * 60_000;
// Dono da sala sumido no meio da partida: depois disto o 1º reserva pode assumir (o 2º espera o dobro).
const TAKEOVER_MS = 30_000; // contados depois dos 15 s de silêncio que derrubam a conexão
const CHECK_MOVED_MS = 20_000; // com alguém fora, o dono confere se existe outra sala desta partida (intervalo dobra até 2 min)
const PASSING_MS = 8000; // sala sendo entregue: o salvo não vale como partida deste aparelho
const HANDOVER_MS = 2500; // espera pela confirmação de quem recebe a sala
const RESERVES = 2; // convidados que guardam uma cópia da partida
// Limites do anfitrião contra convidados com defeito ou mal-intencionados.
const DEFAULT_LIMITS = {
  msgsPerSec: 20, // acima disso as mensagens do segundo são ignoradas; 3 segundos seguidos assim fecham a conexão
  maxBytes: 8 * 1024, // mensagem maior fecha a conexão
  helloMs: 10_000, // conexão que não se apresenta nesse prazo é fechada
  maxConns: 12, // conexões simultâneas (inclui as que ainda não mandaram hello)
};

// ---------- conversa ----------
export const REACTIONS = ['👏', '😂', '😮', '😢', '😡', '🤝', '🎯'];
export const CHAT_MAX = 140;
const CHAT_KEEP = 40;
const CHAT_BURST = 5; // mensagens por pessoa…
const CHAT_WINDOW_MS = 8_000; // …neste intervalo

// Texto de uma linha, sem caracteres de controle nem os que invertem ou escondem o texto. null = nada a enviar.
export function cleanChat(v) {
  if (typeof v !== 'string') return null;
  const t = v.replace(/[\p{Cc}\p{Zl}\p{Zp}\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/gu, ' ').replace(/\s+/g, ' ').trim();
  return [...t].slice(0, CHAT_MAX).join('').trim() || null;
}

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

function randomWords(n) {
  if (globalThis.crypto && globalThis.crypto.getRandomValues) {
    return [...globalThis.crypto.getRandomValues(new Uint32Array(n))];
  }
  return Array.from({ length: n }, () => Math.floor(Math.random() * 2 ** 32) >>> 0);
}
const randomUint32 = () => randomWords(1)[0];
const randomSeed = () => randomWords(4); // 128 bits para o sorteio da partida

function randomToken() {
  return Array.from({ length: 4 }, () => randomUint32().toString(36)).join('');
}

export function randomCode() {
  let s = '';
  for (let i = 0; i < 5; i++) s += CODE_ALPHABET[randomUint32() % CODE_ALPHABET.length];
  return s;
}

// A sala muda de endereço cada vez que troca de dono (época 0, 1, 2…); o código das pessoas é o mesmo.
// Assim o dono antigo, se voltar, nunca disputa os convidados com o novo.
const roomId = (code, epoch) => PEER_PREFIX + code + (epoch ? `-${epoch}` : '');
const validEpoch = (n) => Number.isInteger(n) && n >= 0 && n < 1000;

// A identidade da partida começa pelo número dela na sala: a revanche vale mais que a partida anterior.
const matchNo = (gid) => (typeof gid === 'string' && /^\d{1,6}-/.test(gid) ? parseInt(gid, 10) : 0);

// Primeira promessa que der certo; as que derem certo depois são descartadas. Sem nenhuma, vale uma
// recusa definitiva ou, se não houve, o erro da primeira da lista (o endereço atual da sala).
function firstOf(list, discard) {
  return new Promise((resolve, reject) => {
    let left = list.length;
    let done = false;
    const errs = [];
    list.forEach((p, i) => {
      p.then((v) => {
        if (done) { discard(v); return; }
        done = true;
        resolve(v);
      }, (e) => {
        left -= 1;
        errs[i] = e;
        if (!left && !done) reject(errs.find((x) => x.fatal) || errs[0]);
      });
    });
  });
}

// Endereços vizinhos a procurar na busca n (além do atual): o próximo sempre, os das outras trocas de
// dono em rodízio, e um dos anteriores (a sala volta atrás quando a partida de lá está mais adiantada).
function nearby(epoch, n) {
  if (n === 0) return [];
  const out = [epoch + 1, epoch + 2 + ((n - 1) % 7)];
  if (epoch > 0) out.push(epoch - 1 - ((n - 1) % epoch));
  return out;
}

// ---------- prova de identidade ----------
// O token de um lugar nunca viaja depois da primeira entrada: os dois lados provam que o conhecem.
// Assim ninguém se passa pela sala para recolher tokens, nem por outro jogador.
const canProve = () => !!(globalThis.crypto && globalThis.crypto.subtle);
async function proof(token, role, a, b) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([token, role, a, b]))));
  return [...h].map((x) => x.toString(16).padStart(2, '0')).join('');
}

// Pergunta quem está do outro lado: { epoch, seq, gid, proven, sig } ou null se não responder.
function greet(c, pid, token, ms = 6000) {
  return new Promise((resolve) => {
    const n = randomToken();
    const timer = setTimeout(() => resolve(null), ms);
    c.onClose(() => { clearTimeout(timer); resolve(null); });
    c.onMessage(async (m) => {
      if (!isPlainObject(m) || m.t !== 'here' || !validEpoch(m.epoch)) return;
      clearTimeout(timer);
      const proven = typeof m.h === 'string' && typeof m.n === 'string' && m.h === await proof(token, 'sala', n, m.n);
      resolve({ epoch: m.epoch, seq: Number.isInteger(m.seq) ? m.seq : -1, gid: m.gid, proven, sig: proven ? await proof(token, 'lugar', n, m.n) : null });
    });
    c.send({ t: 'who', pid, n });
  });
}

// Só confere se a sala (verdadeira) responde num endereço.
async function probe(t, code, epoch, pid, token, ms) {
  if (epoch < 0 || !canProve()) return null;
  const look = (async () => {
    const c = await t.connect(roomId(code, epoch));
    const g = await greet(c, pid, token);
    c.close();
    return g && g.proven ? g : null;
  })().catch(() => null);
  return ms ? Promise.race([look, sleep(ms).then(() => null)]) : look;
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

// Salvo de versão antiga (sem v:2 ou com o sorteio de 32 bits), vencido ou estragado é descartado sem erro.
function usableSave(s) {
  return !!s && s.v === STATE_VERSION && !!s.code && !(Date.now() - (s.passing || 0) < PASSING_MS) && Array.isArray(s.players)
    && Date.now() - (s.savedAt || 0) < SAVE_MAX_AGE
    && (!s.full || (s.full.v === STATE_VERSION && validMap(s.full.mapId) && validRng(s.full.rng)));
}

// Partida salva pelo anfitrião (para a tela inicial oferecer "voltar à partida").
export function savedHostGame() {
  const s = store.get(STORE_HOST);
  if (!usableSave(s)) return null;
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

export function clearLastRoom() {
  store.remove(STORE_GUEST);
}

function isPlainObject(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

// Ação vinda de fora (convidado ou interface). `force` é só para skipOffline e bots.
function checkPublicAction(action) {
  if (!isPlainObject(action) || typeof action.type !== 'string') throw new Error('Ação inválida.');
  if (Object.hasOwn(action, 'force')) throw new Error('Ação não permitida.');
}

function messageSize(msg) {
  if (typeof msg === 'string') return msg.length;
  if (msg && typeof msg.byteLength === 'number') return msg.byteLength;
  try { return JSON.stringify(msg).length; } catch { return Infinity; }
}

const validMap = (id) => typeof id === 'string' && MAPS.some((m) => m.id === id);
const validLimit = (n) => TURN_LIMITS.includes(n);

// ---------- tamanho das mensagens de estado ----------
// O PeerJS (JSON) recusa mensagens acima de ~16 KB. Um ataque contínuo entre pilhas grandes
// gera centenas de rolagens; na rede vai um resumo e a última rolagem, que decide a cena.
export const MAX_STATE_BYTES = 14_000;
const KEEP_ROLLS = 6;
const bytesOf = (msg) => new TextEncoder().encode(JSON.stringify(msg)).length;

// Junta as rolagens mais antigas num evento { type:'rolls', count, lossA, lossD }.
export function compactEvents(events, keep = KEEP_ROLLS) {
  const rolls = events.filter((e) => e.type === 'roll');
  if (rolls.length <= keep) return events;
  const old = new Set(rolls.slice(0, rolls.length - keep));
  const first = rolls[0];
  const sum = { type: 'rolls', from: first.from, to: first.to, count: old.size, lossA: 0, lossD: 0 };
  for (const r of old) { sum.lossA += r.lossA; sum.lossD += r.lossD; }
  const out = [];
  for (const e of events) {
    if (e === first) out.push(sum);
    if (!old.has(e)) out.push(e);
  }
  return out;
}

// Mensagem de estado que sempre cabe: se preciso, encurta o histórico e depois os eventos.
export function packState(state, events, left = null, maxBytes = MAX_STATE_BYTES) {
  let msg = { t: 'state', state, events: compactEvents(events), left };
  for (const keepLog of [20, 8, 0]) {
    if (bytesOf(msg) <= maxBytes) return msg;
    msg = { ...msg, state: { ...state, log: keepLog ? state.log.slice(-keepLog) : [] }, events: compactEvents(events, 1) };
  }
  if (bytesOf(msg) > maxBytes) msg.events = msg.events.filter((e) => e.type !== 'place').slice(-12);
  return msg;
}

// Cópia completa da partida para os reservas: é com ela que outro aparelho assume a sala.
// Vai só para até RESERVES convidados. Quem abrir as ferramentas do navegador consegue ler a cópia,
// como o dono da sala já conseguia: entre amigos, é o preço de a partida não morrer com um aparelho.
export function packBackup(data, rank, maxBytes = MAX_STATE_BYTES) {
  // Os truques são de quem criou a sala: não vão na cópia nem passam para outro dono.
  const { tricks, ...full } = data.full;
  const { trick, ...turn } = full.turn;
  const make = (n) => ({ t: 'backup', rank, data: { ...data, full: { ...full, turn, log: n ? full.log.slice(-n) : [] } } });
  for (const n of [20, 6]) {
    const msg = make(n);
    if (bytesOf(msg) <= maxBytes) return msg;
  }
  return make(0);
}

const usableBackup = (b) => isPlainObject(b) && Array.isArray(b.players) && isPlainObject(b.full) && Array.isArray(b.full.players)
  && !!b.full.turn && b.full.v === STATE_VERSION && validMap(b.full.mapId) && validRng(b.full.rng);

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

// O servidor gratuito de retransmissão que vem embutido no PeerJS foi desligado; aqui fica só a
// descoberta de endereço. Quem não consegue conexão direta entra pelo caminho reserva (relay.js).
const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] };

export function createPeerTransport({ retryBaseMs = 2000, retryMaxMs = 30_000 } = {}) {
  const Peer = globalThis.Peer;
  if (typeof Peer !== 'function') {
    throw new Error('A biblioteca de conexão (PeerJS) não carregou. Verifique a internet e recarregue a página.');
  }
  return {
    listen(id, { onConnection, onStatus = () => {} }) {
      return new Promise((resolve, reject) => {
        let peer = null;
        let opened = false;
        let closed = false;
        let retryTimer = null;
        let checkTimer = null;
        let attempt = 0;
        let waking = false;
        // Depois de aberta, qualquer queda (servidor fora, 'unavailable-id' ao reconectar,
        // peer destruído) vira nova tentativa com espera crescente: 2 s, 4 s, 8 s… até 30 s.
        const scheduleRetry = () => {
          if (closed || retryTimer) return;
          onStatus('reconectando');
          const wait = Math.min(retryBaseMs * 2 ** attempt, retryMaxMs);
          attempt += 1;
          retryTimer = setTimeout(() => {
            retryTimer = null;
            if (closed) return;
            clearTimeout(checkTimer);
            if (!peer || peer.destroyed) make();
            else if (peer.disconnected) {
              try { peer.reconnect(); } catch { scheduleRetry(); return; }
            } else if (peer.open) { attempt = 0; onStatus('online'); return; }
            // Se a tentativa não der sinal (nem open nem erro), tenta de novo.
            checkTimer = setTimeout(() => {
              if (!closed && peer && (peer.destroyed || peer.disconnected || !peer.open)) scheduleRetry();
            }, Math.max(retryMaxMs, 5000));
          }, wait);
        };
        function make() {
          const p = new Peer(id, { debug: 1, config: ICE });
          peer = p;
          p.on('open', () => {
            if (p !== peer || closed) return;
            attempt = 0;
            clearTimeout(checkTimer);
            onStatus('online');
            if (opened) return;
            opened = true;
            resolve({
              // Página voltou do segundo plano: o servidor já pode ter esquecido a sala, sem o
              // navegador perceber. Registra de novo na hora (as conexões abertas continuam).
              wake() {
                if (closed) return;
                clearTimeout(retryTimer);
                clearTimeout(checkTimer);
                retryTimer = null;
                attempt = 0;
                if (!peer || peer.destroyed) { make(); return; }
                waking = true;
                try {
                  if (!peer.disconnected) peer.disconnect();
                  peer.reconnect();
                  checkTimer = setTimeout(() => { if (!closed && !(peer && peer.open)) scheduleRetry(); }, 5000);
                } catch { waking = false; scheduleRetry(); }
                waking = false;
              },
              close() {
                closed = true;
                clearTimeout(retryTimer);
                clearTimeout(checkTimer);
                if (peer) peer.destroy();
              },
            });
          });
          p.on('connection', (c) => {
            c.on('open', () => { if (!closed) onConnection(wrapPeerConn(c)); });
          });
          p.on('disconnected', () => { if (p === peer && opened && !closed && !waking) scheduleRetry(); });
          p.on('close', () => { if (p === peer && opened && !closed) scheduleRetry(); });
          p.on('error', (err) => {
            if (p !== peer || closed) return;
            if (!opened) {
              const e = new Error(err.type === 'unavailable-id' ? 'Código de sala em uso.' : 'Não foi possível conectar ao servidor de salas.');
              e.code = err.type;
              closed = true;
              p.destroy();
              reject(e);
              return;
            }
            // Erros de uma conexão com convidado (ex.: 'peer-unavailable') não derrubam a sala.
            if (p.destroyed || p.disconnected || ['network', 'server-error', 'socket-error', 'socket-closed', 'unavailable-id'].includes(err.type)) {
              scheduleRetry();
            }
          });
        }
        make();
      });
    },
    connect(id) {
      return new Promise((resolve, reject) => {
        const peer = new Peer({ debug: 1, config: ICE });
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
          finish(reject, Object.assign(new Error(err.type === 'peer-unavailable'
            ? 'Sala não encontrada. Confira o código.'
            : 'Não foi possível conectar. Verifique a internet.'), { code: err.type }));
        });
      });
    },
  };
}

// Conexão direta (PeerJS) com o caminho reserva por trás.
export function createRoomTransport({ p2p, relay = createRelayTransport(), relayDelayMs = 2500, p2pWaitMs = 6000, p2pRetryMs = 20_000 } = {}) {
  let direct = p2p;
  if (direct === undefined) {
    try { direct = createPeerTransport(); } catch (e) { if (!relay.usable) throw e; direct = null; }
  }
  return {
    listen(id, { onConnection, onStatus = () => {} }) {
      const up = { direct: false, relay: false };
      let last = null;
      let closed = false;
      let peer = null;
      let retry = null;
      const mark = (k) => (s) => {
        up[k] = s === 'online';
        const now = up.direct || up.relay ? 'online' : 'reconectando';
        if (!closed && now !== last) { last = now; onStatus(now); }
      };
      const spare = relay.listen(id, { onConnection, onStatus: mark('relay') });
      const listenDirect = () => direct.listen(id, { onConnection, onStatus: mark('direct') }).then((l) => {
        if (closed) l.close();
        else { peer = l; mark('direct')('online'); }
      });
      const later = () => { if (!closed) retry = setTimeout(() => listenDirect().catch(later), p2pRetryMs); };
      const handle = {
        wake() { if (peer && peer.wake) peer.wake(); spare.wake(); },
        close() { closed = true; clearTimeout(retry); if (peer) peer.close(); spare.close(); },
      };
      return new Promise((resolve, reject) => {
        let timer = null;
        let settled = false; // a sala já abriu: daqui em diante nada mais a fecha
        const ok = () => { clearTimeout(timer); settled = true; resolve(handle); };
        const limit = (err) => { timer = setTimeout(() => { handle.close(); reject(err); }, 10_000); spare.ready.then(ok); };
        if (!direct) { limit(new Error('Não foi possível conectar ao servidor de salas.')); return; }
        // Servidor de salas lento: abre pelo reserva e a conexão direta entra depois.
        const slow = setTimeout(() => spare.ready.then(ok), p2pWaitMs);
        listenDirect().then(() => { clearTimeout(slow); ok(); }, (e) => {
          clearTimeout(slow);
          if (e.code === 'unavailable-id' && !settled) { handle.close(); reject(e); return; }
          later();
          if (!settled) limit(e);
        });
      });
    },
    // Tenta direto; se não der logo, tenta também pelo reserva. Fica a primeira que abrir.
    connect(id) {
      return new Promise((resolve, reject) => {
        let done = false;
        let left = direct ? 2 : 1;
        let firstErr = null;
        let started = false;
        let timer = null;
        const win = (c) => { if (done) { c.close(); return; } done = true; clearTimeout(timer); resolve(c); };
        const lose = (e) => {
          left -= 1;
          // 'sala não encontrada' explica melhor do que um erro genérico de rede
          if (!firstErr || e.code === 'peer-unavailable') firstErr = e;
          if (!left && !done) { done = true; reject(firstErr); }
        };
        const startSpare = () => {
          clearTimeout(timer);
          if (started || done) return;
          started = true;
          relay.connect(id, { cancelled: () => done }).then(win, lose);
        };
        if (!direct) { startSpare(); return; }
        timer = setTimeout(startSpare, relayDelayMs);
        direct.connect(id).then(win, (e) => { lose(e); startSpare(); });
      });
    },
  };
}

// ---------- partida rodando (anfitrião e modo local) ----------
// Guarda o estado completo, aplica ações, agenda os bots, conta o tempo do turno e avisa quem ouve.

function createRunner({ full, botDelay, turnLimit = 0, manualClock = false, onChange }) {
  let botTimer = null;
  let clockTimer = null;
  let deadline = null; // horário local em que o turno acaba
  let clockKey = null;
  let speed = 1;
  let stopped = false;
  const current = () => full.players[full.turn.idx];
  const turnKey = () => `${full.turn.idx}:${full.turn.round}`;

  function stopClock() {
    clearTimeout(clockTimer);
    clockTimer = null;
    deadline = null;
  }

  function arm(ms) {
    clearTimeout(clockTimer);
    deadline = Date.now() + ms;
    clockTimer = setTimeout(onDue, ms);
    if (clockTimer.unref) clockTimer.unref();
  }

  function startClock() {
    stopClock();
    graced = false;
    if (stopped || !turnLimit || full.turn.phase === 'over' || current().isBot) return;
    arm(turnLimit * 1000);
  }

  // ---- anfitrião em segundo plano ----
  // Com a página suspensa os temporizadores param e as jogadas dos convidados não chegam.
  let hiddenAt = null;
  let graced = false; // folga já dada com a página escondida: não se repete sem ninguém olhando
  const doc = globalThis.document;
  const win = typeof globalThis.addEventListener === 'function' ? globalThis : null;
  const hidden = () => !!doc && doc.visibilityState === 'hidden';
  const pausedFor = () => (hiddenAt == null ? 0 : Date.now() - hiddenAt);

  function giveGrace() {
    arm(GRACE_MS);
    onChange([]); // todos recebem o prazo novo
  }

  function onDue() {
    if (stopped || deadline == null || full.turn.phase === 'over') return;
    const late = Date.now() - deadline;
    // O temporizador só atrasa tanto assim se o aparelho parou.
    if ((late > PAUSE_MS || (late > 1500 && pausedFor() > PAUSE_MS)) && !graced) {
      graced = hidden();
      giveGrace();
      return;
    }
    const { id } = current();
    runner.apply(id, { type: 'endTurn', force: true }, [{ type: 'timeout', who: id }]);
  }

  function onVisibility() {
    if (hidden()) { if (hiddenAt == null) hiddenAt = Date.now(); return; }
    const pause = pausedFor();
    hiddenAt = null;
    graced = false;
    if (stopped || deadline == null) return;
    const left = deadline - Date.now();
    if (Math.max(pause, -left) > PAUSE_MS) { if (left < GRACE_MS - 1000) giveGrace(); } else if (left <= 0) onDue();
  }
  if (doc && doc.addEventListener) doc.addEventListener('visibilitychange', onVisibility);
  if (win) win.addEventListener('pageshow', onVisibility);

  // Turno novo: relógio novo. Com manualClock (vários no mesmo aparelho) ele só anda
  // quando a pessoa confirma que pegou o aparelho.
  function syncClock() {
    if (full.turn.phase === 'over') { stopClock(); return; }
    if (turnKey() === clockKey) return;
    clockKey = turnKey();
    if (manualClock) stopClock();
    else startClock();
  }

  const runner = {
    get full() { return full; },
    set full(v) { full = v; },
    get deadline() { return deadline; },
    get left() { return deadline == null ? null : Math.max(0, deadline - Date.now()); },
    startClock,
    setFast(fast) { speed = fast ? BOT_FAST : 1; },
    // Lugar passou ao computador no meio do turno: o relógio dele não vale mais.
    botTookOver() { if (current().isBot) stopClock(); runner.scheduleBot(); },
    apply(pid, action, before = []) {
      const r = applyAction(full, pid, action); // lança Error em ação ilegal
      full = r.state;
      syncClock();
      onChange([...before, ...r.events]);
      // Depois de uma batalha espera o dobro, para dar para ver os dados.
      runner.scheduleBot(r.events.some((e) => e.type === 'roll') ? 2 : 1);
    },
    // Truque do dono da sala. Devolve se os outros precisam receber o estado novo.
    trick(pid, cmd) {
      const r = applyTrick(full, pid, cmd);
      full = r.state;
      return r.visible;
    },
    scheduleBot(factor = 1) {
      if (stopped || botTimer || !full || full.turn.phase === 'over') return;
      const cur = current();
      if (!cur.isBot) return;
      botTimer = setTimeout(() => {
        botTimer = null;
        if (stopped || full.turn.phase === 'over' || current().id !== cur.id) return;
        try {
          runner.apply(cur.id, botAction(full, cur.id) || { type: 'endTurn', force: true });
        } catch {
          // Nunca deixa a partida travar por causa de um bot.
          try { runner.apply(cur.id, { type: 'endTurn', force: true }); } catch (e) { console.error(e); }
        }
      }, botDelay * factor * speed);
    },
    stop() {
      stopped = true;
      clearTimeout(botTimer);
      botTimer = null;
      stopClock();
      if (doc && doc.removeEventListener) doc.removeEventListener('visibilitychange', onVisibility);
      if (win) win.removeEventListener('pageshow', onVisibility);
    },
  };
  syncClock();
  return runner;
}

// Estado que a interface recebe: `turn.deadline` é o horário local do fim do turno (ou null).
const withDeadline = (state, left) => {
  state.turn.deadline = typeof left === 'number' && Number.isFinite(left) ? Date.now() + Math.max(0, left) : null;
  return state;
};

// ---------- anfitrião ----------

// `takeover`: convidado assumindo a sala; traz { code, epoch, me, … } e a cópia da partida.
export async function createHost({ name, resume = true, transport, botDelay = BOT_DELAY, limits, takeover = null, checkMovedMs = CHECK_MOVED_MS } = {}) {
  const lim = { ...DEFAULT_LIMITS, ...(limits || {}) };
  const t = transport || createRoomTransport();
  const ev = createEmitter();
  const saved = takeover || (resume ? store.get(STORE_HOST) : null);
  const canResume = !!takeover || (usableSave(saved) && !(saved.full && saved.full.turn.phase === 'over'));

  let code;
  let players;
  let mode = 'objetivos';
  let mapId = MAPS[0].id;
  let turnLimit = 0;
  let nextId = 2;
  let me = 'p1';
  let epoch = 0;
  let gid = null; // identidade da partida em andamento
  let company = !takeover; // alguém já entrou desde que este aparelho assumiu?
  let runner = null;
  const conns = new Set(); // { conn, pid, lastSeen }
  let session = null;
  let closing = false; // leave() já foi chamado
  let accepting = false; // só depois de a sala (e a partida retomada) estar montada; antes, o convidado tenta de novo
  let fast = false;
  let status = 'conectando';
  function setStatus(s) {
    status = s;
    if (!session) return;
    session.status = s;
    ev.emit('status', s);
  }

  if (canResume) {
    ({ code, players, mode, nextId } = saved);
    if (validMap(saved.mapId)) mapId = saved.mapId;
    if (validLimit(saved.turnLimit)) turnLimit = saved.turnLimit;
    if (typeof saved.me === 'string') me = saved.me;
    if (validEpoch(saved.epoch)) epoch = saved.epoch;
    if (typeof saved.gid === 'string') gid = saved.gid;
    const seatHere = store.get(STORE_GUEST); // sobra de uma entrega que ninguém confirmou: aqui sou o dono
    if (!takeover && seatHere && seatHere.code === code && seatHere.pid === me) store.remove(STORE_GUEST);
    players.forEach((p) => {
      if (p.isBot) return;
      p.online = p.id === me;
      p.offlineSince = p.online ? null : Date.now();
      if (p.id === me && !p.token) p.token = randomToken(); // salvo antigo
    });
  } else {
    store.remove(STORE_HOST);
    players = [{ id: 'p1', name: cleanName(name, 'Anfitrião'), isBot: false, online: true, offlineSince: null, token: randomToken() }];
  }

  // Abre a sala. Retomando: insiste no mesmo código (o servidor pode demorar a liberar).
  let listener = null;
  const attempts = takeover ? 1 : canResume ? 10 : 5;
  for (let i = 0; i < attempts && !listener; i++) {
    if (!canResume) code = randomCode();
    try {
      listener = await t.listen(roomId(code, epoch), { onConnection, onStatus: (s) => setStatus(s) });
    } catch (e) {
      if (e.code !== 'unavailable-id' || i === attempts - 1) {
        throw new Error(takeover && e.code === 'unavailable-id' ? 'Outra pessoa já assumiu a sala. Entrando nela…'
          : canResume && e.code === 'unavailable-id' ? 'Não foi possível reabrir a sala agora. Tente de novo em alguns segundos.'
            : e.message);
      }
      if (canResume) await sleep(3000);
    }
  }
  status = 'online';

  const publicLobby = () => ({
    players: players.map(({ id, name: n, isBot, online, offlineSince }) => ({ id, name: n, isBot, online, offlineSince })),
    mode,
    mapId,
    turnLimit,
    host: me,
  });

  const snapshot = () => ({ v: STATE_VERSION, code, epoch, gid, me, players, mode, mapId, turnLimit, nextId, full: runner ? runner.full : null });

  function save() {
    if (closing) return;
    store.set(STORE_HOST, { ...snapshot(), savedAt: Date.now() });
  }

  // Quem pode assumir se este aparelho sumir: os primeiros convidados conectados, na ordem da sala.
  const reserves = () => players.filter((p) => p.id !== me && !p.isBot)
    .map((p) => [...conns].find((c) => c.pid === p.id)).filter(Boolean).slice(0, RESERVES);

  // Quem herda se o dono sair agora: de preferência quem deu sinal há pouco.
  const heirsNow = () => {
    const fresh = (c) => (Date.now() - c.lastSeen < PING_MS * 2 ? 0 : 1);
    return reserves().sort((a, b) => fresh(a) - fresh(b));
  };

  function sendBackup() {
    if (!playing()) return;
    reserves().forEach((c, rank) => c.conn.send(packBackup(snapshot(), rank)));
  }

  function broadcastLobby() {
    session.lobby = publicLobby();
    for (const c of conns) c.conn.send({ t: 'lobby', lobby: session.lobby });
    ev.emit('lobby', session.lobby);
    save();
    sendBackup();
  }

  function broadcastState(events = []) {
    const full = runner.full;
    for (const c of conns) if (c.pid) c.conn.send({ ...packState(redactFor(full, c.pid), events, runner.left), gid });
    session.state = withDeadline(redactFor(full, me), runner.left);
    ev.emit('state', session.state, compactEvents(events));
    save();
    sendBackup();
  }

  // ---- conversa ----
  const chat = [];
  let chatSeq = 0;
  const chatKey = randomToken().slice(0, 8); // recarregar a página não pode repetir ids
  const chatTimes = new Map(); // jogador -> horários das últimas mensagens

  function say(pid, msg) {
    const text = msg.react === undefined ? cleanChat(msg.text) : null;
    const react = REACTIONS.includes(msg.react) ? msg.react : null;
    if (!text && !react) return false;
    const now = Date.now();
    const recent = (chatTimes.get(pid) || []).filter((x) => now - x < CHAT_WINDOW_MS);
    if (recent.length >= CHAT_BURST) throw new Error('Calma: muitas mensagens seguidas. Espere alguns segundos.');
    chatTimes.set(pid, [...recent, now]);
    chatSeq += 1;
    const item = { id: `${chatKey}-${chatSeq}`, who: pid, ...(text ? { text } : { react }) };
    chat.push(item);
    if (chat.length > CHAT_KEEP) chat.shift();
    for (const c of conns) if (c.pid) c.conn.send({ t: 'chat', items: [item] });
    ev.emit('chat', item);
    return true;
  }

  // ---- existe outra sala desta mesma partida? ----
  // Acontece quando alguém assume enquanto este aparelho estava fora. Vale a partida mais adiantada;
  // empatadas, a do dono mais novo. A outra sala faz a mesma conta, então uma das duas sempre cede.
  let checking = false;
  let lastCheck = Date.now();
  let checks = 0;
  const seqNow = () => (runner ? runner.full.seq : 0);
  async function checkMoved() {
    if (checking || closing || !playing()) return;
    checking = true;
    const { token } = players.find((x) => x.id === me);
    checks += 1;
    const at = nearby(epoch, checks);
    const found = (await Promise.all(at.map((k) => probe(t, code, k, me, token)))).filter(Boolean)
      .filter((g) => {
        if (g.gid === gid) return g.seq > seqNow() || (g.seq === seqNow() && g.epoch > epoch);
        return (matchNo(g.gid) - matchNo(gid) || g.epoch - epoch) > 0;
      })
      .sort((a, b) => matchNo(b.gid) - matchNo(a.gid) || b.seq - a.seq || b.epoch - a.epoch);
    lastCheck = Date.now();
    checking = false;
    if (found.length && !closing && playing()) stepDown(found[0].epoch);
  }

  // Para tudo neste aparelho sem fechar a sala para os outros.
  function halt() {
    closing = true;
    clearInterval(heartbeat);
    presence.forEach(([o, n]) => o.removeEventListener(n, onPresence));
    if (runner) runner.stop();
  }

  function shutDown(lastWords) {
    halt();
    const list = [...conns];
    conns.clear();
    for (const c of list) { const m = lastWords(c); if (m) c.conn.send(m); }
    setTimeout(() => {
      for (const c of list) c.conn.close();
      if (listener) listener.close();
    }, 300);
    dropSave();
  }

  // Só mexe no salvo se ainda for o desta sala: a pessoa pode já ter criado outra.
  const mySave = () => { const x = store.get(STORE_HOST); return x && x.code === code ? x : null; };
  function dropSave() { if (mySave()) store.remove(STORE_HOST); }

  // O lugar deste aparelho passa a ser o de um convidado, com o mesmo token.
  function keepSeat(at) {
    const p = players.find((x) => x.id === me);
    store.set(STORE_GUEST, { code, name: p.name, pid: me, token: p.token, epoch: at });
    return p.name;
  }

  // Entrega a sala a um reserva que confirme o recebimento. Sem confirmação de ninguém, a partida
  // continua salva neste aparelho e dá para reabri-la pela tela inicial.
  async function handOver() {
    const p = players.find((x) => x.id === me);
    p.online = false;
    p.offlineSince = Date.now();
    const pack = { ...packBackup(snapshot(), 0), t: 'inherit' };
    const heirs = heirsNow();
    halt();
    // O lugar de convidado já fica guardado; a partida salva só é apagada com a confirmação.
    keepSeat(epoch + 1);
    const kept = mySave();
    if (kept) store.set(STORE_HOST, { ...kept, passing: Date.now() });
    let heir = null;
    for (const c of heirs) {
      const ok = new Promise((resolve) => {
        c.conn.onMessage((m) => { if (isPlainObject(m) && m.t === 'got') resolve(true); });
        c.conn.onClose(() => resolve(false));
        setTimeout(() => resolve(false), HANDOVER_MS);
      });
      c.conn.send(pack);
      if (await ok) { heir = c; break; }
    }
    const back = heir ? null : mySave();
    shutDown((c) => (heir && c !== heir ? { t: 'moved', epoch: epoch + 1 } : null));
    if (back) store.set(STORE_HOST, { ...back, passing: 0 });
  }

  function stepDown(newEpoch) {
    const myName = keepSeat(newEpoch);
    shutDown(() => ({ t: 'moved', epoch: newEpoch }));
    session.status = 'offline';
    ev.emit('moved', { code, name: myName });
  }

  function startRunner(full) {
    runner = createRunner({ full, botDelay, turnLimit, onChange: broadcastState });
    runner.setFast(fast);
  }

  function onConnection(conn) {
    if (closing || !accepting) { conn.close(); return; }
    if (conns.size >= lim.maxConns) {
      conn.send({ t: 'err', msg: 'A sala está cheia.' });
      setTimeout(() => conn.close(), 300);
      return;
    }
    const now0 = Date.now();
    const entry = { conn, pid: null, lastSeen: now0, winStart: now0, count: 0, over: false, strikes: 0 };
    conns.add(entry);
    // Quem conecta e não se apresenta em ~10 s é fechado (não ocupa vaga).
    const helloTimer = setTimeout(() => { if (!entry.pid && conns.has(entry)) conn.close(); }, lim.helloMs);
    if (helloTimer.unref) helloTimer.unref();
    conn.onClose(() => {
      clearTimeout(helloTimer);
      if (!conns.delete(entry) || closing) return;
      const p = players.find((x) => x.id === entry.pid);
      // Só marca offline se não houver outra conexão ativa do mesmo jogador.
      if (p && !p.isBot && ![...conns].some((c) => c.pid === p.id)) {
        p.online = false;
        p.offlineSince = Date.now();
        checks = 0;
        broadcastLobby();
      }
    });
    conn.onMessage((msg) => {
      if (closing || !conns.has(entry)) return;
      // Limite de ritmo por conexão (janela de 1 s).
      const now = Date.now();
      if (now - entry.winStart >= 1000) {
        entry.strikes = entry.over ? entry.strikes : 0;
        entry.winStart = now;
        entry.count = 0;
        entry.over = false;
      }
      entry.count += 1;
      if (entry.count > lim.msgsPerSec) {
        if (!entry.over) { entry.over = true; entry.strikes += 1; }
        if (entry.strikes >= 3 || entry.count > lim.msgsPerSec * 5) conn.close();
        return;
      }
      if (messageSize(msg) > lim.maxBytes) { conn.close(); return; }
      entry.lastSeen = now;
      if (!isPlainObject(msg)) return;
      if (msg.t === 'ping') conn.send({ t: 'pong' });
      else if (msg.t === 'who') onWho(entry, msg);
      else if (msg.t === 'hello') onHello(entry, msg);
      else if (msg.t === 'chat') onChat(entry, msg);
      else if (msg.t === 'act') onAct(entry, msg.action);
      else if (msg.t === 'bye') onBye(entry);
    });
  }

  // Convidado saiu pelo menu antes de a partida começar: libera o lugar na sala.
  // Com a partida em andamento o lugar fica guardado (ele pode voltar com o mesmo token).
  function onBye(entry) {
    if (!entry.pid || (runner && runner.full.turn.phase !== 'over')) return;
    const id = entry.pid;
    entry.pid = null;
    if (!runner) players = players.filter((x) => x.id !== id);
    else {
      const p = players.find((x) => x.id === id);
      if (p) { p.online = false; p.offlineSince = Date.now(); p.gone = true; } // não entra na próxima partida
    }
    broadcastLobby();
    entry.conn.close();
  }

  // Quem pergunta diz qual é o seu lugar; a resposta prova que esta sala conhece o token dele.
  async function onWho(entry, msg) {
    if (entry.asked || typeof msg.n !== 'string' || msg.n.length > 100 || !canProve()) return;
    entry.asked = true;
    const n = randomToken();
    const p = players.find((x) => x.id === msg.pid && !x.isBot && x.token);
    if (p) entry.claim = { pid: p.id, sig: await proof(p.token, 'lugar', msg.n, n) };
    const h = p ? await proof(p.token, 'sala', msg.n, n) : null;
    entry.conn.send({ t: 'here', epoch, seq: seqNow(), gid, n, h });
  }

  function onHello(entry, msg) {
    if (entry.pid) return; // um hello por conexão (evita jogadores fantasmas)
    const token = typeof msg.token === 'string' && msg.token.length >= 8 && msg.token.length <= 100 ? msg.token : null;
    const claimed = entry.claim && typeof msg.sig === 'string' && msg.sig === entry.claim.sig ? entry.claim.pid : null;
    let p = claimed ? players.find((x) => x.id === claimed && !x.isBot) : token && players.find((x) => x.token === token);
    if (!p && !token) {
      entry.conn.send({ t: 'err', msg: 'Seu lugar nesta sala não está mais disponível.' });
      setTimeout(() => entry.conn.close(), 300);
      return;
    }
    if (p && p.id === me) { // o próprio dono, em outra aba
      entry.conn.send({ t: 'err', msg: 'Você já está nesta sala como anfitrião, em outra aba ou aparelho.' });
      setTimeout(() => entry.conn.close(), 300);
      return;
    }
    if (p) {
      // Reconexão: fecha conexões antigas do mesmo jogador.
      for (const c of conns) {
        if (c !== entry && c.pid === p.id) {
          c.pid = null;
          c.conn.send({ t: 'kick', reason: 'replaced', msg: 'Você entrou na sala por outra aba ou aparelho.' });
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
    p.gone = false;
    entry.pid = p.id;
    company = true;
    entry.conn.send({ t: 'welcome', playerId: p.id, epoch });
    if (chat.length) entry.conn.send({ t: 'chat', items: chat.slice(-20), old: true });
    broadcastLobby();
    if (runner) entry.conn.send({ ...packState(redactFor(runner.full, p.id), [], runner.left), gid });
  }

  function onAct(entry, action) {
    if (!entry.pid) return;
    if (!runner) { entry.conn.send({ t: 'err', msg: 'A partida ainda não começou.' }); return; }
    try {
      checkPublicAction(action); // convidado nunca usa force
      runner.apply(entry.pid, action);
    } catch (e) {
      entry.conn.send({ t: 'err', msg: e.message });
    }
  }

  function onChat(entry, msg) {
    if (!entry.pid) return;
    try { say(entry.pid, msg); } catch (e) { entry.conn.send({ t: 'err', msg: e.message }); }
  }

  // Batimento: detecta convidados que sumiram (ex.: Safari em segundo plano).
  const heartbeat = setInterval(() => {
    const now = Date.now();
    for (const c of conns) {
      if (now - c.lastSeen > SILENCE_MS) c.conn.close();
      else c.conn.send({ t: 'ping' });
    }
    // Alguém está fora: talvez quem tenha caído seja este aparelho, e já exista outra sala.
    if (playing() && now - lastCheck > Math.min(checkMovedMs * 2 ** Math.min(checks, 3), 120_000)
      && players.some((p) => p.id !== me && !p.isBot && !p.online)) checkMoved();
  }, Math.min(PING_MS, checkMovedMs));
  if (heartbeat.unref) heartbeat.unref();

  // No iPhone, sair do navegador (para mandar o convite, por exemplo) derruba a sala no servidor.
  // Ao voltar, ela é registrada de novo na hora, para quem está esperando conseguir entrar.
  let awayAt = null;
  const onPresence = (e) => {
    const d = globalThis.document;
    if (d && d.visibilityState === 'hidden') { if (awayAt == null) awayAt = Date.now(); return; }
    const away = awayAt == null ? 0 : Date.now() - awayAt;
    awayAt = null;
    if (!closing && listener && listener.wake && (away > 2000 || (e && (e.type === 'online' || e.persisted)))) listener.wake();
    if (away > TAKEOVER_MS / 2 || (e && e.type === 'online')) { checks = 0; checkMoved(); }
  };
  const presence = [[globalThis.document, 'visibilitychange'], [globalThis, 'pageshow'], [globalThis, 'online']]
    .filter(([o]) => o && typeof o.addEventListener === 'function');
  presence.forEach(([o, n]) => o.addEventListener(n, onPresence));

  const playing = () => !!runner && runner.full.turn.phase !== 'over';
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
      if (closing) throw new Error('A sala mudou de dono. Voltando…');
      if (!runner) throw new Error('A partida ainda não começou.');
      checkPublicAction(action);
      runner.apply(me, action);
      return true;
    }),
    // Brincadeira do dono da sala (js/truques.js). Não existe para convidados.
    trick: hostOnly((cmd) => {
      if (closing || !runner) throw new Error('A partida ainda não começou.');
      if (runner.trick(me, cmd)) broadcastState([]);
      else save();
      return true;
    }),
    get tricks() { return playing() && !closing ? tricksOf(runner.full, me) : null; },
    // Mapa, tempo e modo: na sala de espera ou entre uma partida e outra.
    setMode: hostOnly((m) => {
      if (playing()) throw new Error('A partida já começou.');
      if (m !== 'objetivos' && m !== 'dominacao') throw new Error('Modo de jogo inválido.');
      mode = m;
      broadcastLobby();
      return true;
    }),
    setMap: hostOnly((id) => {
      if (playing()) throw new Error('A partida já começou.');
      if (!validMap(id)) throw new Error('Mapa inválido.');
      mapId = id;
      broadcastLobby();
      return true;
    }),
    setTurnLimit: hostOnly((n) => {
      if (playing()) throw new Error('A partida já começou.');
      if (!validLimit(n)) throw new Error('Tempo por turno inválido.');
      turnLimit = n;
      broadcastLobby();
      return true;
    }),
    setFast(v) { fast = !!v; if (runner) runner.setFast(fast); },
    get messages() { return chat; },
    chat: hostOnly((text) => say(me, { text })),
    react: hostOnly((react) => say(me, { react })),
    // Nome de quem fica com a sala se o anfitrião sair agora (null: a sala fecha).
    get heir() {
      const c = !closing && playing() ? heirsNow()[0] : null;
      return c ? players.find((p) => p.id === c.pid).name : null;
    },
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
          c.conn.send({ t: 'kick', reason: 'removed', msg: runner ? 'O anfitrião passou seu lugar para o computador.' : 'Você foi removido da sala.' });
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
        runner.botTookOver();
        broadcastState([]);
      }
      broadcastLobby();
      return true;
    }),
    // Também serve para "Nova partida nesta sala": se a anterior acabou, recria o jogo
    // com os mesmos jogadores (os convidados recebem o novo estado e voltam ao jogo).
    start: hostOnly(() => {
      if (playing()) throw new Error('A partida já começou.');
      if (players.length < 2) throw new Error('São precisos pelo menos 2 jogadores.');
      if (runner) { runner.stop(); runner = null; }
      // Quem saiu na tela final fica fora; se faltar gente, o computador assume o lugar.
      const staying = players.filter((x) => !x.gone);
      if (staying.length >= 2) players = staying;
      else for (const x of players) if (x.gone) Object.assign(x, { isBot: true, token: null, online: true, offlineSince: null, gone: false });
      gid = `${Math.min(matchNo(gid) + 1, 999999)}-${randomToken()}`;
      startRunner(createGame({
        players: players.map(({ id, name: n, isBot }) => ({ id, name: n, isBot })),
        mode,
        mapId,
        seed: randomSeed(),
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
    // Com a partida em andamento e alguém conectado, a sala passa para essa pessoa e o lugar de
    // quem saiu fica guardado. Sem ninguém (ou com closeRoom), a sala fecha para todos.
    // Devolve uma promessa que termina quando a entrega acaba.
    leave({ closeRoom = false } = {}) {
      if (closing) return Promise.resolve();
      let done = Promise.resolve();
      if (!closeRoom && playing() && reserves().length) done = handOver();
      else {
        shutDown(() => ({ t: 'kick', reason: 'closed', msg: 'O anfitrião fechou a sala.' }));
        // Assumiu e ninguém apareceu: a sala de antes pode ter voltado; o lugar nela continua guardado.
        if (!company) keepSeat(epoch - 1);
      }
      setStatus('offline');
      return done;
    },
  };

  if (canResume && saved.full) {
    startRunner(saved.full);
    session.state = withDeadline(redactFor(saved.full, me), runner.left);
    runner.scheduleBot();
  }
  save();
  accepting = true;
  if (canResume && !takeover) setTimeout(checkMoved, 0); // voltou depois de fechar a página
  return session;
}

// ---------- convidado ----------

export async function joinRoom(rawCode, { name, transport, reconnectWindowMs = RECONNECT_WINDOW_MS, waitMs = 0, onWaiting = () => {}, cancelled = () => false, takeoverMs = TAKEOVER_MS, probeMs = 12_000, hostOptions = {} } = {}) {
  const code = normalizeCode(rawCode);
  if (!code) throw new Error('Código inválido. São 5 letras.');
  const t = transport || createRoomTransport();
  const ev = createEmitter();

  const savedGuest = store.get(STORE_GUEST);
  const hadSeat = !!(savedGuest && savedGuest.code === code && savedGuest.token);
  let token = hadSeat ? savedGuest.token : randomToken();
  let seat = hadSeat && typeof savedGuest.pid === 'string' ? savedGuest.pid : null; // lugar já conquistado nesta sala
  const myName = cleanName(name, savedGuest && savedGuest.name) || 'Jogador';
  // O token só é gravado depois do 'welcome' (não apaga o lugar guardado de outra sala
  // por causa de uma tentativa que falhou) e é apagado no fim da partida ou se removido.
  let remembered = false;
  let epoch = savedGuest && savedGuest.code === code && validEpoch(savedGuest.epoch) ? savedGuest.epoch : 0;
  const remember = () => {
    if (remembered) return;
    remembered = true;
    store.set(STORE_GUEST, { code, name: myName, pid: seat, token, epoch });
  };
  const forget = () => {
    remembered = false;
    const s = store.get(STORE_GUEST);
    if (s && s.code === code && s.token === token) store.remove(STORE_GUEST);
  };

  let conn = null;
  let left = false;
  let lastMsg = Date.now();
  let reconnecting = false;
  let kicked = false;
  let backup = null; // { rank, data }: cópia da partida, se este aparelho for reserva
  let lostAt = null; // desde quando o dono da sala não responde (com este aparelho acordado)
  let misses = 0; // buscas completas, desde então, em que a sala não estava lá
  let inherited = false; // o dono entregou a sala a este aparelho
  let asking = false; // conferindo, antes de assumir, se a sala voltou
  let taking = false; // assumindo a sala agora
  let gid = null; // identidade da partida vista
  const messages = [];

  const inRunningGame = () => !!(session.state && session.state.turn && session.state.turn.phase !== 'over');

  const session = {
    code,
    isHost: false,
    me: null,
    lobby: { players: [], mode: 'objetivos', mapId: MAPS[0].id, turnLimit: 0 },
    state: null,
    status: 'conectando',
    inviteHash: `#sala-${code}`,
    on: ev.on,
    send(action) {
      if (!conn) { ev.emit('error', 'Sem conexão com o anfitrião. Tentando reconectar…'); return false; }
      conn.send({ t: 'act', action });
      return true;
    },
    messages,
    chat: (text) => talk({ t: 'chat', text: cleanChat(text) }),
    react: (react) => talk({ t: 'chat', react }),
    // O dono sumiu e este aparelho tem a cópia em dia: pode assumir a sala.
    canTakeOver: false,
    takeOver,
    setMode: () => hostOnlyError(),
    setMap: () => hostOnlyError(),
    setTurnLimit: () => hostOnlyError(),
    addBot: () => hostOnlyError(),
    removePlayer: () => hostOnlyError(),
    start: () => hostOnlyError(),
    skipOffline: () => hostOnlyError(),
    reconnect: () => { if (!conn && !left) { kicked = false; reconnectLoop(); } },
    // Sair pelo menu com a partida em andamento guarda o lugar (token e sala salvos):
    // dá para voltar pela tela inicial. Antes de começar (ou no fim), libera o lugar.
    leave() {
      if (left) return;
      left = true;
      clearInterval(watchdog);
      clearInterval(lostTimer);
      removeWakeListeners();
      const keepSeat = inRunningGame();
      const c = conn;
      conn = null;
      if (c) {
        if (!keepSeat && !kicked) c.send({ t: 'bye' });
        setTimeout(() => c.close(), keepSeat ? 0 : 200);
      }
      if (!keepSeat && !kicked) forget();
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

  function talk(msg) {
    if (msg.t === 'chat' && msg.react === undefined && !msg.text) return false;
    if (!conn) { ev.emit('error', 'Sem conexão com a sala. A mensagem não foi enviada.'); return false; }
    conn.send(msg);
    return true;
  }

  // A cópia só serve se for exatamente a última jogada vista: assumir nunca volta a partida atrás.
  const backupFresh = () => !!backup && inRunningGame() && backup.data.full.seq === session.state.seq;

  function updateTakeover() {
    const can = !left && !kicked && !taking && !asking && !conn && lostAt != null && backupFresh()
      && (inherited || (misses >= 2 && Date.now() - lostAt >= takeoverMs * (backup.rank + 1)));
    if (can === session.canTakeOver) return;
    session.canTakeOver = can;
    ev.emit('takeover', can);
  }

  // Vira o dono da sala, no endereço seguinte. Devolve a sessão de anfitrião; esta aqui termina.
  async function takeOver() {
    if (taking || asking || left || !backupFresh() || conn) throw new Error('Não dá para assumir a sala agora.');
    let host;
    try {
      let at = epoch + 1;
      // Última conferência, com a busca normal ainda correndo: se a sala respondeu, é só voltar para ela.
      if (!inherited && seat) {
        asking = true;
        updateTakeover();
        const around = [epoch, ...nearby(epoch, 1)];
        const found = await Promise.all(around.map((k) => probe(t, code, k, seat, token, probeMs)));
        asking = false;
        if (left) throw new Error('Você saiu da sala.');
        if (conn || found.some((g) => g && !behind(g))) throw new Error('A sala voltou. Reconectando…');
        while (found[around.indexOf(at)]) at += 1; // endereço ocupado por uma cópia atrasada desta partida
      }
      if (!backupFresh()) throw new Error('Não dá para assumir a sala agora.');
      taking = true;
      updateTakeover();
      host = await createHost({ ...hostOptions, transport: t, resume: false, takeover: { ...structuredClone(backup.data), code, epoch: at, me: session.me } });
    } catch (e) {
      asking = false;
      taking = false;
      inherited = false;
      misses = 0;
      if (lostAt != null) lostAt = Date.now(); // dá tempo de achar quem assumiu antes de oferecer de novo
      searchFrom = Date.now(); // a busca que já corre ganha uma janela nova
      if (!left && !conn) reconnectLoop();
      throw e;
    }
    if (left) { host.leave({ closeRoom: true }); throw new Error('Você saiu da sala.'); }
    for (const m of messages) host.messages.push(m);
    left = true;
    clearInterval(watchdog);
    clearInterval(lostTimer);
    removeWakeListeners();
    if (conn) { conn.close(); conn = null; }
    store.remove(STORE_GUEST);
    return host;
  }

  // Conecta e faz o "hello"; resolve quando chega o welcome.
  // Sala que não serve para voltar: cópia atrasada desta partida ou, em endereço antigo, outra partida.
  function behind(g) {
    if (!session.state || !gid) return false;
    if (g.gid !== gid) return (matchNo(g.gid) - matchNo(gid) || g.epoch - epoch) < 0;
    if (g.epoch < epoch) return g.seq <= session.state.seq;
    return g.seq < session.state.seq && backupFresh(); // sem cópia para assumir, melhor uma jogada a menos do que ficar de fora
  }

  // Bate num endereço. Com lugar guardado, só se apresenta a uma sala que prove conhecer o token.
  async function knock(k) {
    const c = await t.connect(roomId(code, k));
    if (!seat || !canProve()) return { c, hello: { t: 'hello', name: myName, token } };
    const g = await greet(c, seat, token);
    if (g && g.proven && !behind(g)) return { c, checked: true, hello: { t: 'hello', name: myName, sig: g.sig } };
    c.close();
    if (g && !g.proven && k === epoch) throw Object.assign(new Error('A sala não reconhece este lugar.'), { code: 'unproven' });
    throw Object.assign(new Error(g ? 'Sala não encontrada. Confira o código.' : 'A sala não respondeu.'), g ? { code: 'peer-unavailable' } : {});
  }

  // `n`: número da tentativa; a partir da segunda procura também nos endereços das trocas de dono.
  async function connectOnce(n = 0) {
    const { c, hello, fresh, checked } = await firstOf([epoch, ...nearby(epoch, n)].map(knock), (x) => x.c.close())
      .catch(async (e) => {
        // O lugar só é dado como perdido depois de procurar a sala também nos endereços vizinhos.
        if (e.code !== 'unproven' || n === 0) throw e;
        if (inRunningGame()) throw Object.assign(new Error('Seu lugar nesta sala não está mais disponível.'), { fatal: true });
        const other = randomToken(); // entra como gente nova, se couber
        return { c: await t.connect(roomId(code, epoch)), fresh: other, hello: { t: 'hello', name: myName, token: other } };
      });
    if (cancelled()) { c.close(); throw new Error('Entrada cancelada.'); } // nem se apresenta: não mexe no lugar guardado
    return new Promise((resolve, reject) => {
      let welcomed = false;
      const timer = setTimeout(() => { reject(new Error('A sala não respondeu.')); c.close(); }, 10000);
      c.onMessage((msg) => {
        lastMsg = Date.now();
        if (!isPlainObject(msg)) return;
        if (msg.t === 'welcome') {
          welcomed = true;
          clearTimeout(timer);
          if (left) {
            // Saiu enquanto reconectava: não regrava a sala e libera o lugar (o anfitrião ignora se há partida).
            c.send({ t: 'bye' });
            setTimeout(() => c.close(), 200);
            reject(new Error('Você saiu da sala.'));
            return;
          }
          if (!checked && validEpoch(msg.epoch) && msg.epoch < epoch) { // dono antigo, que ainda não sabe que a sala mudou
            reject(new Error('A sala mudou de dono.'));
            c.close();
            return;
          }
          if (validEpoch(msg.epoch) && msg.epoch !== epoch) { epoch = msg.epoch; remembered = false; }
          if (fresh) { token = fresh; remembered = false; }
          if (seat !== msg.playerId) { seat = msg.playerId; remembered = false; }
          session.me = msg.playerId;
          remember();
          resolve(c);
        } else if (msg.t === 'moved' && !welcomed) c.close();
        else if ((msg.t === 'err' || msg.t === 'kick') && !welcomed) {
          clearTimeout(timer);
          const e = new Error(msg.msg);
          e.fatal = true;
          reject(e);
          c.close();
        } else if (welcomed) onMessage(c, msg);
      });
      c.onClose(() => {
        clearTimeout(timer);
        if (!welcomed) reject(new Error('A conexão caiu antes de entrar na sala.'));
        else if (conn === c) { conn = null; if (!left && !kicked) { lostAt = Date.now(); misses = 0; reconnectLoop(); } }
      });
      c.send(hello);
    });
  }

  function follow(to) {
    if (!validEpoch(to) || to === epoch) return;
    epoch = to;
    remembered = false;
    if (session.me && !left && !kicked) remember();
  }

  function onChat(items, old) {
    if (!Array.isArray(items)) return;
    for (const m of items.slice(-CHAT_KEEP)) {
      if (!isPlainObject(m) || typeof m.id !== 'string' || typeof m.who !== 'string' || messages.some((x) => x.id === m.id)) continue;
      const text = cleanChat(m.text);
      const react = REACTIONS.includes(m.react) ? m.react : null;
      if (!text && !react) continue;
      const item = { id: m.id, who: m.who, ...(text ? { text } : { react }) };
      messages.push(item);
      if (messages.length > CHAT_KEEP) messages.shift();
      ev.emit('chat', item, !!old);
    }
  }

  function onMessage(c, msg) {
    if (msg.t === 'ping') c.send({ t: 'pong' });
    else if (msg.t === 'chat') onChat(msg.items, msg.old);
    else if (msg.t === 'backup') backup = usableBackup(msg.data) ? { rank: msg.rank === 1 ? 1 : 0, data: msg.data } : null;
    else if (msg.t === 'moved') { follow(msg.epoch); c.close(); }
    else if (msg.t === 'inherit') { // o dono saiu e deixou a sala com este aparelho
      if (!usableBackup(msg.data)) return;
      c.send({ t: 'got' });
      backup = { rank: 0, data: msg.data };
      inherited = true;
      const from = (session.lobby.players.find((p) => p.id === session.lobby.host) || {}).name || 'O anfitrião';
      conn = null;
      lostAt = Date.now();
      setStatus('reconectando');
      ev.emit('inherit', { from });
    }
    else if (msg.t === 'lobby') { session.lobby = msg.lobby; ev.emit('lobby', msg.lobby); }
    else if (msg.t === 'state' && msg.state && msg.state.turn) {
      if (msg.state.v !== STATE_VERSION || !validMap(msg.state.mapId)) {
        ev.emit('error', 'O anfitrião usa outra versão do jogo. Recarregue a página.');
        return;
      }
      if (typeof msg.gid === 'string') gid = msg.gid;
      session.state = withDeadline(msg.state, msg.left);
      // Fim da partida: o lugar não precisa mais ser guardado. Nova partida: volta a guardar.
      if (msg.state && msg.state.turn && msg.state.turn.phase === 'over') forget();
      else if (!left && !kicked) remember();
      ev.emit('state', msg.state, msg.events || []);
    } else if (msg.t === 'err') ev.emit('error', msg.msg);
    else if (msg.t === 'kick') {
      // Removido, sala fechada ou substituído por outra aba: não tenta reconectar.
      // Trocado por outra aba: o token continua valendo para a aba nova.
      kicked = true;
      backup = null;
      if (msg.reason !== 'replaced') forget();
      ev.emit('error', msg.msg);
      setStatus('offline');
      ev.emit('kicked', { msg: msg.msg, reason: msg.reason || 'removed' });
    }
  }

  let searchFrom = 0; // começo da janela de reconexão
  async function reconnectLoop() {
    if (reconnecting || left || taking) return;
    reconnecting = true;
    setStatus('reconectando');
    searchFrom = Date.now();
    let wait = 1000;
    let tries = 0;
    // Enquanto houver a oferta de assumir, continua procurando: o dono pode voltar.
    while (!left && !taking && !kicked && (session.canTakeOver || asking || Date.now() - searchFrom < reconnectWindowMs)) {
      try {
        // Também procura a sala no endereço seguinte, caso outra pessoa tenha assumido.
        const c = await connectOnce(tries);
        tries += 1;
        if (left || taking) { c.close(); break; }
        conn = c;
        lostAt = null;
        misses = 0;
        reconnecting = false;
        updateTakeover();
        setStatus('online');
        return;
      } catch (e) {
        tries += 1;
        if (taking) break;
        if (e.code === 'peer-unavailable') misses += 1;
        if (e.fatal) { backup = null; lostAt = null; updateTakeover(); } // recusado: a sala está no ar
        if (e.fatal) { ev.emit('error', e.message); break; }
        const rest = reconnectWindowMs - (Date.now() - searchFrom);
        await sleep(rest > 0 ? Math.min(wait, rest) : wait); // passada a janela, só segue se houver a oferta
        wait = Math.min(wait * 2, 8000);
      }
    }
    reconnecting = false;
    if (!left && !taking) {
      setStatus('offline');
      ev.emit('error', 'Conexão perdida com o anfitrião.');
    }
  }

  // Silêncio longo = conexão morta (o anfitrião manda ping a cada 4 s).
  const watchdog = setInterval(() => {
    if (conn && Date.now() - lastMsg > SILENCE_MS) conn.close();
  }, PING_MS);
  if (watchdog.unref) watchdog.unref();
  // Só conta o tempo com este aparelho acordado: se o temporizador ficou parado, quem dormiu foi ele.
  let lastTick = Date.now();
  const asleep = () => { if (lostAt != null && !inherited) { lostAt = Date.now(); misses = 0; } };
  const lostTimer = setInterval(() => {
    const now = Date.now();
    if (now - lastTick > 5000) asleep();
    lastTick = now;
    updateTakeover();
  }, Math.min(1000, Math.max(20, takeoverMs / 4)));
  if (lostTimer.unref) lostTimer.unref();

  // Safari volta do segundo plano (visibilitychange/pageshow) ou a rede volta ('online'):
  // reconecta sozinho, mesmo depois de ter desistido (status 'offline').
  function onWake() {
    if (left || kicked) return;
    const doc = globalThis.document;
    if (doc && doc.visibilityState === 'hidden') return;
    if (!conn) { asleep(); updateTakeover(); reconnectLoop(); }
    else if (Date.now() - lastMsg > PING_MS * 2) conn.close();
  }
  const doc = globalThis.document;
  const win = typeof globalThis.addEventListener === 'function' ? globalThis : null;
  if (doc && doc.addEventListener) doc.addEventListener('visibilitychange', onWake);
  if (win) { win.addEventListener('pageshow', onWake); win.addEventListener('online', onWake); }
  function removeWakeListeners() {
    if (doc && doc.removeEventListener) doc.removeEventListener('visibilitychange', onWake);
    if (win) { win.removeEventListener('pageshow', onWake); win.removeEventListener('online', onWake); }
  }

  try {
    // A sala pode estar fora por um instante (anfitrião no WhatsApp mandando o convite): insiste.
    const started = Date.now();
    for (let n = 0; ; n++) {
      try { conn = await connectOnce(n); break; } catch (e) {
        if (e.code === 'unproven' && n === 0 && !cancelled()) continue; // procura nos vizinhos antes de entrar como gente nova
        if (e.fatal || cancelled() || Date.now() - started > waitMs) throw e;
        onWaiting(e);
        await sleep(1500);
        if (cancelled()) throw e;
      }
    }
    if (cancelled()) { conn.send({ t: 'bye' }); const c = conn; setTimeout(() => c.close(), 200); conn = null; if (!hadSeat) forget(); throw new Error('Entrada cancelada.'); }
  } catch (e) {
    left = true;
    clearInterval(watchdog);
    clearInterval(lostTimer);
    removeWakeListeners();
    throw e;
  }
  setStatus('online');
  return session;
}

// ---------- modo local (mesmo aparelho e/ou contra bots) ----------

export function createLocal({ names = ['Jogador 1'], bots = 1, mode = 'objetivos', mapId = MAPS[0].id, turnLimit = 0, seed, botDelay = BOT_DELAY } = {}) {
  const humans = names.map((n, i) => ({ id: `p${i + 1}`, name: cleanName(n, `Jogador ${i + 1}`), isBot: false }));
  const total = humans.length + bots;
  if (total < 2 || total > MAX_PLAYERS) throw new Error('A partida precisa de 2 a 6 jogadores.');
  const players = [
    ...humans,
    ...Array.from({ length: bots }, (_, i) => ({ id: `p${humans.length + i + 1}`, name: `Computador ${i + 1}`, isBot: true })),
  ];
  if (!validMap(mapId)) throw new Error('Mapa inválido.');
  if (!validLimit(turnLimit)) throw new Error('Tempo por turno inválido.');
  const ev = createEmitter();
  let viewer = humans.length ? humans[0].id : null; // de quem os segredos aparecem

  const session = {
    code: null,
    isHost: true,
    me: null,
    viewer,
    lobby: { players: players.map((p) => ({ ...p, online: true, offlineSince: null })), mode, mapId, turnLimit },
    state: null,
    status: 'online',
    on: ev.on,
    send(action) {
      const cur = runner.full.players[runner.full.turn.idx];
      if (cur.isBot) { ev.emit('error', 'Aguarde a vez do computador.'); return false; }
      try {
        checkPublicAction(action);
        runner.apply(cur.id, action);
        return true;
      } catch (e) {
        ev.emit('error', e.message);
        return false;
      }
    },
    setMode: () => notLocal(),
    setMap: () => notLocal(),
    setTurnLimit: () => notLocal(),
    setFast: (v) => runner.setFast(v),
    // Vários no mesmo aparelho: o relógio só começa quando a pessoa confirma que é ela.
    beginTurn() {
      if (humans.length < 2 || runner.deadline != null || !turnLimit) return;
      runner.startClock();
      refresh([]);
    },
    addBot: () => notLocal(),
    removePlayer: () => notLocal(),
    start: () => true, // a partida local já começa criada
    skipOffline: () => false,
    leave() { runner.stop(); },
  };

  // Truques só com uma pessoa no aparelho: com mais gente, não há um dono.
  if (humans.length === 1) {
    const { id } = humans[0];
    session.trick = (cmd) => {
      try { if (runner.trick(id, cmd)) refresh([]); return true; } catch (e) { ev.emit('error', e.message); return false; }
    };
    Object.defineProperty(session, 'tricks', { get: () => (runner.full.turn.phase === 'over' ? null : tricksOf(runner.full, id)) });
  }

  function notLocal() {
    ev.emit('error', 'Não disponível no modo local.');
    return false;
  }

  function refresh(events) {
    const full = runner.full;
    const cur = full.players[full.turn.idx];
    if (!cur.isBot) viewer = cur.id;
    session.viewer = viewer;
    session.state = withDeadline(redactFor(full, viewer), runner.left);
    ev.emit('state', session.state, compactEvents(events));
  }

  const runner = createRunner({
    full: createGame({ players, mode, mapId, seed: seed == null ? randomSeed() : seed }),
    botDelay,
    turnLimit,
    manualClock: humans.length > 1,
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
