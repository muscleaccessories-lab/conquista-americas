// Conquista das Américas — regras puras e determinísticas + bot.
// Nenhuma função aqui usa Math.random, data/hora ou muta o estado recebido.

import {
  REGIONS, TERRITORIES, TERRITORY_BY_ID,
  PLAYER_COLORS, SETUP_ARMIES, SETUP_POSITION_BONUS, CARD_SYMBOLS, TRADE_VALUES,
} from './map-data.js';

const TERR_IDS = TERRITORIES.map((t) => t.id);
const LOG_MAX = 40;

// Exércitos do posicionamento inicial do jogador na posição idx (0 = primeiro).
// Compensação da vantagem de jogar primeiro (revisão de dados): cada posição
// depois da primeira recebe SETUP_POSITION_BONUS[n] exércitos a mais.
export function setupArmiesFor(nPlayers, idx) {
  return SETUP_ARMIES[nPlayers] + idx * (SETUP_POSITION_BONUS[nPlayers] || 0);
}

// ---------- RNG (mulberry32, estado guardado em state.rng) ----------

function nextRandom(state) {
  let t = (state.rng = (state.rng + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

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

// ---------- Objetivos ----------

// Os objetivos de contagem escalam com o número de jogadores (revisão de dados):
// com poucos jogadores cada um já começa com muitos territórios.
// Objetivos de região podem exigir também um total mínimo de territórios (`total`, por
// número de jogadores). Sem isso, com 2 jogadores o primeiro a atacar cumpria o objetivo
// já no primeiro turno de ataque (tem ~19 territórios depois dele).
const MISSIONS = {
  1: { regions: ['norte', 'brasil'], total: { 2: 20, 3: 16 }, text: 'Controlar a América do Norte e o Brasil' },
  2: { regions: ['central', 'andino', 'cone'], total: { 2: 20 }, text: 'Controlar a América Central e Caribe, o Norte Andino e o Cone Sul' },
  3: { regions: ['brasil', 'cone'], total: { 2: 20, 3: 16, 4: 14, 5: 14, 6: 14 }, text: 'Controlar o Brasil e o Cone Sul' },
  4: { regions: ['norte', 'andino'], total: { 2: 20, 3: 16 }, text: 'Controlar a América do Norte e o Norte Andino' },
  5: { count: { 2: 24, 3: 21, 4: 18, 5: 18, 6: 18 }, text: (c) => `Controlar ${c} territórios.` },
  6: { count: { 2: 20, 3: 17, 4: 14, 5: 14, 6: 14 }, min: 2, text: (c) => `Controlar ${c} territórios com pelo menos 2 exércitos em cada.` },
};

// Quantos territórios o objetivo de contagem exige numa partida de nPlayers jogadores.
export function missionCount(id, nPlayers) {
  const def = MISSIONS[id];
  return def && def.count ? def.count[nPlayers] || def.count[6] : null;
}

// Total mínimo de territórios que o objetivo de região exige (0 = só as regiões).
export function missionTotal(id, nPlayers) {
  const def = MISSIONS[id];
  return def && def.total ? def.total[nPlayers] || 0 : 0;
}

function missionOf(id, nPlayers) {
  const def = MISSIONS[id];
  let text;
  if (typeof def.text === 'function') text = def.text(missionCount(id, nPlayers));
  else {
    const total = missionTotal(id, nPlayers);
    text = total ? `${def.text}, com pelo menos ${total} territórios no total.` : `${def.text}.`;
  }
  return { id, text };
}

function eliminateMission(target) {
  return { id: 7, text: `Eliminar ${target.name}.`, targetId: target.id };
}

function missionDone(state, p) {
  const m = p.mission;
  if (!m) return false;
  if (m.id === 7) {
    const target = findPlayer(state, m.targetId);
    return !!target && !target.alive && target.eliminatedBy === p.id;
  }
  const def = MISSIONS[m.id];
  if (def.regions) {
    if (!def.regions.every((r) => ownsRegion(state, p.id, r))) return false;
    return territoriesOf(state, p.id).length >= missionTotal(m.id, state.players.length);
  }
  const min = def.min || 1;
  const need = missionCount(m.id, state.players.length);
  return TERR_IDS.filter((t) => state.owner[t] === p.id && state.armies[t] >= min).length >= need;
}

// ---------- Utilidades de leitura ----------

function findPlayer(state, id) {
  return state.players.find((p) => p.id === id) || null;
}

function currentPlayer(state) {
  return state.players[state.turn.idx];
}

function territoriesOf(state, pid) {
  return TERR_IDS.filter((t) => state.owner[t] === pid);
}

function ownsRegion(state, pid, regionId) {
  return TERRITORIES.every((t) => t.region !== regionId || state.owner[t.id] === pid);
}

function enemyNeighbors(state, terr) {
  const me = state.owner[terr];
  return TERRITORY_BY_ID[terr].adj.filter((n) => state.owner[n] !== me);
}

function isValidSet(symbols) {
  if (symbols.length !== 3 || symbols.some((s) => !CARD_SYMBOLS.includes(s))) return false;
  const distinct = new Set(symbols).size;
  return distinct === 1 || distinct === 3;
}

function nameOf(state, pid) {
  const p = findPlayer(state, pid);
  return p ? p.name : '?';
}

function terrName(id) {
  return TERRITORY_BY_ID[id] ? TERRITORY_BY_ID[id].name : id;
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

// ---------- API pública de consulta ----------

export function tradeValue(state) {
  const n = state.trades;
  if (n < TRADE_VALUES.length) return TRADE_VALUES[n];
  return TRADE_VALUES[TRADE_VALUES.length - 1] + 5 * (n - TRADE_VALUES.length + 1);
}

export function reinforcementsFor(state, playerId) {
  const count = territoriesOf(state, playerId).length;
  const base = Math.max(3, Math.floor(count / 2));
  const regions = REGIONS.filter((r) => ownsRegion(state, playerId, r.id)).map((r) => ({ id: r.id, bonus: r.bonus }));
  const total = base + regions.reduce((s, r) => s + r.bonus, 0);
  return { base, regions, total };
}

export function attackTargets(state, fromId) {
  if (!TERRITORY_BY_ID[fromId] || (state.armies[fromId] || 0) < 2) return [];
  return enemyNeighbors(state, fromId);
}

export function moveTargets(state, fromId) {
  if (!TERRITORY_BY_ID[fromId] || (state.armies[fromId] || 0) < 2) return [];
  const me = state.owner[fromId];
  const seen = new Set([fromId]);
  const queue = [fromId];
  const out = [];
  while (queue.length) {
    const cur = queue.shift();
    for (const n of TERRITORY_BY_ID[cur].adj) {
      if (seen.has(n) || state.owner[n] !== me) continue;
      seen.add(n);
      out.push(n);
      queue.push(n);
    }
  }
  return out;
}

// Esconde objetivos e símbolos das cartas dos outros (mantém a contagem).
// No fim da partida tudo é revelado. O estado do sorteio também é escondido.
export function redactFor(state, playerId) {
  const s = structuredClone(state);
  if (s.turn.phase === 'over') return s;
  s.rng = 0;
  s.seed = 0;
  for (const p of s.players) {
    if (p.id === playerId) continue;
    p.cards = p.cards.map(() => null);
    p.mission = null;
  }
  return s;
}

// ---------- Criação ----------

export function createGame({ players, mode = 'objetivos', seed = 1 } = {}) {
  if (!Array.isArray(players) || players.length < 2 || players.length > 6) {
    fail('A partida precisa de 2 a 6 jogadores.');
  }
  if (mode !== 'objetivos' && mode !== 'dominacao') fail('Modo de jogo inválido.');
  const ids = new Set(players.map((p) => p.id));
  if (ids.size !== players.length || players.some((p) => p.id == null || p.id === '')) {
    fail('Cada jogador precisa de um identificador único.');
  }

  const state = {
    v: 1,
    mode,
    seed: seed >>> 0,
    rng: seed >>> 0,
    seq: 0,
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
    turn: { idx: 0, round: 0, phase: 'setup', toPlace: setupArmiesFor(players.length, 0), conquered: false, pending: null, lastRoll: null },
    trades: 0,
    winner: null,
    log: [],
  };

  // Distribui territórios em rodízio, 1 exército em cada.
  shuffle(state, TERR_IDS).forEach((t, i) => {
    state.owner[t] = state.players[i % state.players.length].id;
    state.armies[t] = 1;
  });

  if (mode === 'objetivos') {
    const n = players.length;
    // Os objetivos 5 e 6 escalam com o número de jogadores (missionCount), então todos entram no sorteio.
    const pool = [1, 2, 3, 4, 5, 6].map((id) => ({ id }));
    for (const p of state.players) pool.push({ id: 7, targetId: p.id });
    const drawn = shuffle(state, pool);
    state.players.forEach((p, i) => {
      const d = drawn[i];
      if (d.id !== 7) p.mission = missionOf(d.id, n);
      else if (d.targetId === p.id) p.mission = missionOf(5, n);
      else p.mission = eliminateMission(findPlayer(state, d.targetId));
    });
  }

  log(state, `Partida criada. ${state.players[0].name} começa a posicionar exércitos.`);
  return state;
}

// ---------- Ações ----------

export function applyAction(input, playerId, action) {
  if (!input || !input.turn) fail('Estado inválido.');
  if (input.turn.phase === 'over') fail('A partida já terminou.');
  const cur = currentPlayer(input);
  if (!cur || cur.id !== playerId) fail('Não é a sua vez.');
  if (!isPlainObject(action) || typeof action.type !== 'string') fail('Ação inválida.');

  // Só tipos próprios da tabela (nada de 'constructor', 'toString' etc. herdados).
  const handler = Object.hasOwn(HANDLERS, action.type) ? HANDLERS[action.type] : null;
  if (typeof handler !== 'function') fail('Ação desconhecida.');

  const state = structuredClone(input);
  state.seq += 1;
  // Campos temporários: os handlers empurram eventos aqui (nunca saem desta função).
  state._events = [];
  state._turnEvent = false;
  handler(state, cur.id, action);
  if (state._turnEvent) state._events.push({ type: 'turn', who: currentPlayer(state).id });
  // Objetivos só contam depois do posicionamento inicial.
  if (input.turn.phase !== 'setup') checkVictory(state, cur.id);
  const events = state._events;
  delete state._events;
  delete state._turnEvent;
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

function doPlace(state, pid, a) {
  const { phase } = state.turn;
  if (phase !== 'setup' && phase !== 'reinforce') fail('Agora não é hora de colocar exércitos.');
  if (phase === 'reinforce' && findPlayer(state, pid).cards.length >= 5) {
    fail('Você tem 5 ou mais cartas: troque antes de colocar exércitos.');
  }
  if (!TERRITORY_BY_ID[a.terr]) fail('Território inválido.');
  if (state.owner[a.terr] !== pid) fail('Esse território não é seu.');
  const n = a.n == null ? 1 : toInt(a.n, 'exércitos');
  if (n < 1) fail('Coloque pelo menos 1 exército.');
  if (n > state.turn.toPlace) fail(`Você só tem ${state.turn.toPlace} exército(s) para colocar.`);

  state.armies[a.terr] += n;
  state.turn.toPlace -= n;
  log(state, `${nameOf(state, pid)} colocou ${n} em ${terrName(a.terr)}.`);
  if (state.turn.toPlace === 0) afterPlacingAll(state);
}

// Quando acabam os exércitos: no setup passa ao próximo; no reforço vai para o ataque.
// Na rodada 1 não há ataques (revisão de dados): o reforço leva direto ao movimento.
function afterPlacingAll(state) {
  if (state.turn.phase === 'reinforce') {
    state.turn.phase = state.turn.round <= 1 ? 'move' : 'attack';
    return;
  }
  // setup
  const n = state.players.length;
  if (state.turn.idx < n - 1) {
    state.turn.idx += 1;
    state.turn.toPlace = setupArmiesFor(n, state.turn.idx);
    state._turnEvent = true;
  } else {
    state.turn.idx = 0;
    state.turn.round = 1;
    beginTurn(state);
  }
}

function doTrade(state, pid, a) {
  if (state.turn.phase !== 'reinforce') fail('Só dá para trocar cartas na fase de reforço.');
  const p = findPlayer(state, pid);
  const idx = Array.isArray(a.cards) ? a.cards.map(Number) : [];
  if (idx.length !== 3 || new Set(idx).size !== 3 || idx.some((i) => !Number.isInteger(i) || i < 0 || i >= p.cards.length)) {
    fail('Escolha 3 cartas diferentes da sua mão.');
  }
  if (!isValidSet(idx.map((i) => p.cards[i]))) fail('A troca precisa de 3 símbolos iguais ou 3 diferentes.');

  const value = tradeValue(state);
  p.cards = p.cards.filter((_, i) => !idx.includes(i));
  state.trades += 1;
  state.turn.toPlace += value;
  state._events.push({ type: 'trade', who: pid, value });
  log(state, `${p.name} trocou cartas por ${value} exércitos.`);
}

function rollDice(state, n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(1 + randInt(state, 6));
  return out.sort((x, y) => y - x);
}

function doAttack(state, pid, a) {
  if (state.turn.round <= 1 && state.turn.phase === 'move') fail('Na primeira rodada não há ataques: só reforço e movimento.');
  if (state.turn.phase !== 'attack') fail('Agora não é hora de atacar.');
  const { from, to } = a;
  if (!TERRITORY_BY_ID[from] || !TERRITORY_BY_ID[to]) fail('Território inválido.');
  if (state.owner[from] !== pid) fail('O ataque precisa sair de um território seu.');
  if (state.owner[to] === pid) fail('Não dá para atacar um território seu.');
  if (!TERRITORY_BY_ID[from].adj.includes(to)) fail('Os territórios não são vizinhos.');
  if (state.armies[from] < 2) fail('É preciso ter pelo menos 2 exércitos para atacar.');

  const maxDice = Math.min(3, state.armies[from] - 1);
  let dice = a.dice == null ? maxDice : toInt(a.dice, 'dados');
  if (dice < 1 || dice > maxDice) fail(`Escolha de 1 a ${maxDice} dado(s).`);

  const defender = state.owner[to];
  for (;;) {
    const dDice = Math.min(2, state.armies[to]);
    const ra = rollDice(state, dice);
    const rd = rollDice(state, dDice);
    let lossA = 0;
    let lossD = 0;
    for (let i = 0; i < Math.min(ra.length, rd.length); i++) {
      if (ra[i] > rd[i]) lossD++;
      else lossA++;
    }
    state.armies[from] -= lossA;
    state.armies[to] -= lossD;
    state.turn.lastRoll = { a: ra, d: rd, from, to };
    state._events.push({ type: 'roll', from, to, a: ra, d: rd, lossA, lossD });

    if (state.armies[to] === 0) {
      conquer(state, pid, from, to, defender, dice);
      return;
    }
    if (!a.blitz || state.armies[from] < 2) break;
    dice = Math.min(3, state.armies[from] - 1);
  }
  log(state, `${nameOf(state, pid)} atacou ${terrName(to)} a partir de ${terrName(from)}.`);
}

function conquer(state, pid, from, to, defender, diceUsed) {
  state.owner[to] = pid;
  state.turn.conquered = true;
  const max = state.armies[from] - 1;
  const min = Math.min(diceUsed, max);
  // O mínimo já entra no território conquistado (revisão de dados): assim nenhum território
  // com dono fica com 0 exércitos, nem no estado enviado aos jogadores durante a ocupação.
  // `occupy n` continua sendo o total que passa (n entre min e max).
  state.armies[from] -= min;
  state.armies[to] = min;
  state.turn.pending = { from, to, min, max };
  state.turn.phase = 'occupy';
  state._events.push({ type: 'conquer', terr: to, by: pid });
  log(state, `${nameOf(state, pid)} conquistou ${terrName(to)}.`);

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
  // Quem tinha que eliminar esse jogador e não foi quem eliminou passa a ter o objetivo 5.
  for (const p of state.players) {
    if (p.id !== by && p.mission && p.mission.id === 7 && p.mission.targetId === who) {
      p.mission = missionOf(5, state.players.length);
    }
  }
}

function doOccupy(state, pid, a) {
  if (state.turn.phase !== 'occupy') fail('Não há território para ocupar.');
  const { from, to, min, max } = state.turn.pending;
  const n = toInt(a.n, 'exércitos');
  if (n < min || n > max) fail(`Mova entre ${min} e ${max} exército(s).`);
  // `min` já foi movido na conquista.
  state.armies[from] -= n - min;
  state.armies[to] += n - min;
  state.turn.pending = null;
  state.turn.phase = 'attack';
}

function doEndAttack(state) {
  if (state.turn.phase !== 'attack') fail('Agora não é a fase de ataque.');
  state.turn.phase = 'move';
}

function doMove(state, pid, a) {
  const { phase } = state.turn;
  if (phase !== 'attack' && phase !== 'move') fail('Agora não é hora de mover exércitos.');
  const { from, to } = a;
  if (!TERRITORY_BY_ID[from] || !TERRITORY_BY_ID[to]) fail('Território inválido.');
  if (state.owner[from] !== pid || state.owner[to] !== pid) fail('Só dá para mover entre territórios seus.');
  if (from === to) fail('Escolha um destino diferente da origem.');
  if (!moveTargets(state, from).includes(to)) fail('Não há caminho só por territórios seus até o destino.');
  const n = toInt(a.n, 'exércitos');
  if (n < 1 || n > state.armies[from] - 1) fail(`Mova de 1 a ${state.armies[from] - 1} exército(s).`);
  state.armies[from] -= n;
  state.armies[to] += n;
  log(state, `${nameOf(state, pid)} moveu ${n} de ${terrName(from)} para ${terrName(to)}.`);
  endTurn(state, pid);
}

// endTurn normal só no ataque/movimento. Com force:true (usado pelo anfitrião para
// passar a vez de quem está offline) vale em qualquer fase: coloca o que falta e ocupa o mínimo.
function doEndTurn(state, pid, a) {
  const { phase } = state.turn;
  if (!a.force) {
    if (phase === 'setup' || phase === 'reinforce') fail('Coloque todos os exércitos antes de encerrar o turno.');
    if (phase === 'occupy') fail('Ocupe o território conquistado antes de encerrar o turno.');
    endTurn(state, pid);
    return;
  }
  if (phase === 'occupy') doOccupy(state, pid, { n: state.turn.pending.min });
  if (phase === 'setup' || phase === 'reinforce') {
    autoPlace(state, pid, state.turn.toPlace);
    state.turn.toPlace = 0;
    log(state, `${nameOf(state, pid)} teve os exércitos colocados automaticamente.`);
    if (phase === 'setup') {
      afterPlacingAll(state);
      return;
    }
  }
  endTurn(state, pid);
}

// Distribui exércitos um a um pelas fronteiras (ordem fixa, determinística).
function autoPlace(state, pid, n) {
  const mine = territoriesOf(state, pid);
  const border = mine.filter((t) => enemyNeighbors(state, t).length > 0);
  const list = border.length ? border : mine;
  for (let i = 0; i < n; i++) state.armies[list[i % list.length]] += 1;
}

function endTurn(state, pid) {
  const p = findPlayer(state, pid);
  if (state.turn.conquered) {
    p.cards.push(CARD_SYMBOLS[randInt(state, CARD_SYMBOLS.length)]);
    state._events.push({ type: 'card', who: pid });
  }
  // Próximo jogador vivo.
  const n = state.players.length;
  let idx = state.turn.idx;
  for (let k = 0; k < n; k++) {
    idx = (idx + 1) % n;
    if (idx === 0) state.turn.round += 1;
    if (state.players[idx].alive) break;
  }
  state.turn.idx = idx;
  beginTurn(state);
}

function beginTurn(state) {
  const p = currentPlayer(state);
  state.turn.phase = 'reinforce';
  state.turn.toPlace = reinforcementsFor(state, p.id).total;
  state.turn.conquered = false;
  state.turn.pending = null;
  state.turn.lastRoll = null;
  state._turnEvent = true;
  log(state, `Vez de ${p.name} (rodada ${state.turn.round}).`);
}

// ---------- Vitória ----------

function checkVictory(state, pid) {
  const p = findPlayer(state, pid);
  const alive = state.players.filter((x) => x.alive);
  let winner = null;
  if (alive.length === 1) winner = alive[0];
  else if (state.mode === 'dominacao' && territoriesOf(state, pid).length === TERR_IDS.length) winner = p;
  else if (state.mode === 'objetivos' && missionDone(state, p)) winner = p;
  if (!winner) return;

  if (state.turn.phase === 'occupy') {
    // Fica com a ocupação mínima (já aplicada na conquista).
    state.turn.pending = null;
  }
  state.turn.phase = 'over';
  state.winner = winner.id;
  state._events.push({ type: 'win', who: winner.id });
  log(state, `${winner.name} venceu a partida!`);
}

// ---------- Bot ----------

// Procura 3 cartas que formam troca válida; devolve os índices ou null.
export function findTradeSet(cards) {
  for (let i = 0; i < cards.length; i++) {
    for (let j = i + 1; j < cards.length; j++) {
      for (let k = j + 1; k < cards.length; k++) {
        if (isValidSet([cards[i], cards[j], cards[k]])) return [i, j, k];
      }
    }
  }
  return null;
}

function maxEnemyArmies(state, t) {
  return enemyNeighbors(state, t).reduce((m, n) => Math.max(m, state.armies[n]), 0);
}

// Regiões e alvos que interessam ao bot (pelo objetivo ou, sem ele, onde já é forte).
function botFocus(state, p) {
  const m = p.mission;
  if (m && m.id === 7) return { regions: new Set(), target: m.targetId };
  if (m && MISSIONS[m.id].regions) return { regions: new Set(MISSIONS[m.id].regions), target: null };
  let best = null;
  let bestShare = -1;
  for (const r of REGIONS) {
    const terrs = TERRITORIES.filter((t) => t.region === r.id);
    const share = terrs.filter((t) => state.owner[t.id] === p.id).length / terrs.length;
    if (share < 1 && share > bestShare) { bestShare = share; best = r.id; }
  }
  return { regions: new Set(best ? [best] : []), target: null };
}

function interest(state, focus, terr) {
  let s = 0;
  if (focus.regions.has(TERRITORY_BY_ID[terr].region)) s += 3;
  if (focus.target && state.owner[terr] === focus.target) s += 3;
  return s;
}

function bestPlacement(state, p, focus) {
  const mine = territoriesOf(state, p.id);
  const border = mine.filter((t) => enemyNeighbors(state, t).length > 0);
  const list = border.length ? border : mine;
  let best = list[0];
  let bestScore = -Infinity;
  for (const t of list) {
    const enemies = enemyNeighbors(state, t);
    const weak = enemies.filter((n) => state.armies[n] <= 2).length;
    const focusN = enemies.reduce((m, n) => Math.max(m, interest(state, focus, n)), 0);
    const score = focusN * 2 + weak + interest(state, focus, t) + (maxEnemyArmies(state, t) - state.armies[t]) * 0.5;
    if (score > bestScore) { bestScore = score; best = t; }
  }
  return best;
}

function bestAttack(state, p, focus) {
  const loose = state.turn.round > 25; // partidas longas: o bot fica mais ousado
  let best = null;
  let bestScore = -Infinity;
  for (const from of territoriesOf(state, p.id)) {
    const a = state.armies[from];
    if (a < 2) continue;
    for (const to of enemyNeighbors(state, from)) {
      const d = state.armies[to];
      const ok = a >= 2 * d || a >= d + 3 || (loose && a > d + 1);
      if (!ok) continue;
      const score = (a - d) + interest(state, focus, to) * 2;
      if (score > bestScore) { bestScore = score; best = { from, to }; }
    }
  }
  return best;
}

function bestMove(state, p) {
  const mine = territoriesOf(state, p.id);
  const interior = mine
    .filter((t) => state.armies[t] >= 2 && enemyNeighbors(state, t).length === 0)
    .sort((x, y) => state.armies[y] - state.armies[x]);
  for (const from of interior) {
    const dests = moveTargets(state, from).filter((t) => enemyNeighbors(state, t).length > 0);
    if (!dests.length) continue;
    let to = dests[0];
    for (const t of dests) {
      if (maxEnemyArmies(state, t) - state.armies[t] > maxEnemyArmies(state, to) - state.armies[to]) to = t;
    }
    return { type: 'move', from, to, n: state.armies[from] - 1 };
  }
  return null;
}

// Devolve uma ação válida para o bot (ou null se não for a vez dele / partida acabou).
export function botAction(state, playerId) {
  const { phase } = state.turn;
  const p = currentPlayer(state);
  if (phase === 'over' || !p || p.id !== playerId) return null;
  const focus = botFocus(state, p);

  if (phase === 'setup') {
    const n = Math.min(state.turn.toPlace, Math.max(3, Math.ceil(state.turn.toPlace / 2)));
    return { type: 'place', terr: bestPlacement(state, p, focus), n };
  }
  if (phase === 'reinforce') {
    const set = findTradeSet(p.cards);
    if (set) return { type: 'trade', cards: set };
    return { type: 'place', terr: bestPlacement(state, p, focus), n: state.turn.toPlace };
  }
  if (phase === 'occupy') {
    const { from, min, max } = state.turn.pending;
    const stillExposed = enemyNeighbors(state, from).length > 0;
    const keep = stillExposed ? Math.min(maxEnemyArmies(state, from), Math.floor(max / 2)) : 0;
    return { type: 'occupy', n: Math.max(min, Math.min(max, max - keep)) };
  }
  if (phase === 'attack') {
    const atk = bestAttack(state, p, focus);
    if (atk) return { type: 'attack', from: atk.from, to: atk.to };
  }
  // ataque sem opções ou fase de movimento
  return bestMove(state, p) || { type: 'endTurn' };
}
