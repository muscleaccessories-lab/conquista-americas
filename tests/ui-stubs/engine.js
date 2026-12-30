// Engine FALSO mínimo para testar a UI isoladamente (segue a API da SPEC).
// Regras simplificadas; não é o engine real (js/engine.js).
import { TERRITORIES, TERRITORY_BY_ID, REGIONS, PLAYER_COLORS, SETUP_ARMIES, CARD_SYMBOLS, TRADE_VALUES } from '../../js/map-data.js';

const clone = (s) => JSON.parse(JSON.stringify(s));
function rnd(s) { s.rng = (Math.imul(s.rng, 1664525) + 1013904223) >>> 0; return s.rng / 4294967296; }
const roll = (s) => 1 + Math.floor(rnd(s) * 6);
const nameOf = (s, id) => s.players.find((p) => p.id === id)?.name || id;
const tName = (id) => TERRITORY_BY_ID[id]?.name || id;
function log(s, msg) { s.log.push({ t: s.log.length, msg }); if (s.log.length > 40) s.log.shift(); }
const owned = (s, pid) => TERRITORIES.filter((t) => s.owner[t.id] === pid).map((t) => t.id);

const MISSIONS = [
  'Controlar América do Norte e Brasil.',
  'Controlar América Central e Caribe, Norte Andino e Cone Sul.',
  'Controlar Brasil e Cone Sul.',
  'Controlar América do Norte e Norte Andino.',
  'Controlar 18 territórios.',
  'Controlar 14 territórios com pelo menos 2 exércitos em cada.',
];

export function createGame({ players, mode = 'objetivos', seed = 7 }) {
  const s = {
    v: 1, mode, seed, rng: seed >>> 0,
    players: players.map((p, i) => ({ id: p.id, name: p.name, color: PLAYER_COLORS[i].hex, isBot: !!p.isBot, alive: true, cards: [], mission: null })),
    owner: {}, armies: {},
    turn: { idx: 0, round: 0, phase: 'setup', toPlace: SETUP_ARMIES[players.length], conquered: false, pending: null, lastRoll: null },
    trades: 0, winner: null, log: [],
  };
  const ids = TERRITORIES.map((t) => t.id);
  for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(rnd(s) * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
  ids.forEach((t, i) => { s.owner[t] = s.players[i % s.players.length].id; s.armies[t] = 1; });
  if (mode === 'objetivos') s.players.forEach((p, i) => { p.mission = { id: (i % 6) + 1, text: MISSIONS[i % 6] }; });
  log(s, `Partida criada. ${s.players[0].name} começa a posicionar exércitos.`);
  return s;
}

export function reinforcementsFor(s, pid) {
  const base = Math.max(3, Math.floor(owned(s, pid).length / 2));
  const regions = REGIONS.filter((r) => TERRITORIES.filter((t) => t.region === r.id).every((t) => s.owner[t.id] === pid)).map((r) => ({ id: r.id, bonus: r.bonus }));
  return { base, regions, total: base + regions.reduce((a, r) => a + r.bonus, 0) };
}
export function tradeValue(s) { return s.trades < TRADE_VALUES.length ? TRADE_VALUES[s.trades] : 15 + 5 * (s.trades - TRADE_VALUES.length + 1); }
export function attackTargets(s, from) {
  if ((s.armies[from] || 0) < 2) return [];
  return TERRITORY_BY_ID[from].adj.filter((n) => s.owner[n] !== s.owner[from]);
}
export function moveTargets(s, from) {
  if ((s.armies[from] || 0) < 2) return [];
  const me = s.owner[from]; const seen = new Set([from]); const q = [from]; const out = [];
  while (q.length) { const c = q.shift(); for (const n of TERRITORY_BY_ID[c].adj) { if (seen.has(n) || s.owner[n] !== me) continue; seen.add(n); out.push(n); q.push(n); } }
  return out;
}
export function redactFor(state, pid) {
  const s = clone(state);
  if (s.turn.phase === 'over') return s;
  for (const p of s.players) if (p.id !== pid) { p.cards = p.cards.map(() => null); p.mission = null; }
  return s;
}

function nextAlive(s, from) {
  const n = s.players.length;
  for (let k = 1; k <= n; k++) { const i = (from + k) % n; if (s.players[i].alive) return i; }
  return from;
}
function beginTurn(s, idx, ev) {
  s.turn.idx = idx; s.turn.phase = 'reinforce'; s.turn.conquered = false; s.turn.pending = null; s.turn.lastRoll = null;
  s.turn.toPlace = reinforcementsFor(s, s.players[idx].id).total;
  ev.push({ type: 'turn', who: s.players[idx].id });
  log(s, `Vez de ${s.players[idx].name} (rodada ${s.turn.round}).`);
}
function checkWin(s, pid, ev) {
  const alive = s.players.filter((p) => p.alive);
  const n = owned(s, pid).length;
  const won = alive.length === 1 || n === TERRITORIES.length || (s.mode === 'objetivos' && n >= 18);
  if (won) { s.winner = pid; s.turn.phase = 'over'; ev.push({ type: 'win', who: pid }); log(s, `${nameOf(s, pid)} venceu a partida!`); }
}

export function applyAction(input, pid, a) {
  const s = clone(input); const ev = []; const t = s.turn;
  const cur = s.players[t.idx];
  if (t.phase === 'over') throw new Error('A partida terminou.');
  if (cur.id !== pid) throw new Error('Não é a sua vez.');
  switch (a.type) {
    case 'place': {
      if (t.phase !== 'setup' && t.phase !== 'reinforce') throw new Error('Agora não é hora de colocar exércitos.');
      if (t.phase === 'reinforce' && cur.cards.length >= 5) throw new Error('Troque cartas antes de colocar.');
      if (s.owner[a.terr] !== pid) throw new Error('Esse território não é seu.');
      const n = Math.max(1, Math.min(a.n | 0, t.toPlace));
      s.armies[a.terr] += n; t.toPlace -= n;
      log(s, `${cur.name} colocou ${n} em ${tName(a.terr)}.`);
      if (t.toPlace === 0) {
        if (t.phase === 'reinforce') t.phase = t.round <= 1 ? 'move' : 'attack'; // rodada 1: sem ataques
        else if (t.idx === s.players.length - 1) { t.round = 1; beginTurn(s, 0, ev); }
        else { t.idx += 1; t.toPlace = SETUP_ARMIES[s.players.length]; ev.push({ type: 'turn', who: s.players[t.idx].id }); }
      }
      break;
    }
    case 'trade': {
      if (t.phase !== 'reinforce') throw new Error('Trocas só na fase de reforço.');
      const syms = a.cards.map((i) => cur.cards[i]);
      const u = new Set(syms).size;
      if (syms.length !== 3 || !(u === 1 || u === 3)) throw new Error('Combinação inválida.');
      const value = tradeValue(s); s.trades += 1; t.toPlace += value;
      cur.cards = cur.cards.filter((_, i) => !a.cards.includes(i));
      ev.push({ type: 'trade', who: pid, value });
      log(s, `${cur.name} trocou cartas por ${value} exércitos.`);
      break;
    }
    case 'attack': {
      if (t.round <= 1 && t.phase === 'move') throw new Error('Na primeira rodada não há ataques: só reforço e movimento.');
      if (t.phase !== 'attack') throw new Error('Agora não é hora de atacar.');
      if (!attackTargets(s, a.from).includes(a.to) || s.owner[a.from] !== pid) throw new Error('Ataque inválido.');
      do {
        const nd = Math.max(1, Math.min(a.dice || 3, 3, s.armies[a.from] - 1));
        const dd = Math.min(2, s.armies[a.to]);
        const A = Array.from({ length: nd }, () => roll(s)).sort((x, y) => y - x);
        const D = Array.from({ length: dd }, () => roll(s)).sort((x, y) => y - x);
        let lossA = 0; let lossD = 0;
        for (let i = 0; i < Math.min(nd, dd); i++) { if (A[i] > D[i]) lossD++; else lossA++; }
        s.armies[a.from] -= lossA; s.armies[a.to] -= lossD;
        t.lastRoll = { a: A, d: D, from: a.from, to: a.to };
        ev.push({ type: 'roll', from: a.from, to: a.to, a: A, d: D, lossA, lossD });
        if (s.armies[a.to] <= 0) {
          const prev = s.owner[a.to];
          s.owner[a.to] = pid; s.armies[a.to] = 0; t.conquered = true;
          ev.push({ type: 'conquer', terr: a.to, by: pid });
          log(s, `${cur.name} conquistou ${tName(a.to)}.`);
          if (!owned(s, prev).length) {
            const dead = s.players.find((p) => p.id === prev); dead.alive = false;
            cur.cards.push(...dead.cards); dead.cards = [];
            ev.push({ type: 'eliminate', who: prev, by: pid });
            log(s, `${cur.name} eliminou ${dead.name}.`);
          }
          const max = s.armies[a.from] - 1;
          t.pending = { from: a.from, to: a.to, min: Math.min(nd, max), max };
          t.phase = 'occupy';
          checkWin(s, pid, ev);
          break;
        }
      } while (a.blitz && s.armies[a.from] > 1);
      break;
    }
    case 'occupy': {
      if (t.phase !== 'occupy') throw new Error('Nada para ocupar.');
      const p = t.pending; const n = Math.max(p.min, Math.min(p.max, a.n | 0));
      s.armies[p.from] -= n; s.armies[p.to] += n; t.pending = null; t.phase = 'attack';
      break;
    }
    case 'endAttack':
      if (t.phase !== 'attack') throw new Error('Agora não.');
      t.phase = 'move';
      break;
    case 'move': {
      if (t.phase !== 'move' && t.phase !== 'attack') throw new Error('Agora não.');
      if (!moveTargets(s, a.from).includes(a.to)) throw new Error('Movimento inválido.');
      const n = Math.max(1, Math.min(a.n | 0, s.armies[a.from] - 1));
      s.armies[a.from] -= n; s.armies[a.to] += n;
      log(s, `${cur.name} moveu ${n} de ${tName(a.from)} para ${tName(a.to)}.`);
    }
    // fallthrough: o turno termina depois do movimento
    case 'endTurn': {
      if (t.phase === 'setup' || t.phase === 'reinforce') throw new Error('Coloque seus exércitos primeiro.');
      if (t.conquered) { cur.cards.push(CARD_SYMBOLS[Math.floor(rnd(s) * 3)]); ev.push({ type: 'card', who: pid }); }
      const ni = nextAlive(s, t.idx);
      if (ni <= t.idx) t.round += 1;
      beginTurn(s, ni, ev);
      break;
    }
    default: throw new Error('Ação desconhecida.');
  }
  if (s.turn.phase !== 'over') checkWin(s, pid, ev);
  return { state: s, events: ev };
}

export function botAction(s, pid) {
  const t = s.turn; const me = s.players.find((p) => p.id === pid);
  if (t.phase === 'setup' || t.phase === 'reinforce') {
    if (t.phase === 'reinforce' && me.cards.length >= 5) {
      const by = {}; me.cards.forEach((c, i) => (by[c] = by[c] || []).push(i));
      const same = Object.values(by).find((v) => v.length >= 3);
      return { type: 'trade', cards: same ? same.slice(0, 3) : [by.sol[0], by.montanha[0], by.onda[0]] };
    }
    const mine = owned(s, pid).sort((a, b) => attackTargets({ ...s, armies: { ...s.armies, [b]: 9 } }, b).length - attackTargets({ ...s, armies: { ...s.armies, [a]: 9 } }, a).length);
    return { type: 'place', terr: mine[0], n: Math.min(3, t.toPlace) };
  }
  if (t.phase === 'occupy') return { type: 'occupy', n: t.pending.max };
  if (t.phase === 'attack') {
    for (const f of owned(s, pid)) {
      if (s.armies[f] < 3) continue;
      const tg = attackTargets(s, f).find((x) => s.armies[x] < s.armies[f] - 1);
      if (tg) return { type: 'attack', from: f, to: tg, dice: 3 };
    }
    return { type: 'endAttack' };
  }
  return { type: 'endTurn' };
}
