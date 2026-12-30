// Conquista das Américas — regras puras e determinísticas + bot (versão 2, docs/SPEC-V2.md).
// `seed`: 4 inteiros de 32 bits (net.js) ou um número (testes).
// Nenhuma função aqui usa Math.random, data/hora ou muta o estado recebido.
// Tudo é genérico: o mapa vem de state.mapId (js/maps/index.js).

import { MAPS, getMap } from './maps/index.js';
import { PLAYER_COLORS, CARD_SYMBOLS, TRADE_VALUES } from './constants.js';

export const STATE_VERSION = 2;
export const JOKER = 'coringa';
const JOKERS = 2;
export const LOG_MAX = 60;
const MAX_DICE = 3;

const mapOf = (state) => getMap(state.mapId);
const terrsOf = (map) => map.data.TERRITORIES;
const hasTerr = (map, id) => typeof id === 'string' && Object.hasOwn(map.terr, id);

// ---------- RNG (sfc32: 128 bits de estado, guardados em state.rng como 4 inteiros) ----------
// 32 bits não bastam: a distribuição pública dos territórios permitiria testar todas as sementes
// e descobrir objetivos, cartas e dados. O anfitrião semeia com 128 bits de crypto.

const isWord = (n) => Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
export const validRng = (r) => Array.isArray(r) && r.length === 4 && r.every(isWord);

// Aceita 4 inteiros de 32 bits (partida real) ou um número (testes determinísticos).
export function makeRng(seed) {
  let x = Number(seed) >>> 0;
  const rng = validRng(seed) ? [...seed] : Array.from({ length: 4 }, () => { // espalha o número (splitmix32)
    x = (x + 0x9e3779b9) >>> 0;
    let z = Math.imul(x ^ (x >>> 16), 0x21f0aaad);
    z = Math.imul(z ^ (z >>> 15), 0x735a2d97);
    return (z ^ (z >>> 15)) >>> 0;
  });
  for (let i = 0; i < 15; i++) stepRng(rng);
  return rng;
}

function stepRng(r) {
  const [a, b, c, d] = r;
  const out = (a + b + d) >>> 0;
  r[0] = (b ^ (b >>> 9)) >>> 0;
  r[1] = (c + (c << 3)) >>> 0;
  r[2] = (((c << 21) | (c >>> 11)) + out) >>> 0;
  r[3] = (d + 1) >>> 0;
  return out;
}

const nextRandom = (state) => stepRng(state.rng) / 4294967296;

function randInt(state, n) {
  return Math.floor(nextRandom(state) * n);
}

function shuffle(state, arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = randInt(state, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------- Probabilidades dos dados (memorizadas) ----------

const lossCache = new Map();

// Chance de o atacante perder 0, 1, 2… exércitos numa rolagem de `a` dados contra `d`.
// Enumera todas as faces uma única vez por combinação.
export function lossOdds(a, d) {
  const key = a * 10 + d;
  if (lossCache.has(key)) return lossCache.get(key);
  const pairs = Math.min(a, d);
  // Todas as mãos ordenadas de n dados, com a quantidade de vezes que aparecem.
  const hands = (n) => {
    const out = new Map();
    const rec = (faces) => {
      if (faces.length === n) {
        const k = [...faces].sort((x, y) => y - x).join('');
        out.set(k, (out.get(k) || 0) + 1);
        return;
      }
      for (let f = 1; f <= 6; f++) rec([...faces, f]);
    };
    rec([]);
    return [...out].map(([k, w]) => [[...k].map(Number), w]);
  };
  const counts = Array(pairs + 1).fill(0);
  const defense = hands(d);
  for (const [ra, wa] of hands(a)) {
    for (const [rd, wd] of defense) {
      let lost = 0;
      for (let i = 0; i < pairs; i++) if (ra[i] <= rd[i]) lost++;
      counts[lost] += wa * wd;
    }
  }
  const total = 6 ** (a + d);
  const odds = counts.map((c) => c / total);
  lossCache.set(key, odds);
  return odds;
}

const CHANCE_MAX = 300; // até aqui a conta é exata; acima, aproximação normal
const chanceRows = [[], [], [], []]; // chanceRows[dados][a][d]
// Correção do fim da batalha (menos dados de cada lado), ajustada contra a tabela exata até 1000:
// o erro da aproximação fica abaixo de 0,6 ponto percentual.
const END_SHIFT = [0, -1, -0.7, -0.1];

// Chance de conquistar atacando até o fim com `dice` dados (menos quando a origem não tem para tanto):
// `a` exércitos na origem contra `d` na defesa.
export function conquerChance(a, d, dice = MAX_DICE) {
  if (d <= 0) return 1;
  if (a < 2) return 0;
  if (Math.max(a, d) > CHANCE_MAX) return approxChance(a, d, dice);
  const rows = chanceRows[dice];
  for (let i = 2; i <= a; i++) {
    const row = rows[i] || (rows[i] = [1]);
    for (let j = row.length; j <= d; j++) {
      const odds = lossOdds(Math.min(dice, i - 1), Math.min(MAX_DICE, j));
      const pairs = odds.length - 1;
      let p = 0;
      for (let lost = 0; lost <= pairs; lost++) {
        const left = i - lost;
        const def = j - (pairs - lost);
        p += odds[lost] * (def === 0 ? 1 : left < 2 ? 0 : rows[left][def]);
      }
      row[j] = p;
    }
  }
  return rows[a][d];
}

// Pilhas enormes: cada rolagem tira sempre o mesmo total de exércitos, então o número de rolagens
// é conhecido e as perdas do ataque seguem de perto uma curva normal.
function approxChance(a, d, dice) {
  const odds = lossOdds(dice, MAX_DICE);
  const mean = odds.reduce((s, p, lost) => s + p * lost, 0);
  const variance = odds.reduce((s, p, lost) => s + p * (lost - mean) ** 2, 0);
  const rolls = (a + d) / (odds.length - 1);
  return normalCdf((a - END_SHIFT[dice] - rolls * mean) / Math.sqrt(rolls * variance));
}

function normalCdf(z) {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const tail = ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x) / 2;
  return z < 0 ? tail : 1 - tail;
}

// ---------- Objetivos ----------
// Tipos (R13): regions (com extra 0|1), count (N territórios), count2 (M territórios com 2+), eliminate.
// Os números são frações do mapa. Só com 2 jogadores (cada um já começa com metade da terra)
// as frações sobem e os objetivos de região pedem também um total mínimo: sem isso,
// 29% das partidas simuladas acabavam na rodada 2. Com 3 ou mais não foi preciso.
const SCALE = { count: 0.57, count2: 0.43, total: 0 };
const SCALE_2P = { count: 0.83, count2: 0.69, total: 0.69 };

// Quantos territórios os objetivos exigem neste mapa: { count, count2, total }.
export function missionNumbers(mapId, nPlayers) {
  const n = terrsOf(getMap(mapId)).length;
  const f = nPlayers === 2 ? SCALE_2P : SCALE;
  return { count: Math.round(n * f.count), count2: Math.round(n * f.count2), total: Math.round(n * f.total) };
}

const joinNames = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`);

function countMission(state) {
  const { count } = missionNumbers(state.mapId, state.players.length);
  return { id: 'terr', type: 'count', count, text: `Ter ${count} territórios.` };
}

function buildMission(state, def, playerId) {
  const map = mapOf(state);
  const nums = missionNumbers(state.mapId, state.players.length);
  if (def.type === 'regions') {
    const names = joinNames(def.regions.map((r) => map.region[r].name));
    let text = `Controlar por inteiro: ${names}`;
    if (def.extra) text += ', mais uma região à sua escolha';
    if (nums.total) text += `. E ter pelo menos ${nums.total} territórios no total`;
    return { id: def.id, type: 'regions', regions: [...def.regions], extra: def.extra ? 1 : 0, total: nums.total, text: `${text}.` };
  }
  if (def.type === 'count2') {
    return { id: 'terr2', type: 'count2', count: nums.count2, text: `Ter ${nums.count2} territórios com 2 ou mais exércitos em cada.` };
  }
  if (def.type === 'eliminate' && def.targetId !== playerId) {
    const target = findPlayer(state, def.targetId);
    if (target) return { id: 'elim', type: 'eliminate', targetId: target.id, text: `Eliminar ${target.name}.` };
  }
  return countMission(state);
}

function missionDone(state, p) {
  const m = p.mission;
  if (!m) return false;
  const mine = territoriesOf(state, p.id);
  if (m.type === 'eliminate') {
    const target = findPlayer(state, m.targetId);
    if (!target || target.id === p.id) return mine.length >= countMission(state).count;
    return !target.alive && target.eliminatedBy === p.id;
  }
  if (m.type === 'regions') {
    if (!m.regions.every((r) => ownsRegion(state, p.id, r))) return false;
    if (mine.length < (m.total || 0)) return false;
    if (!m.extra) return true;
    const others = mapOf(state).data.REGIONS.filter((r) => !m.regions.includes(r.id) && ownsRegion(state, p.id, r.id));
    return others.length >= m.extra;
  }
  if (m.type === 'count2') return mine.filter((t) => state.armies[t] >= 2).length >= m.count;
  return m.type === 'count' && mine.length >= m.count;
}

// ---------- Utilidades de leitura ----------

function findPlayer(state, id) {
  return state.players.find((p) => p.id === id) || null;
}

function currentPlayer(state) {
  return state.players[state.turn.idx];
}

function territoriesOf(state, pid) {
  return terrsOf(mapOf(state)).filter((t) => state.owner[t.id] === pid).map((t) => t.id);
}

function ownsRegion(state, pid, regionId) {
  return terrsOf(mapOf(state)).every((t) => t.region !== regionId || state.owner[t.id] === pid);
}

function enemyNeighbors(state, terr) {
  const me = state.owner[terr];
  return mapOf(state).terr[terr].adj.filter((n) => state.owner[n] !== me);
}

function nameOf(state, pid) {
  const p = findPlayer(state, pid);
  return p ? p.name : '?';
}

function terrName(state, id) {
  return mapOf(state).terr[id].name;
}

function log(state, msg) {
  state.log.push({ t: state.seq, msg });
  if (state.log.length > LOG_MAX) state.log.splice(0, state.log.length - LOG_MAX);
}

function fail(msg) {
  throw new Error(msg);
}

function toInt(n, label) {
  const v = Number(n);
  if (!Number.isInteger(v)) fail(`Quantidade inválida de ${label}.`);
  return v;
}

const armiesWord = (n) => (n === 1 ? '1 exército' : `${n} exércitos`);

// ---------- API pública de consulta ----------

export function tradeValue(state) {
  const n = state.trades;
  if (n < TRADE_VALUES.length) return TRADE_VALUES[n];
  return TRADE_VALUES[TRADE_VALUES.length - 1] + 5 * (n - TRADE_VALUES.length + 1);
}

// 3 iguais, 3 diferentes ou qualquer trio com coringa (ele completa uma das duas).
export function isTradeSet(cards) {
  if (!Array.isArray(cards) || cards.length !== 3) return false;
  const syms = cards.map((c) => c && c.sym);
  if (syms.some((s) => s !== JOKER && !CARD_SYMBOLS.includes(s))) return false;
  if (syms.includes(JOKER)) return true;
  const distinct = new Set(syms).size;
  return distinct === 1 || distinct === 3;
}

// Todas as trocas possíveis com a mão (trios de índices).
export function tradeSets(cards) {
  const out = [];
  for (let i = 0; i < cards.length; i++) {
    for (let j = i + 1; j < cards.length; j++) {
      for (let k = j + 1; k < cards.length; k++) {
        if (isTradeSet([cards[i], cards[j], cards[k]])) out.push([i, j, k]);
      }
    }
  }
  return out;
}

// Melhor troca da mão: mais cartas de territórios seus, gastando menos coringas. null se não há.
export function bestTradeSet(state, playerId) {
  const { cards } = findPlayer(state, playerId);
  let best = null;
  let bestScore = -Infinity;
  for (const set of tradeSets(cards)) {
    const score = set.reduce((s, i) => s + (cards[i].terr && state.owner[cards[i].terr] === playerId ? 2 : 0) - (cards[i].sym === JOKER ? 1.5 : 0), 0);
    if (score > bestScore) { bestScore = score; best = set; }
  }
  return best;
}

export function reinforcementsFor(state, playerId) {
  const count = territoriesOf(state, playerId).length;
  const base = Math.max(3, Math.floor(count / 2));
  const regions = mapOf(state).data.REGIONS.filter((r) => ownsRegion(state, playerId, r.id)).map((r) => ({ id: r.id, bonus: r.bonus }));
  const total = base + regions.reduce((s, r) => s + r.bonus, 0);
  return { base, regions, total };
}

// Quantos dos exércitos pendentes cabem neste território (regional da região dele + livres).
export function placeableAt(state, terr) {
  const map = mapOf(state);
  if (state.turn.phase !== 'reinforce' || !hasTerr(map, terr) || state.owner[terr] !== currentPlayer(state).id) return 0;
  return state.turn.free + (state.turn.regional[map.terr[terr].region] || 0);
}

// Territórios do jogador da vez que ainda podem receber exércitos.
export function placeTargets(state) {
  return territoriesOf(state, currentPlayer(state).id).filter((t) => placeableAt(state, t) > 0);
}

export function attackTargets(state, fromId) {
  if (!hasTerr(mapOf(state), fromId) || (state.armies[fromId] || 0) < 2) return [];
  return enemyNeighbors(state, fromId);
}

// Quantos exércitos ainda podem sair do território na fase de movimento (R9):
// fica 1, e quem chegou por movimento neste turno não anda de novo.
export function movableFrom(state, terr) {
  const a = state.armies[terr] || 0;
  return Math.max(0, Math.min(a - 1, a - ((state.turn.arrived || {})[terr] || 0)));
}

export function moveTargets(state, fromId) {
  if (!hasTerr(mapOf(state), fromId) || movableFrom(state, fromId) < 1) return [];
  const me = state.owner[fromId];
  return mapOf(state).terr[fromId].adj.filter((n) => state.owner[n] === me);
}

// O que cada jogador pode ver: sem baralho, descarte nem sorteio, e sem objetivo e cartas
// dos outros (só a contagem). No fim da partida objetivos e cartas são revelados.
export function redactFor(state, playerId) {
  const s = structuredClone(state);
  s.rng = 0;
  s.deck = [];
  s.discard = [];
  delete s.tricks; // nem o dono: ele lê por session.tricks
  if (currentPlayer(s).id !== playerId) delete s.turn.trick;
  if (s.turn.phase === 'over') return s;
  for (const p of s.players) {
    if (p.id === playerId) continue;
    p.cards = p.cards.map(() => null);
    p.mission = null;
  }
  return s;
}

// ---------- Criação ----------

export function createGame({ players, mode = 'objetivos', seed = 1, mapId = MAPS[0].id } = {}) {
  if (!Array.isArray(players) || players.length < 2 || players.length > 6) {
    fail('A partida precisa de 2 a 6 jogadores.');
  }
  if (mode !== 'objetivos' && mode !== 'dominacao') fail('Modo de jogo inválido.');
  if (!MAPS.some((m) => m.id === mapId)) fail('Mapa inválido.');
  const ids = new Set(players.map((p) => p.id));
  if (ids.size !== players.length || players.some((p) => p.id == null || p.id === '')) {
    fail('Cada jogador precisa de um identificador único.');
  }
  const terrs = terrsOf(getMap(mapId));

  const state = {
    v: STATE_VERSION,
    mapId,
    mode,
    rng: makeRng(seed),
    seq: 0,
    // A cor segue a ordem de entrada na sala; a ordem de jogar é sorteada logo abaixo.
    players: players.map((p, i) => ({
      id: String(p.id),
      name: String(p.name || `Jogador ${i + 1}`).slice(0, 24),
      color: PLAYER_COLORS[i].hex,
      colorId: PLAYER_COLORS[i].id,
      isBot: !!p.isBot,
      alive: true,
      eliminatedBy: null,
      cards: [],
      mission: null,
    })),
    owner: {},
    armies: {},
    turn: { idx: 0, round: 1, phase: 'reinforce', free: 0, regional: {}, toPlace: 0, arrived: {}, conquered: false, pending: null, lastRoll: null },
    trades: 0,
    deck: [],
    discard: [],
    winner: null,
    log: [],
  };
  state.players = shuffle(state, state.players);

  // Distribui territórios em rodízio, 1 exército em cada, a partir do último a jogar:
  // quando a conta não fecha, o território que sobra compensa quem joga depois.
  shuffle(state, terrs.map((t) => t.id)).forEach((t, i) => {
    state.owner[t] = state.players[players.length - 1 - (i % players.length)].id;
    state.armies[t] = 1;
  });

  // Uma carta por território (símbolos em proporção igual) + 2 coringas.
  state.deck = shuffle(state, [
    ...terrs.map((t, i) => ({ terr: t.id, sym: CARD_SYMBOLS[i % CARD_SYMBOLS.length] })),
    ...Array.from({ length: JOKERS }, () => ({ terr: null, sym: JOKER })),
  ]);

  if (mode === 'objetivos') {
    const pool = shuffle(state, [
      ...getMap(mapId).data.MISSIONS,
      { type: 'count' },
      { type: 'count2' },
      ...state.players.map((p) => ({ type: 'eliminate', targetId: p.id })),
    ]);
    state.players.forEach((p, i) => { p.mission = buildMission(state, pool[i % pool.length], p.id); });
  }

  log(state, `Partida criada. ${state.players[0].name} começa.`);
  startTurn(state);
  return state;
}

// ---------- Ações ----------

export function applyAction(input, playerId, action) {
  if (!input || !input.turn || input.v !== STATE_VERSION) fail('Estado inválido.');
  if (input.turn.phase === 'over') fail('A partida já terminou.');
  const cur = currentPlayer(input);
  if (!cur || cur.id !== playerId) fail('Não é a sua vez.');
  if (!isPlainObject(action) || typeof action.type !== 'string') fail('Ação inválida.');

  // Só tipos próprios da tabela (nada de 'constructor', 'toString' etc. herdados).
  const handler = Object.hasOwn(HANDLERS, action.type) ? HANDLERS[action.type] : null;
  if (typeof handler !== 'function') fail('Ação desconhecida.');

  const state = structuredClone(input);
  state.seq += 1;
  // Campo temporário: os handlers empurram eventos aqui (nunca sai desta função).
  state._events = [];
  handler(state, cur.id, action);
  const turnPassed = state.turn.idx !== input.turn.idx || state.turn.round !== input.turn.round;
  if (turnPassed) state._events.push({ type: 'turn', who: currentPlayer(state).id });
  // Vitória só a partir da rodada 2 (na rodada 1 ninguém ataca).
  if (input.turn.round > 1) checkVictory(state, cur.id);
  const events = state._events;
  delete state._events;
  return { state, events };
}

function isPlainObject(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

const HANDLERS = {
  place: doPlace,
  trade: doTrade,
  attack: doAttack,
  occupy: doOccupy,
  endAttack: doEndAttack,
  move: doMove,
  endTurn: doEndTurn,
};

const sumValues = (o) => Object.values(o).reduce((s, n) => s + n, 0);

function countToPlace(state) {
  state.turn.toPlace = state.turn.free + sumValues(state.turn.regional);
}

function doPlace(state, pid, a) {
  if (state.turn.phase !== 'reinforce') fail('Agora não é hora de colocar exércitos.');
  if (findPlayer(state, pid).cards.length >= 5) fail('Você tem 5 ou mais cartas: troque antes de colocar exércitos.');
  const map = mapOf(state);
  if (!hasTerr(map, a.terr)) fail('Território inválido.');
  if (state.owner[a.terr] !== pid) fail('Esse território não é seu.');
  const n = a.n == null ? 1 : toInt(a.n, 'exércitos');
  if (n < 1) fail('Coloque pelo menos 1 exército.');
  // Opcional: quantos quem enviou via faltando. Protege de envio repetido ou feito com a tela atrasada.
  if (a.of != null && Number(a.of) !== state.turn.toPlace) fail('A conta mudou enquanto a sala respondia. Confira e coloque de novo.');
  if (n > state.turn.toPlace) fail(`Você só tem ${armiesWord(state.turn.toPlace)} para colocar.`);
  const room = placeableAt(state, a.terr);
  if (n > room) {
    const locked = Object.entries(state.turn.regional).filter(([, k]) => k > 0).map(([r]) => map.region[r].name);
    fail(room ? `Aqui cabem só ${room}. O resto é bônus de ${joinNames(locked)}.` : `Os exércitos que faltam só podem ir para ${joinNames(locked)}.`);
  }
  putArmies(state, pid, a.terr, n);
  log(state, `${nameOf(state, pid)} colocou ${n} em ${terrName(state, a.terr)}.`);
  if (state.turn.toPlace === 0) afterPlacingAll(state, pid);
}

// Usa primeiro o bônus preso à região; o resto sai dos livres.
function putArmies(state, pid, terr, n) {
  const { region } = mapOf(state).terr[terr];
  const { regional } = state.turn;
  const bonus = Math.min(n, regional[region] || 0);
  if (bonus) {
    regional[region] -= bonus;
    if (!regional[region]) delete regional[region];
  }
  state.turn.free -= n - bonus;
  state.armies[terr] += n;
  countToPlace(state);
  state._events.push({ type: 'place', who: pid, terr, n });
}

// Rodada 1 é só colocar: a vez passa sozinha. Depois disso, vai para o ataque.
function afterPlacingAll(state, pid) {
  if (state.turn.round <= 1) endTurn(state, pid);
  else state.turn.phase = 'attack';
}

function doTrade(state, pid, a) {
  if (state.turn.phase !== 'reinforce') fail('Só dá para trocar cartas na fase de reforço.');
  const p = findPlayer(state, pid);
  const idx = Array.isArray(a.cards) ? a.cards.map(Number) : [];
  if (idx.length !== 3 || new Set(idx).size !== 3 || idx.some((i) => !Number.isInteger(i) || i < 0 || i >= p.cards.length)) {
    fail('Escolha 3 cartas diferentes da sua mão.');
  }
  const used = idx.map((i) => p.cards[i]);
  if (!isTradeSet(used)) fail('A troca precisa de 3 símbolos iguais ou 3 diferentes (o coringa completa).');

  const value = tradeValue(state);
  p.cards = p.cards.filter((_, i) => !idx.includes(i));
  state.discard.push(...used);
  state.trades += 1;
  state.turn.free += value;
  state.turn.traded = (state.turn.traded || 0) + value; // só para mostrar a conta do turno
  countToPlace(state);
  // Carta de território que é seu: +2 exércitos direto nele.
  const bonus = used.filter((c) => c.terr && state.owner[c.terr] === pid).map((c) => c.terr);
  for (const t of bonus) state.armies[t] += 2;
  state._events.push({ type: 'trade', who: pid, value, bonus });
  log(state, `${p.name} trocou cartas por ${value} exércitos${bonus.length ? `, com +2 em ${joinNames(bonus.map((t) => terrName(state, t)))}` : ''}.`);
}

function drawCard(state) {
  if (!state.deck.length) {
    state.deck = shuffle(state, state.discard);
    state.discard = [];
  }
  return state.deck.pop() || null; // todas na mão dos jogadores: não há o que comprar
}

// luck: 1 fica com a melhor de duas mãos, -1 com a pior (ver applyTrick), 0 é a rolagem normal.
function rollDice(state, n, luck = 0) {
  const hand = () => Array.from({ length: n }, () => 1 + randInt(state, 6)).sort((x, y) => y - x);
  const one = hand();
  if (!luck) return one;
  const two = hand();
  const sum = (h) => h.reduce((s, x) => s + x, 0);
  return (sum(two) - sum(one)) * luck > 0 ? two : one;
}

function doAttack(state, pid, a) {
  if (state.turn.round <= 1) fail('Na primeira rodada só se coloca exércitos: ninguém ataca.');
  if (state.turn.phase !== 'attack') fail('Agora não é hora de atacar.');
  const map = mapOf(state);
  const { from, to } = a;
  if (!hasTerr(map, from) || !hasTerr(map, to)) fail('Território inválido.');
  if (state.owner[from] !== pid) fail('O ataque precisa sair de um território seu.');
  if (state.owner[to] === pid) fail('Não dá para atacar um território seu.');
  if (!map.terr[from].adj.includes(to)) fail('Os territórios não são vizinhos.');
  if (state.armies[from] < 2) fail('É preciso ter pelo menos 2 exércitos para atacar.');

  const maxDice = Math.min(MAX_DICE, state.armies[from] - 1);
  let dice = a.dice == null ? maxDice : toInt(a.dice, 'dados');
  if (dice < 1 || dice > maxDice) fail(`Escolha de 1 a ${maxDice} dado(s).`);

  const defender = state.owner[to];
  let lostA = 0;
  let lostD = 0;
  const luck = (state.tricks && state.tricks.luck) || {};
  for (;;) {
    const ra = rollDice(state, dice, luck[pid]);
    const rd = rollDice(state, Math.min(MAX_DICE, state.armies[to]), luck[defender]);
    const pairs = Math.min(ra.length, rd.length);
    let lossA = 0;
    for (let i = 0; i < pairs; i++) if (ra[i] <= rd[i]) lossA++; // empate: vence a defesa
    const lossD = pairs - lossA;
    state.armies[from] -= lossA;
    state.armies[to] -= lossD;
    lostA += lossA;
    lostD += lossD;
    state.turn.lastRoll = { a: ra, d: rd, from, to };
    state._events.push({ type: 'roll', from, to, a: ra, d: rd, lossA, lossD });

    if (state.armies[to] === 0) {
      logAttack(state, pid, from, to, defender, lostA, lostD, true);
      conquer(state, pid, from, to, defender, dice);
      return;
    }
    if (!a.blitz || state.armies[from] < 2) break;
    dice = Math.min(dice, state.armies[from] - 1); // continua com os dados escolhidos enquanto der
  }
  logAttack(state, pid, from, to, defender, lostA, lostD, false);
}

// Uma linha por batalha: rolagens seguidas do mesmo ataque somam na mesma linha.
function logAttack(state, pid, from, to, defender, lostA, lostD, won) {
  const key = `${pid}:${from}:${to}`;
  const last = state.log[state.log.length - 1];
  const same = last && last.key === key;
  const a = lostA + (same ? last.a : 0);
  const d = lostD + (same ? last.d : 0);
  if (same) state.log.pop();
  log(state, `${nameOf(state, pid)} ${won ? 'tomou' : 'atacou'} ${terrName(state, to)}, de ${nameOf(state, defender)}${won ? '' : ', sem conquistar'} (perdeu ${a}, derrubou ${d}).`);
  if (!won) Object.assign(state.log[state.log.length - 1], { key, a, d });
}

function conquer(state, pid, from, to, defender, diceUsed) {
  state.owner[to] = pid;
  state.turn.conquered = true;
  // O primeiro exército já entra na conquista: nenhum território com dono fica com 0.
  // `occupy n` é o total que passa (de 1 até os dados usados).
  const max = Math.min(diceUsed, state.armies[from] - 1);
  state.armies[from] -= 1;
  state.armies[to] = 1;
  state._events.push({ type: 'conquer', terr: to, from, by: pid, prev: defender });
  if (max > 1) {
    state.turn.pending = { from, to, min: 1, max };
    state.turn.phase = 'occupy';
  } // com uma só opção não há o que perguntar: segue no ataque

  const { region } = mapOf(state).terr[to];
  if (ownsRegion(state, pid, region)) {
    state._events.push({ type: 'region', region, by: pid });
    log(state, `${nameOf(state, pid)} fechou a região ${mapOf(state).region[region].name}.`);
  }
  if (territoriesOf(state, defender).length === 0) eliminate(state, defender, pid);
}

function eliminate(state, who, by) {
  const dead = findPlayer(state, who);
  const killer = findPlayer(state, by);
  dead.alive = false;
  dead.eliminatedBy = by;
  killer.cards.push(...dead.cards);
  dead.cards = [];
  state._events.push({ type: 'eliminate', who, by });
  log(state, `${killer.name} eliminou ${dead.name}.`);
  // Quem tinha esse alvo e não foi quem eliminou passa a precisar de territórios.
  for (const p of state.players) {
    if (p.alive && p.id !== by && p.mission && p.mission.type === 'eliminate' && p.mission.targetId === who) {
      // `lostTarget` avisa só o dono: o objetivo dos outros é redigido por redactFor.
      p.mission = { ...countMission(state), lostTarget: dead.name };
    }
  }
}

function doOccupy(state, pid, a) {
  if (state.turn.phase !== 'occupy') fail('Não há território para ocupar.');
  const { from, to, min, max } = state.turn.pending;
  const n = toInt(a.n, 'exércitos');
  if (n < min || n > max) fail(`Passe de ${min} a ${max} exércitos.`);
  // O primeiro já entrou na conquista.
  state.armies[from] -= n - min;
  state.armies[to] += n - min;
  state.turn.pending = null;
  state.turn.phase = 'attack';
  state._events.push({ type: 'occupy', who: pid, from, to, n });
}

function doEndAttack(state) {
  if (state.turn.phase !== 'attack') fail('Agora não é a fase de ataque.');
  state.turn.phase = 'move';
}

// Vários movimentos por turno, um de cada vez, só entre vizinhos. Mover encerra os ataques.
function doMove(state, pid, a) {
  const { phase, arrived } = state.turn;
  if (phase !== 'attack' && phase !== 'move') fail('Agora não é hora de mover exércitos.');
  const map = mapOf(state);
  const { from, to } = a;
  if (!hasTerr(map, from) || !hasTerr(map, to)) fail('Território inválido.');
  if (state.owner[from] !== pid || state.owner[to] !== pid) fail('Só dá para mover entre territórios seus.');
  if (from === to) fail('Escolha um destino diferente da origem.');
  if (!map.terr[from].adj.includes(to)) fail('Só dá para mover para um território vizinho.');
  const max = movableFrom(state, from);
  if (max < 1) fail(state.armies[from] > 1 ? 'Esses exércitos já andaram neste turno.' : 'É preciso deixar 1 exército na origem.');
  const n = toInt(a.n, 'exércitos');
  if (n < 1 || n > max) fail(`Mova de 1 a ${armiesWord(max)}.`);
  state.armies[from] -= n;
  state.armies[to] += n;
  arrived[to] = (arrived[to] || 0) + n;
  state.turn.phase = 'move';
  state._events.push({ type: 'move', who: pid, from, to, n });
  log(state, `${nameOf(state, pid)} moveu ${n} de ${terrName(state, from)} para ${terrName(state, to)}.`);
}

// endTurn normal só no ataque/movimento. Com force:true (tempo esgotado, ausente ou bot travado)
// vale em qualquer fase: faz a troca obrigatória, coloca o que falta e ocupa o mínimo.
function doEndTurn(state, pid, a) {
  const { phase } = state.turn;
  if (!a.force) {
    if (phase === 'reinforce') fail('Coloque todos os exércitos antes de encerrar o turno.');
    if (phase === 'occupy') fail('Ocupe o território conquistado antes de encerrar o turno.');
  } else if (phase === 'occupy') {
    doOccupy(state, pid, { n: state.turn.pending.min });
  } else if (phase === 'reinforce') {
    while (findPlayer(state, pid).cards.length >= 5) doTrade(state, pid, { cards: bestTradeSet(state, pid) });
    autoPlace(state, pid);
    log(state, `${nameOf(state, pid)} teve os exércitos colocados automaticamente.`);
  }
  endTurn(state, pid);
}

// Distribui o que falta pelas fronteiras, um a um, respeitando o bônus de cada região.
function autoPlace(state, pid) {
  const map = mapOf(state);
  const mine = territoriesOf(state, pid);
  const spread = (list, total) => {
    const border = list.filter((t) => enemyNeighbors(state, t).length > 0);
    const dest = border.length ? border : list;
    const each = Math.floor(total / dest.length);
    dest.forEach((t, i) => {
      const n = each + (i < total % dest.length ? 1 : 0);
      if (n) putArmies(state, pid, t, n);
    });
  };
  for (const [region, n] of Object.entries(state.turn.regional)) spread(mine.filter((t) => map.terr[t].region === region), n);
  if (state.turn.free) spread(mine, state.turn.free);
}

function endTurn(state, pid) {
  if (state.turn.conquered) {
    const card = drawCard(state);
    if (card) {
      findPlayer(state, pid).cards.push(card);
      state._events.push({ type: 'card', who: pid });
    }
  }
  // Próximo jogador vivo.
  const n = state.players.length;
  let { idx } = state.turn;
  for (let k = 0; k < n; k++) {
    idx = (idx + 1) % n;
    if (idx === 0) state.turn.round += 1;
    if (state.players[idx].alive) break;
  }
  state.turn.idx = idx;
  startTurn(state);
}

function startTurn(state) {
  const p = currentPlayer(state);
  const r = reinforcementsFor(state, p.id);
  Object.assign(state.turn, {
    phase: 'reinforce',
    free: r.base,
    regional: Object.fromEntries(r.regions.map((g) => [g.id, g.bonus])),
    arrived: {},
    conquered: false,
    pending: null,
    lastRoll: null,
    traded: 0,
  });
  delete state.turn.trick;
  if (state.tricks) startTricks(state, p.id);
  countToPlace(state);
  log(state, `Vez de ${p.name} (rodada ${state.turn.round}).`);
  Object.assign(state.log[state.log.length - 1], { turn: p.id, round: state.turn.round });
}

// ---------- Truques (brincadeira do dono da sala) ----------
// Só o anfitrião e o modo local chamam isto; nenhuma ação de convidado chega aqui.
// state.tricks: { owner, luck: { jogador: 1|-1 }, half: { jogador: true }, gift }. Vale até o fim da partida.
// turn.trick: diferença no reforço deste turno, só para a conta de quem joga bater.

export const TRICK_GIFT = 5;
const TRICK_HAND = 8; // cartas demais travariam a pessoa em trocas

function startTricks(state, pid) {
  const { half, owner } = state.tricks;
  const { turn } = state;
  let diff = 0;
  if (half[pid]) {
    delete half[pid];
    // metade de tudo, com o bônus das regiões: sai primeiro dos livres
    let cut = Math.floor((turn.free + sumValues(turn.regional)) / 2);
    diff -= cut;
    for (const r of Object.keys(turn.regional)) {
      if (cut <= turn.free) break;
      const n = Math.min(turn.regional[r], cut - turn.free);
      turn.regional[r] -= n;
      if (!turn.regional[r]) delete turn.regional[r];
      cut -= n;
    }
    turn.free -= cut;
  }
  if (pid === owner && state.tricks.gift) {
    diff += state.tricks.gift;
    turn.free += state.tricks.gift;
    state.tricks.gift = 0;
  }
  if (diff) turn.trick = diff;
}

// Devolve { state, visible }: visible diz se algo mudou no que os outros recebem.
export function applyTrick(input, ownerId, cmd) {
  if (!input || !input.turn || input.turn.phase === 'over') fail('Não há partida em andamento.');
  const { kind, target, on } = isPlainObject(cmd) ? cmd : {};
  const state = structuredClone(input);
  const me = findPlayer(state, ownerId);
  if (!me || !me.alive) fail('Você já saiu desta partida.');
  if (!state.tricks || state.tricks.owner !== ownerId) state.tricks = { owner: ownerId, luck: {}, half: {}, gift: 0 };
  const t = state.tricks;
  const flag = (list, id, value) => { if (on) list[id] = value; else delete list[id]; };
  const quiet = () => ({ state, visible: false });
  const shown = () => { state.seq += 1; return { state, visible: true }; };

  if (kind === 'luck') { flag(t.luck, ownerId, 1); return quiet(); }
  if (kind === 'gift') {
    if (currentPlayer(state).id !== ownerId || state.turn.phase !== 'reinforce') { t.gift += TRICK_GIFT; return quiet(); }
    state.turn.free += TRICK_GIFT;
    state.turn.trick = (state.turn.trick || 0) + TRICK_GIFT;
    countToPlace(state);
    return shown();
  }
  if (kind === 'joker') {
    if (me.cards.length >= TRICK_HAND) fail('Sua mão já está cheia. Troque cartas antes.');
    me.cards.push({ terr: null, sym: JOKER });
    return shown();
  }

  const p = target === ownerId ? null : findPlayer(state, target);
  if (!p || !p.alive) fail('Escolha um jogador que ainda esteja na partida.');
  if (kind === 'bad') { flag(t.luck, p.id, -1); return quiet(); }
  if (kind === 'half') { flag(t.half, p.id, true); return quiet(); }
  if (kind === 'card') {
    if (!p.cards.length) fail(`${p.name} não tem cartas.`);
    state.discard.push(p.cards.pop()); // a última: as outras não mudam de lugar na mão
    return shown();
  }
  return fail('Truque desconhecido.');
}

// O que o dono vê na folha de truques.
export function tricksOf(state, ownerId) {
  const me = findPlayer(state, ownerId);
  if (state.turn.phase === 'over' || !me || !me.alive) return null;
  const t = state.tricks && state.tricks.owner === ownerId ? state.tricks : { luck: {}, half: {}, gift: 0 };
  return {
    luck: t.luck[ownerId] === 1,
    gift: t.gift,
    others: state.players.filter((p) => p.id !== ownerId && p.alive)
      .map((p) => ({ id: p.id, name: p.name, color: p.color, cards: p.cards.length, bad: t.luck[p.id] === -1, half: !!t.half[p.id] })),
  };
}

// ---------- Vitória ----------

function checkVictory(state, pid) {
  const p = findPlayer(state, pid);
  const alive = state.players.filter((x) => x.alive);
  let winner = null;
  if (alive.length === 1) winner = alive[0];
  else if (state.mode === 'dominacao' && territoriesOf(state, pid).length === terrsOf(mapOf(state)).length) winner = p;
  else if (state.mode === 'objetivos' && missionDone(state, p)) winner = p;
  if (!winner) return;

  state.turn.pending = null; // vitória no meio da ocupação: fica o mínimo, já aplicado
  state.turn.phase = 'over';
  state.winner = winner.id;
  state._events.push({ type: 'win', who: winner.id });
  log(state, `${winner.name} venceu a partida!`);
}

// ---------- Bot ----------
// Joga só com o que qualquer jogador vê (terras, exércitos, número de cartas) e com o próprio objetivo.

// Pesos do bot, ajustados em milhares de partidas simuladas contra a versão anterior.
export const BOT = {
  land: 1, share: 1, focus: 2, close: 0.4, target: 2, leader: 0.3, deny: 0.5, cards: 0.3, card: 1,
  hold: 0.5, guard: 0.4, enough: 0.9, extra: 0, minFirst: 0.5, minMore: 0.58, army: 0.1, open: 0.2,
  keep: 0.5, shift: 0.5,
};

// O que interessa ao bot: regiões que vale fechar, alvo do objetivo e quem está na frente.
function botPlan(state, p) {
  const { REGIONS } = mapOf(state).data;
  const m = p.mission;
  const share = {};
  const size = {};
  for (const r of REGIONS) {
    const terrs = terrsOf(mapOf(state)).filter((t) => t.region === r.id);
    size[r.id] = terrs.length;
    share[r.id] = terrs.filter((t) => state.owner[t.id] === p.id).length / terrs.length;
  }
  const strongest = (skip) => REGIONS.filter((r) => !skip.includes(r.id))
    .sort((x, y) => share[y.id] * 4 + y.bonus * 0.1 - share[x.id] * 4 - x.bonus * 0.1).map((r) => r.id)[0];
  const regions = new Set(m && m.type === 'regions' ? m.regions : []);
  if (!m || m.type !== 'regions' || m.extra) {
    const s = strongest([...regions]);
    if (s) regions.add(s);
  }
  const mine = territoriesOf(state, p.id);
  // Força de cada adversário: terras e bônus de região. O mais forte vira alvo preferido.
  const power = Object.fromEntries(state.players.filter((q) => q.alive).map((q) => [q.id,
    territoriesOf(state, q.id).length / 2 + REGIONS.reduce((s, r) => s + (ownsRegion(state, q.id, r.id) ? r.bonus : 0), 0)]));
  const rivals = Object.entries(power).filter(([id]) => id !== p.id).sort((x, y) => y[1] - x[1]);
  return {
    share,
    size,
    regions,
    target: m && m.type === 'eliminate' ? m.targetId : null,
    leader: rivals.length > 1 && rivals[0][1] >= rivals[1][1] * 1.25 ? rivals[0][0] : null,
    // Objetivo "2 ou mais em cada": passa a guarnecer quando já tem quase toda a terra.
    garrison: !!m && m.type === 'count2' && mine.length >= m.count,
  };
}

// Quanto vale conquistar `to` (sempre > 0). `owner` pode ser um mapa imaginado durante o planejamento.
function prize(state, p, plan, to, owner = state.owner) {
  const map = mapOf(state);
  const { region } = map.terr[to];
  const foe = owner[to];
  const { bonus } = map.region[region];
  const missing = terrsOf(map).filter((t) => t.region === region && owner[t.id] !== p.id).length;
  let v = BOT.land + (1 - missing / plan.size[region]) * BOT.share;
  if (plan.regions.has(region)) v += BOT.focus;
  if (missing === 1) v += bonus * BOT.close; // fecha a região
  if (foe === plan.target) v += BOT.target;
  if (foe === plan.leader) v += BOT.leader;
  if (missing === plan.size[region] && terrsOf(map).every((t) => t.region !== region || owner[t.id] === foe)) v += bonus * BOT.deny;
  const left = terrsOf(map).filter((t) => owner[t.id] === foe).length;
  // Eliminar rende as cartas; mas não entrega o objetivo de quem caça este jogador (não se sabe quem é).
  if (left <= 3) v += (4 - left) * 0.6 + findPlayer(state, foe).cards.length * BOT.cards;
  if (missionDone({ ...state, owner: { ...owner, [to]: p.id } }, p)) v += 30;
  return v;
}

// Quanto custa perder `t`.
function worth(state, p, plan, t) {
  const map = mapOf(state);
  const { region } = map.terr[t];
  let v = 1 + (plan.share[region] || 0);
  if (ownsRegion(state, p.id, region)) v += map.region[region].bonus * BOT.hold;
  else if (plan.regions.has(region)) v += 0.5;
  return v;
}

// Risco de perder `t` com `a` exércitos: a maior pilha vizinha, mais um reforço provável.
function risk(state, t, a) {
  let worst = 0;
  for (const e of enemyNeighbors(state, t)) {
    if (state.armies[e] > 1 || BOT.extra > 0) worst = Math.max(worst, conquerChance(state.armies[e] + BOT.extra, a));
  }
  return worst;
}

// Valor de uma pilha de `a` exércitos em `from`: vai tomando os vizinhos que mais compensam,
// deixando até 3 em cada conquista, enquanto a chance continuar boa.
function campaign(state, p, plan, from, a, fresh = !state.turn.conquered) {
  const map = mapOf(state);
  const owner = { ...state.owner };
  let sure = 1;
  let total = 0;
  let took = !fresh;
  let left = a;
  let at = from;
  for (let step = 0; step < 6 && left > 1; step++) {
    let best = null;
    for (const to of map.terr[at].adj) {
      if (owner[to] === p.id) continue;
      const c = conquerChance(left, state.armies[to]);
      if (c < 0.4) continue;
      const v = c * prize(state, p, plan, to, owner);
      if (!best || v > best.v) best = { to, c, v };
    }
    if (!best) break;
    total += sure * (best.v + (took ? 0 : best.c * BOT.card));
    took = true;
    sure *= best.c;
    // Perda média de quem ataca com 3 dados contra 3: um pouco mais que a defesa.
    left -= Math.round(state.armies[best.to] * 1.1);
    owner[best.to] = p.id;
    if (left <= 1) break;
    const pass = Math.min(3, left - 1);
    left -= pass;
  }
  return total;
}

function threat(state, t) {
  return enemyNeighbors(state, t).reduce((m, n) => Math.max(m, state.armies[n]), 0);
}

function bestPlacement(state, p, plan) {
  let options = placeTargets(state);
  // Gasta antes os exércitos presos a uma região.
  const locked = Object.keys(state.turn.regional)[0];
  if (locked) options = options.filter((t) => mapOf(state).terr[t].region === locked);
  const n = locked ? state.turn.regional[locked] : state.turn.free;
  if (plan.garrison) {
    const thin = options.filter((t) => state.armies[t] === 1);
    if (thin.length) return { terr: thin[0], n: 1 };
  }
  const border = options.filter((t) => enemyNeighbors(state, t).length > 0);
  // Na primeira rodada ninguém ataca: vale montar a pilha e se defender.
  const gain = (t, k) => {
    const a = state.armies[t];
    const push = campaign(state, p, plan, t, a + k) - campaign(state, p, plan, t, a);
    const guard = (risk(state, t, a) - risk(state, t, a + k)) * worth(state, p, plan, t);
    return push + guard * BOT.guard + (plan.regions.has(mapOf(state).terr[t].region) ? 0.1 : 0);
  };
  let best = { terr: (border.length ? border : options)[0], n };
  let bestScore = -Infinity;
  for (const t of border) {
    const score = gain(t, n);
    if (score > bestScore) { bestScore = score; best = { terr: t, n }; }
  }
  // Se menos gente já rende quase o mesmo ali, guarda o resto para outra frente.
  if (border.length > 1 && n > 2) {
    for (let k = Math.ceil(n / 3); k < n; k++) {
      if (gain(best.terr, k) >= bestScore * BOT.enough) { best.n = k; break; }
    }
  }
  return best;
}

function bestAttack(state, p, plan) {
  const { round, conquered } = state.turn;
  // Exige boa chance; sem carta ainda neste turno, arrisca mais. Da rodada 12 em diante a
  // exigência cai até zero, para duas pilhas grandes frente a frente não travarem a partida.
  const hurry = Math.max(0, round - 12) * 0.025;
  let best = null;
  let bestScore = -Infinity;
  for (const from of territoriesOf(state, p.id)) {
    const a = state.armies[from];
    if (a < 2) continue;
    const base = risk(state, from, a);
    for (const to of enemyNeighbors(state, from)) {
      const d = state.armies[to];
      const chance = conquerChance(a, d);
      const v = prize(state, p, plan, to) + (conquered ? 0 : BOT.card);
      const min = (conquered ? BOT.minMore : BOT.minFirst) - hurry - (v >= 30 ? 0.35 : 0);
      if (chance < min) continue;
      // O que se gasta em exércitos e o quanto a origem fica descoberta.
      const spent = Math.min(a - 1, d * 1.1, 15) * BOT.army; // com teto: pilhas enormes também precisam se enfrentar
      const after = Math.max(1, a - Math.round(d * 1.1) - Math.min(3, a - 1));
      const open = Math.max(0, risk(state, from, after) - base) * worth(state, p, plan, from) * BOT.open;
      const score = chance * v - spent - open;
      if (score + hurry * 40 <= 0) continue;
      if (score > bestScore) { bestScore = score; best = { from, to }; }
    }
  }
  return best;
}

// Quantos passam para a conquista: o lado que ainda tem inimigos (ou o mais ameaçado) fica com mais.
function bestOccupy(state, p, plan) {
  const { from, to, min, max } = state.turn.pending;
  if (!enemyNeighbors(state, to).length) return enemyNeighbors(state, from).length ? min : max;
  if (!enemyNeighbors(state, from).length) return max;
  let best = max;
  let bestScore = -Infinity;
  for (let n = max; n >= min; n--) {
    const a = state.armies[from] - (n - min);
    const b = state.armies[to] + (n - min);
    const score = campaign(state, p, plan, from, a) + campaign(state, p, plan, to, b)
      - (risk(state, from, a) * worth(state, p, plan, from) + risk(state, to, b) * worth(state, p, plan, to)) * BOT.open;
    if (score > bestScore) { bestScore = score; best = n; }
  }
  return best;
}

// Movimentos do fim do turno, um passo por vez: o interior vai para a fronteira, e uma pilha de
// fronteira passa para a vizinha quando ali ela vai valer mais no próximo turno.
function bestMove(state, p, plan) {
  const map = mapOf(state);
  const mine = territoriesOf(state, p.id);
  const dist = Object.fromEntries(mine.filter((t) => enemyNeighbors(state, t).length).map((t) => [t, 0]));
  const queue = Object.keys(dist);
  while (queue.length) {
    const cur = queue.shift();
    for (const n of map.terr[cur].adj) if (state.owner[n] === p.id && !(n in dist)) { dist[n] = dist[cur] + 1; queue.push(n); }
  }
  const strength = (t, a) => campaign(state, p, plan, t, a, true) - risk(state, t, a) * worth(state, p, plan, t) * BOT.keep;
  let best = null;
  let bestGain = BOT.shift;
  for (const from of mine) {
    let n = movableFrom(state, from);
    if (plan.garrison) {
      const thin = state.armies[from] > 2 && n > 0 && moveTargets(state, from).find((t) => state.armies[t] === 1);
      if (thin) return { type: 'move', from, to: thin, n: 1 };
      n = Math.min(n, state.armies[from] - 2);
    }
    if (n < 1) continue;
    if (dist[from]) {
      const next = moveTargets(state, from).filter((t) => dist[t] < dist[from]);
      if (!next.length) continue;
      const add = (t) => (dist[t] ? 0 : strength(t, state.armies[t] + n) - strength(t, state.armies[t]))
        + (threat(state, t) - state.armies[t]) * 0.05;
      return { type: 'move', from, to: next.reduce((b, t) => (add(t) > add(b) ? t : b)), n };
    }
    const a = state.armies[from];
    const loses = strength(from, a) - strength(from, a - n);
    for (const to of moveTargets(state, from)) {
      if (dist[to]) continue;
      const gain = strength(to, state.armies[to] + n) - strength(to, state.armies[to]) - loses;
      if (gain > bestGain) { bestGain = gain; best = { type: 'move', from, to, n }; }
    }
  }
  return best;
}

// Devolve uma ação válida para o bot (ou null se não for a vez dele / partida acabou).
export function botAction(state, playerId) {
  const { phase } = state.turn;
  const p = currentPlayer(state);
  if (phase === 'over' || !p || p.id !== playerId) return null;
  const plan = botPlan(state, p);

  if (phase === 'reinforce') {
    const set = bestTradeSet(state, p.id);
    if (set) return { type: 'trade', cards: set };
    return { type: 'place', ...bestPlacement(state, p, plan) };
  }
  if (phase === 'occupy') {
    return { type: 'occupy', n: bestOccupy(state, p, plan) };
  }
  if (phase === 'attack') {
    const atk = bestAttack(state, p, plan);
    if (atk) return { type: 'attack', ...atk, blitz: true };
  }
  // Ataque sem opções ou fase de movimento.
  return bestMove(state, p, plan) || { type: 'endTurn' };
}
