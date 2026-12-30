// Testes do engine (node --test): regras R1 a R14 da docs/SPEC-V2.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame, applyAction, redactFor, reinforcementsFor, attackTargets, moveTargets, movableFrom,
  placeableAt, placeTargets, tradeValue, isTradeSet, tradeSets, bestTradeSet, botAction, missionNumbers, conquerChance, makeRng,
} from '../js/engine.js';
import { PLAYER_COLORS } from '../js/constants.js';
import { MAPS, getMap } from '../js/maps/index.js';

const { TERRITORIES, REGIONS, MISSIONS } = getMap('americas').data;
const IDS = TERRITORIES.map((t) => t.id);
const ALL = Object.fromEntries(IDS.map((t) => [t, 'p0']));
const players = (n, bots = false) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `J${i}`, isBot: bots }));
const card = (sym, terr = null) => ({ terr, sym });
const act = (s, pid, a) => applyAction(s, pid, a);
const attack = (from, to, more = {}) => ({ type: 'attack', from, to, ...more });

// Partida já na rodada 2 (na rodada 1 ninguém ataca), vez de p0, ordem p0, p1…, com o mapa dado
// (por padrão tudo de p1, 1 exército).
function midGame({ n = 2, mode = 'objetivos', seed = 7, own = {}, armies = {}, phase = 'reinforce', free = 0, regional = {}, round = 2 } = {}) {
  const s = createGame({ players: players(n), mode, seed });
  s.players.sort((a, b) => a.id.localeCompare(b.id));
  for (const t of IDS) { s.owner[t] = 'p1'; s.armies[t] = 1; }
  Object.assign(s.owner, own);
  Object.assign(s.armies, armies);
  const toPlace = free + Object.values(regional).reduce((a, b) => a + b, 0);
  s.turn = { idx: 0, round, phase, free, regional, toPlace, arrived: {}, conquered: false, pending: null, lastRoll: null };
  for (const p of s.players) p.mission = mode === 'objetivos' ? { id: 'terr', type: 'count', count: 99, text: 'x' } : null;
  return s;
}

const regionTerrs = (...regions) => TERRITORIES.filter((t) => regions.includes(t.region)).map((t) => t.id);

test('R1 e R2: ordem sorteada, rodízio com 1 exército em cada, sem fase de posicionamento', () => {
  for (const map of MAPS) {
    const total = map.data.TERRITORIES.length;
    for (let n = 2; n <= 6; n++) {
      const s = createGame({ players: players(n), seed: 42, mapId: map.id });
      assert.equal(s.v, 2);
      assert.equal(s.mapId, map.id);
      assert.equal(Object.keys(s.owner).length, total);
      assert.ok(Object.values(s.armies).every((a) => a === 1));
      const counts = s.players.map((p) => Object.values(s.owner).filter((o) => o === p.id).length);
      assert.ok(Math.max(...counts) - Math.min(...counts) <= 1);
      assert.ok(counts[0] <= counts[n - 1], 'o território que sobra vai para quem joga depois');
      assert.deepEqual([s.turn.round, s.turn.idx, s.turn.phase], [1, 0, 'reinforce']);
      // A cor segue a ordem de entrada, mesmo com a ordem de jogar sorteada.
      for (const p of s.players) assert.equal(p.color, PLAYER_COLORS[Number(p.id.slice(1))].hex);
    }
  }
  const firsts = new Set(Array.from({ length: 60 }, (_, i) => createGame({ players: players(4), seed: i }).players[0].id));
  assert.equal(firsts.size, 4, 'qualquer um pode começar');
  assert.deepEqual(createGame({ players: players(4), seed: 9 }), createGame({ players: players(4), seed: 9 }));
  assert.throws(() => createGame({ players: players(1) }), /2 a 6/);
  assert.throws(() => createGame({ players: players(7) }), /2 a 6/);
  assert.throws(() => createGame({ players: players(2), mode: 'xx' }), /Modo/);
  assert.throws(() => createGame({ players: players(2), mapId: 'xx' }), /Mapa inválido/);
  assert.throws(() => createGame({ players: players(2), mapId: '__proto__' }), /Mapa inválido/);
});

test('R3: rodada 1 só coloca, sem ataque, movimento ou carta, e a vez passa sozinha', () => {
  let s = createGame({ players: players(3), seed: 3 });
  for (let i = 0; i < 3; i++) {
    const pid = s.players[i].id;
    const mine = IDS.filter((t) => s.owner[t] === pid);
    assert.equal(s.turn.toPlace, reinforcementsFor(s, pid).total);
    const from = mine[0];
    const enemy = getMap('americas').terr[from].adj.find((n) => s.owner[n] !== pid) || IDS.find((t) => s.owner[t] !== pid);
    assert.throws(() => act(s, pid, attack(from, enemy)), /primeira rodada/);
    assert.throws(() => act(s, pid, { type: 'move', from, to: mine[1], n: 1 }), /hora de mover/);
    assert.throws(() => act(s, pid, { type: 'endTurn' }), /Coloque/);
    assert.throws(() => act(s, s.players[(i + 1) % 3].id, { type: 'place', terr: mine[0], n: 1 }), /sua vez/);
    s = act(s, pid, { type: 'place', terr: from, n: 1 }).state;
    assert.equal(s.turn.idx, i, 'continua enquanto houver exército');
    const r = act(s, pid, { type: 'place', terr: from, n: s.turn.toPlace });
    s = r.state;
    assert.deepEqual(r.events.at(-1), { type: 'turn', who: s.players[(i + 1) % 3].id });
    assert.equal(s.players[i].cards.length, 0);
  }
  assert.deepEqual([s.turn.round, s.turn.idx, s.turn.phase], [2, 0, 'reinforce']);
  const pid = s.players[0].id;
  s = act(s, pid, { type: 'place', terr: IDS.find((t) => s.owner[t] === pid), n: s.turn.toPlace }).state;
  assert.equal(s.turn.phase, 'attack', 'da rodada 2 em diante há ataque');
});

test('R4: metade dos territórios, mínimo 3', () => {
  for (const [count, base] of [[1, 3], [7, 3], [8, 4], [9, 4], [15, 7]]) {
    const s = midGame({ own: Object.fromEntries(IDS.slice(0, count).map((t) => [t, 'p0'])) });
    assert.equal(reinforcementsFor(s, 'p0').base, base, `${count} territórios`);
  }
});

test('R5: bônus de região só entra na região e é gasto primeiro', () => {
  const andino = regionTerrs('andino');
  const own = Object.fromEntries([...andino, 'alasca'].map((t) => [t, 'p0']));
  const ref = midGame({ own });
  assert.deepEqual(reinforcementsFor(ref, 'p0'), { base: 3, regions: [{ id: 'andino', bonus: 3 }], total: 6 });
  // Vale no início do turno.
  const prev = midGame({ own, phase: 'attack' });
  prev.turn.idx = 1;
  const s = act(prev, 'p1', { type: 'endTurn' }).state;
  assert.deepEqual([s.turn.free, s.turn.regional, s.turn.toPlace], [3, { andino: 3 }, 6]);

  assert.equal(placeableAt(s, 'alasca'), 3);
  assert.equal(placeableAt(s, 'peru'), 6);
  assert.throws(() => act(s, 'p0', { type: 'place', terr: 'alasca', n: 4 }), /cabem só 3.*Norte Andino/);
  assert.throws(() => act(s, 'p0', { type: 'place', terr: 'peru', n: 7 }), /só tem 6/);
  // Na região: usa o regional antes; o resto sai do livre.
  let a = act(s, 'p0', { type: 'place', terr: 'peru', n: 2 }).state;
  assert.deepEqual([a.turn.free, a.turn.regional], [3, { andino: 1 }]);
  a = act(a, 'p0', { type: 'place', terr: 'peru', n: 2 }).state;
  assert.deepEqual([a.turn.free, a.turn.regional], [2, {}]);
  // Livres gastos: o que sobra só entra na região.
  let b = act(s, 'p0', { type: 'place', terr: 'alasca', n: 3 }).state;
  assert.equal(b.turn.toPlace, 3);
  assert.deepEqual(placeTargets(b).sort(), [...andino].sort());
  assert.throws(() => act(b, 'p0', { type: 'place', terr: 'alasca', n: 1 }), /só podem ir para Norte Andino/);
  b = act(b, 'p0', { type: 'place', terr: 'guianas', n: 3 }).state;
  assert.equal(b.turn.phase, 'attack');
});

test('R6: até 3 dados de cada lado, pares do maior ao menor, empate da defesa', () => {
  const base = midGame({ own: { colombia: 'p0' }, armies: { colombia: 10, venezuela: 5 }, phase: 'attack' });
  assert.deepEqual(attackTargets(base, 'colombia').sort(), ['america-central', 'br-norte', 'equador', 'peru', 'venezuela']);
  assert.throws(() => act(base, 'p0', attack('colombia', 'guianas')), /vizinhos/);
  assert.throws(() => act(base, 'p0', attack('colombia', 'venezuela', { dice: 4 })), /1 a 3/);
  assert.throws(() => act(base, 'p0', attack('colombia', 'venezuela', { dice: 0 })), /1 a 3/);
  assert.throws(() => act(base, 'p0', attack('venezuela', 'colombia')), /seu/);
  assert.throws(() => act(base, 'p0', attack('constructor', 'colombia')), /Território inválido/);

  const seen = new Set();
  for (let i = 0; i < 300; i++) {
    const a = 2 + (i % 6);
    const d = 1 + (i % 5);
    const s = midGame({ own: { colombia: 'p0' }, armies: { colombia: a, venezuela: d }, phase: 'attack' });
    s.rng = makeRng(i * 977);
    const dice = 1 + (i % Math.min(3, a - 1));
    const r = act(s, 'p0', attack('colombia', 'venezuela', { dice }));
    const roll = r.events[0];
    assert.equal(roll.a.length, dice);
    assert.equal(roll.d.length, Math.min(3, d), 'a defesa rola até 3 dados');
    seen.add(`${roll.a.length}x${roll.d.length}`);
    for (const x of [roll.a, roll.d]) assert.deepEqual(x, [...x].sort((p, q) => q - p));
    const pairs = Math.min(dice, roll.d.length);
    let la = 0;
    for (let k = 0; k < pairs; k++) if (roll.a[k] <= roll.d[k]) la++;
    assert.deepEqual([roll.lossA, roll.lossD], [la, pairs - la]);
    const total = r.state.armies.colombia + (r.state.owner.venezuela === 'p0' ? r.state.armies.venezuela : 0);
    assert.equal(total, a - la);
  }
  assert.equal(seen.size, 9, 'todas as combinações de 1 a 3 dados');
  assert.deepEqual(act(base, 'p0', attack('colombia', 'venezuela')).events, act(base, 'p0', attack('colombia', 'venezuela')).events);
  const weak = midGame({ own: { colombia: 'p0' }, armies: { colombia: 1 }, phase: 'attack' });
  assert.throws(() => act(weak, 'p0', attack('colombia', 'venezuela')), /pelo menos 2/);
  assert.deepEqual(attackTargets(weak, 'colombia'), []);
});

test('R7: ocupação de 1 até os dados usados, com 1 na origem; quem entrou pode seguir atacando', () => {
  let byMax = {};
  for (let seed = 1; seed < 400; seed++) {
    const a = 2 + (seed % 5);
    const s = midGame({ own: { colombia: 'p0' }, armies: { colombia: a, venezuela: 1 }, phase: 'attack' });
    s.rng = makeRng(seed);
    const r = act(s, 'p0', attack('colombia', 'venezuela'));
    if (r.state.owner.venezuela !== 'p0') continue;
    const dice = r.events[0].a.length;
    byMax[dice] = r.state;
    if (dice === 1) { // só há uma opção: entra 1 e o ataque continua
      assert.deepEqual([r.state.turn.phase, r.state.turn.pending], ['attack', null]);
    } else assert.deepEqual(r.state.turn.pending, { from: 'colombia', to: 'venezuela', min: 1, max: dice });
    assert.equal(r.state.armies.venezuela, 1, 'nunca fica com 0');
    assert.equal(r.state.armies.colombia, a - 1);
    assert.ok(r.events.some((e) => e.type === 'conquer' && e.terr === 'venezuela' && e.by === 'p0'));
  }
  assert.deepEqual(Object.keys(byMax), ['1', '2', '3']);
  const s = byMax[3];
  const left = s.armies.colombia;
  assert.throws(() => act(s, 'p0', { type: 'occupy', n: 0 }), /de 1 a 3/);
  assert.throws(() => act(s, 'p0', { type: 'occupy', n: 4 }), /de 1 a 3/);
  assert.throws(() => act(s, 'p0', attack('colombia', 'peru')), /hora de atacar/);
  assert.throws(() => act(s, 'p0', { type: 'endTurn' }), /Ocupe/);
  assert.equal(act(s, 'p0', { type: 'occupy', n: 1 }).state.armies.venezuela, 1);
  const o = act(s, 'p0', { type: 'occupy', n: 3 }).state;
  assert.deepEqual([o.armies.venezuela, o.armies.colombia, o.turn.phase], [3, left - 2, 'attack']);
  assert.ok(act(o, 'p0', attack('venezuela', 'guianas')).events.some((e) => e.type === 'roll'));
});

test('R8: vários ataques; ataque contínuo vai até conquistar ou ficar com 1', () => {
  let won = 0; let lost = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const s = midGame({ own: { colombia: 'p0' }, armies: { colombia: 8, venezuela: 6 }, phase: 'attack' });
    s.rng = makeRng(seed * 31);
    const r = act(s, 'p0', attack('colombia', 'venezuela', { blitz: true }));
    if (r.state.owner.venezuela === 'p0') won++;
    else { lost++; assert.equal(r.state.armies.colombia, 1); assert.equal(r.state.turn.phase, 'attack'); }
  }
  assert.ok(won > 5 && lost > 5, `${won} x ${lost}`);
  let s = midGame({ own: { colombia: 'p0' }, armies: { colombia: 60 }, phase: 'attack' });
  for (const to of ['venezuela', 'peru', 'equador']) {
    s = act(s, 'p0', attack('colombia', to, { blitz: true })).state;
    s = act(s, 'p0', { type: 'occupy', n: 1 }).state;
    assert.equal(s.owner[to], 'p0');
  }
});

test('R9: vários movimentos só entre vizinhos; quem chegou não anda de novo', () => {
  const own = { colombia: 'p0', peru: 'p0', bolivia: 'p0', chile: 'p0', guianas: 'p0' };
  const s = midGame({ own, armies: { colombia: 6, peru: 3 }, phase: 'attack' });
  assert.deepEqual(moveTargets(s, 'colombia'), ['peru'], 'só vizinhos, não o caminho inteiro');
  assert.throws(() => act(s, 'p0', { type: 'move', from: 'colombia', to: 'chile', n: 1 }), /vizinho/);
  assert.throws(() => act(s, 'p0', { type: 'move', from: 'colombia', to: 'peru', n: 6 }), /1 a 5/);
  assert.throws(() => act(s, 'p0', { type: 'move', from: 'colombia', to: 'venezuela', n: 1 }), /seus/);
  let m = act(s, 'p0', { type: 'move', from: 'colombia', to: 'peru', n: 5 }).state;
  assert.deepEqual([m.turn.phase, m.turn.idx, m.armies.colombia, m.armies.peru], ['move', 0, 1, 8]);
  assert.deepEqual(m.turn.arrived, { peru: 5 });
  // Dos 8 que estão em Peru, só os 3 que já estavam lá podem sair (min(8-1, 8-5)).
  assert.equal(movableFrom(m, 'peru'), 3);
  assert.throws(() => act(m, 'p0', { type: 'move', from: 'peru', to: 'bolivia', n: 4 }), /1 a 3/);
  m = act(m, 'p0', { type: 'move', from: 'peru', to: 'bolivia', n: 3 }).state;
  assert.equal(movableFrom(m, 'peru'), 0);
  assert.throws(() => act(m, 'p0', { type: 'move', from: 'peru', to: 'colombia', n: 1 }), /já andaram/);
  assert.equal(movableFrom(m, 'bolivia'), 1, 'o que já estava lá pode sair, desde que outro fique');
  assert.throws(() => act(m, 'p0', attack('peru', 'equador')), /hora de atacar/);
  const e = act(m, 'p0', { type: 'endTurn' });
  assert.deepEqual([e.state.turn.idx, e.state.turn.arrived], [1, {}]);
  assert.equal(act(s, 'p0', { type: 'endAttack' }).state.turn.phase, 'move');
  // Quem ocupou território conquistado não conta como movido.
  let c = midGame({ own, armies: { colombia: 60 }, phase: 'attack' });
  c = act(c, 'p0', attack('colombia', 'venezuela', { blitz: true })).state;
  c = act(c, 'p0', { type: 'occupy', n: 3 }).state;
  assert.equal(movableFrom(c, 'venezuela'), 2);
  assert.equal(act(c, 'p0', { type: 'move', from: 'venezuela', to: 'guianas', n: 2 }).state.armies.guianas, 3);
});

test('R10: baralho com 1 carta por território + 2 coringas, compra, descarte e reembaralho', () => {
  for (const map of MAPS) {
    const { deck } = createGame({ players: players(3), seed: 5, mapId: map.id });
    assert.equal(deck.length, map.data.TERRITORIES.length + 2);
    assert.equal(new Set(deck.filter((c) => c.terr).map((c) => c.terr)).size, map.data.TERRITORIES.length);
    assert.equal(deck.filter((c) => c.sym === 'coringa' && c.terr === null).length, 2);
    const n = ['sol', 'montanha', 'onda'].map((x) => deck.filter((c) => c.sym === x).length);
    assert.ok(Math.max(...n) - Math.min(...n) <= 1);
  }
  const a = midGame({ own: { colombia: 'p0' }, phase: 'attack' });
  assert.equal(act(a, 'p0', { type: 'endTurn' }).state.players[0].cards.length, 0, 'sem conquista não ganha');
  const won = { ...a, turn: { ...a.turn, conquered: true } };
  const r = act(won, 'p0', { type: 'endTurn' });
  assert.deepEqual(r.state.players[0].cards, [a.deck.at(-1)]);
  assert.equal(r.state.deck.length, a.deck.length - 1);
  assert.deepEqual(r.events, [{ type: 'card', who: 'p0' }, { type: 'turn', who: 'p1' }]);
  // Baralho vazio: o descarte volta embaralhado.
  const empty = act({ ...won, deck: [], discard: a.deck.slice(0, 5) }, 'p0', { type: 'endTurn' }).state;
  assert.deepEqual([empty.deck.length, empty.discard.length, empty.players[0].cards.length], [4, 0, 1]);
  // Tudo na mão dos jogadores: não há carta, e o turno segue.
  const none = act({ ...won, deck: [], discard: [] }, 'p0', { type: 'endTurn' });
  assert.deepEqual(none.events, [{ type: 'turn', who: 'p1' }]);
});

test('R11: trocas válidas (com coringa), valores, +2 no território e vários por turno', () => {
  const S = card('sol'); const M = card('montanha'); const O = card('onda'); const C = card('coringa');
  for (const ok of [[S, S, S], [S, M, O], [C, S, S], [C, S, O], [C, C, M]]) assert.ok(isTradeSet(ok));
  for (const bad of [[S, S, O], [M, O, O], [S, S], [S, S, null], [S, S, card('x')], [C, S, card('x')]]) assert.ok(!isTradeSet(bad));
  const s0 = midGame();
  assert.deepEqual(Array.from({ length: 9 }, (_, n) => tradeValue({ ...s0, trades: n })), [4, 6, 8, 10, 12, 15, 20, 25, 30]);

  const t = midGame({ own: { colombia: 'p0', peru: 'p0' }, free: 3 });
  t.players[0].cards = [card('sol', 'colombia'), card('onda', 'alasca'), card('sol', 'peru'), card('montanha', 'guianas'), card('coringa')];
  assert.throws(() => act(t, 'p0', { type: 'trade', cards: [0, 2, 1] }), /iguais ou 3 diferentes/);
  assert.throws(() => act(t, 'p0', { type: 'trade', cards: [0, 0, 1] }), /3 cartas diferentes/);
  assert.throws(() => act(t, 'p0', { type: 'trade', cards: [0, 1, 9] }), /3 cartas diferentes/);
  assert.throws(() => act(t, 'p0', { type: 'trade' }), /3 cartas diferentes/);
  assert.deepEqual(bestTradeSet(t, 'p0'), [0, 2, 4], 'prefere cartas de territórios seus');
  const r = act(t, 'p0', { type: 'trade', cards: [0, 2, 4] });
  assert.deepEqual([r.state.armies.colombia, r.state.armies.peru, r.state.armies.alasca], [3, 3, 1]);
  assert.deepEqual([r.state.turn.free, r.state.turn.toPlace, r.state.trades], [7, 7, 1], 'exércitos da troca são livres');
  assert.equal(r.state.discard.length, 3);
  assert.deepEqual(r.events, [{ type: 'trade', who: 'p0', value: 4, bonus: ['colombia', 'peru'] }]);
  // Mais de uma troca no mesmo turno, mesmo depois de colocar parte.
  const two = midGame({ own: { colombia: 'p0' }, free: 3 });
  two.players[0].cards = [S, S, S, O];
  let x = act(two, 'p0', { type: 'place', terr: 'colombia', n: 1 }).state;
  x = act(x, 'p0', { type: 'trade', cards: [0, 1, 2] }).state;
  x.players[0].cards.push(M, C);
  x = act(x, 'p0', { type: 'trade', cards: [0, 1, 2] }).state;
  assert.equal(x.turn.free, 2 + 4 + 6);
  const late = { ...t, turn: { ...t.turn, phase: 'attack' } };
  assert.throws(() => act(late, 'p0', { type: 'trade', cards: [0, 2, 4] }), /reforço/);
});

test('R11: com 5 cartas a troca é obrigatória, e com 5 sempre existe uma', () => {
  const s = midGame({ own: { colombia: 'p0' }, free: 3 });
  s.players[0].cards = ['sol', 'sol', 'onda', 'onda', 'montanha'].map((x) => card(x));
  assert.throws(() => act(s, 'p0', { type: 'place', terr: 'colombia', n: 1 }), /5 ou mais cartas/);
  const t = act(s, 'p0', { type: 'trade', cards: [0, 2, 4] }).state;
  assert.equal(act(t, 'p0', { type: 'place', terr: 'colombia', n: 7 }).state.turn.phase, 'attack');
  const syms = ['sol', 'montanha', 'onda', 'coringa'];
  for (let i = 0; i < 4 ** 5; i++) {
    const hand = Array.from({ length: 5 }, (_, k) => card(syms[Math.floor(i / 4 ** k) % 4]));
    assert.ok(tradeSets(hand).length > 0);
  }
});

test('R12 e R13: quem elimina herda as cartas; o alvo eliminado por outro vira objetivo de territórios', () => {
  const s = midGame({ n: 3, own: { colombia: 'p0', venezuela: 'p2' }, armies: { colombia: 60 }, phase: 'attack' });
  s.players[0].cards = [card('sol'), card('sol'), card('sol')];
  s.players[2].cards = [card('onda', 'peru'), card('coringa'), card('montanha')];
  s.players[1].mission = { id: 'elim', type: 'eliminate', text: 'Eliminar J2.', targetId: 'p2' };
  const r = act(s, 'p0', attack('colombia', 'venezuela', { blitz: true }));
  assert.ok(r.events.some((e) => e.type === 'eliminate' && e.who === 'p2' && e.by === 'p0'));
  let e = r.state;
  assert.equal(e.players[2].alive, false);
  assert.equal(e.players[0].cards.length, 6);
  assert.deepEqual(e.players[2].cards, []);
  assert.deepEqual([e.players[1].mission.type, e.players[1].mission.count], ['count', missionNumbers('americas', 3).count]);
  // O eliminado é pulado; quem herdou precisa trocar no próximo reforço.
  e.players[1].mission = { id: 'r1', type: 'regions', regions: ['andino'], extra: 0, total: 0, text: 'x' };
  e = act(e, 'p0', { type: 'occupy', n: 1 }).state;
  e = act(e, 'p0', { type: 'endTurn' }).state;
  assert.equal(e.turn.idx, 1);
  e = act(e, 'p1', { type: 'endTurn', force: true }).state;
  assert.deepEqual([e.turn.idx, e.turn.round], [0, 3]);
  assert.throws(() => act(e, 'p0', { type: 'place', terr: 'colombia', n: 1 }), /5 ou mais cartas/);
});

test('R13: sorteio dos objetivos em todos os mapas', () => {
  for (const map of MAPS) {
    const total = map.data.TERRITORIES.length;
    for (let n = 2; n <= 6; n++) {
      const nums = missionNumbers(map.id, n);
      if (n > 2) {
        assert.equal(nums.count, Math.round(total * 0.57));
        assert.equal(nums.count2, Math.round(total * 0.43));
        assert.equal(nums.total, 0);
      }
      const types = new Set();
      for (let seed = 1; seed <= 80; seed++) {
        const s = createGame({ players: players(n), seed, mapId: map.id });
        for (const p of s.players) {
          const m = p.mission;
          types.add(m.type);
          assert.ok(m.text.endsWith('.'));
          if (m.type === 'eliminate') { assert.notEqual(m.targetId, p.id); assert.ok(s.players.some((x) => x.id === m.targetId)); }
          if (m.type === 'count' || m.type === 'count2') assert.ok(m.text.includes(String(m.count)));
          if (m.type === 'regions') for (const r of m.regions) assert.ok(m.text.includes(map.region[r].name));
        }
        const ids = s.players.filter((p) => p.mission.type === 'regions').map((p) => p.mission.id);
        assert.equal(new Set(ids).size, ids.length, 'sem repetir objetivo de região');
      }
      assert.deepEqual([...types].sort(), ['count', 'count2', 'eliminate', 'regions']);
    }
  }
  assert.ok(createGame({ players: players(3), mode: 'dominacao' }).players.every((p) => p.mission === null));
});

// Joga um `place` com p0 e diz se venceu.
function wins(mission, terrs, { armies = {}, round = 2, n = 4 } = {}) {
  const s = midGame({ n, own: Object.fromEntries(terrs.map((t) => [t, 'p0'])), armies, free: 5, round });
  s.players[0].mission = mission;
  return act(s, 'p0', { type: 'place', terr: terrs[0], n: 1 }).state.winner === 'p0';
}

test('R13: objetivos de região, com e sem região extra', () => {
  for (const m of MISSIONS) {
    const mission = { ...m, total: 0, text: 'x' };
    const base = regionTerrs(...m.regions);
    assert.equal(wins(mission, base.slice(1)), false, `${m.id} incompleto`);
    assert.equal(wins(mission, base), !m.extra, m.id);
    if (m.extra) {
      const other = REGIONS.find((r) => !m.regions.includes(r.id)).id;
      assert.equal(wins(mission, [...base, ...regionTerrs(other).slice(1)]), false, 'região extra incompleta');
      assert.ok(wins(mission, [...base, ...regionTerrs(other)]));
    }
  }
  const total = { type: 'regions', regions: ['brasil'], extra: 0, total: 8, text: 'x' };
  assert.equal(wins(total, regionTerrs('brasil')), false);
  assert.ok(wins(total, [...regionTerrs('brasil'), 'peru', 'bolivia', 'colombia']));
});

test('R13: ter N territórios e ter M com 2 ou mais exércitos', () => {
  const N = { type: 'count', count: 17, text: 'x' };
  assert.equal(wins(N, IDS.slice(0, 16)), false);
  assert.ok(wins(N, IDS.slice(0, 17)));
  const M = { type: 'count2', count: 12, text: 'x' };
  const t = IDS.slice(0, 12); // o primeiro ganha +1 no `place` de teste
  assert.ok(wins(M, t, { armies: Object.fromEntries(t.slice(1).map((x) => [x, 2])) }));
  assert.equal(wins(M, t, { armies: Object.fromEntries(t.slice(2).map((x) => [x, 2])) }), false);
});

test('R13: eliminar o alvo vence; alvo inexistente ou o próprio jogador vira territórios', () => {
  const s = midGame({ n: 3, own: { colombia: 'p0', venezuela: 'p2' }, armies: { colombia: 60 }, phase: 'attack' });
  s.players[0].mission = { id: 'elim', type: 'eliminate', text: 'Eliminar J2.', targetId: 'p2' };
  const r = act(s, 'p0', attack('colombia', 'venezuela', { blitz: true }));
  assert.deepEqual([r.state.turn.phase, r.state.winner, r.state.turn.pending], ['over', 'p0', null]);
  assert.ok(r.state.armies.venezuela >= 1);
  const { count } = missionNumbers('americas', 4);
  for (const targetId of ['p0', 'nao-existe']) {
    assert.equal(wins({ type: 'eliminate', targetId }, IDS.slice(0, count - 1)), false);
    assert.ok(wins({ type: 'eliminate', targetId }, IDS.slice(0, count)));
  }
});

test('R14: vitória só da rodada 2 em diante e só na ação do jogador da vez', () => {
  const N = { type: 'count', count: 5, text: 'x' };
  assert.equal(wins(N, IDS.slice(0, 10), { round: 1 }), false);
  assert.ok(wins(N, IDS.slice(0, 10), { round: 2 }));
  const s = midGame({ own: { colombia: 'p0' }, free: 3 });
  s.players[1].mission = N; // p1 já cumpriu, mas a vez é de p0
  const r = act(s, 'p0', { type: 'place', terr: 'colombia', n: 1 }).state;
  assert.equal(r.winner, null);
  assert.throws(() => act({ ...r, turn: { ...r.turn, phase: 'over' } }, 'p0', { type: 'endTurn' }), /terminou/);
});

test('dominação e último vivo', () => {
  const s = midGame({ mode: 'dominacao', own: { ...ALL, venezuela: 'p1' }, armies: { colombia: 60 }, phase: 'attack' });
  const r = act(s, 'p0', attack('colombia', 'venezuela', { blitz: true }));
  assert.equal(r.state.winner, 'p0');
  assert.ok(r.events.some((e) => e.type === 'eliminate'));
  assert.ok(r.events.some((e) => e.type === 'region' && e.region === 'andino' && e.by === 'p0'));
  const three = midGame({ n: 3, mode: 'dominacao', own: { ...ALL, venezuela: 'p1', alasca: 'p2' }, armies: { colombia: 60 }, phase: 'attack' });
  assert.equal(act(three, 'p0', attack('colombia', 'venezuela', { blitz: true })).state.winner, null);
  const o = midGame({ own: { ...ALL, venezuela: 'p1' }, armies: { colombia: 60 }, phase: 'attack' });
  assert.equal(act(o, 'p0', attack('colombia', 'venezuela', { blitz: true })).state.winner, 'p0');
});

test('redactFor esconde baralho, descarte, sorteio, objetivos e cartas alheios', () => {
  const s = createGame({ players: players(3), seed: 11 });
  s.players.sort((a, b) => a.id.localeCompare(b.id));
  s.players[1].cards = [card('sol', 'peru'), card('onda', 'chile')];
  s.players[0].cards = [card('montanha', 'colombia')];
  s.discard = [card('sol', 'uruguai')];
  const v = redactFor(s, 'p0');
  assert.deepEqual(v.players[0], s.players[0]);
  assert.equal(v.players[1].mission, null);
  assert.deepEqual(v.players[1].cards, [null, null]);
  assert.equal(v.players[2].mission, null);
  assert.deepEqual([v.rng, v.deck, v.discard], [0, [], []]);
  assert.ok(!JSON.stringify(v.players.slice(1)).includes('peru'));
  assert.notEqual(s.players[1].mission, null, 'não muta o original');
  const over = redactFor({ ...structuredClone(s), turn: { ...s.turn, phase: 'over' } }, 'p0');
  assert.deepEqual(over.players[1].cards, s.players[1].cards);
  assert.deepEqual([over.rng, over.deck], [0, []]);
});

test('applyAction não muta a entrada e recusa estado de outra versão', () => {
  const s = midGame({ own: { colombia: 'p0' }, armies: { colombia: 10 }, phase: 'attack' });
  const snap = structuredClone(s);
  act(s, 'p0', attack('colombia', 'venezuela', { blitz: true }));
  act(s, 'p0', { type: 'endTurn' });
  assert.deepEqual(s, snap);
  assert.throws(() => act({ ...s, v: 1 }, 'p0', { type: 'endTurn' }), /Estado inválido/);
});

test('R15: endTurn forçado vale em qualquer fase, troca e respeita o bônus da região', () => {
  const andino = regionTerrs('andino');
  const r = midGame({ own: Object.fromEntries([...andino, 'alasca'].map((t) => [t, 'p0'])), free: 0, regional: { andino: 4 } });
  assert.throws(() => act(r, 'p0', { type: 'endTurn' }), /Coloque/);
  r.players[0].cards = Array.from({ length: 6 }, () => card('sol'));
  const f = act(r, 'p0', { type: 'endTurn', force: true }).state;
  assert.equal(f.turn.idx, 1);
  assert.equal(f.players[0].cards.length, 3, 'fez a troca obrigatória');
  const sum = (s, l) => l.reduce((n, t) => n + s.armies[t], 0);
  assert.equal(sum(f, [...andino, 'alasca']), 6 + 4 + 4);
  assert.ok(sum(f, andino) >= 5 + 4, 'o bônus ficou na região');
  // Rodada 1 e ocupação pendente.
  const one = createGame({ players: players(2), seed: 5 });
  assert.equal(act(one, one.players[0].id, { type: 'endTurn', force: true }).state.turn.idx, 1);
  let o = midGame({ own: { colombia: 'p0' }, armies: { colombia: 60 }, phase: 'attack' });
  o = act(o, 'p0', attack('colombia', 'venezuela', { blitz: true })).state;
  assert.equal(o.turn.phase, 'occupy');
  o = act(o, 'p0', { type: 'endTurn', force: true }).state;
  assert.deepEqual([o.turn.idx, o.turn.pending, o.armies.venezuela], [1, null, 1]);
});

test('botAction é pura, só age na vez dele e usa bônus, trocas e vários movimentos', () => {
  const s = createGame({ players: players(3, true), seed: 2 });
  const snap = structuredClone(s);
  assert.equal(botAction(s, s.players[0].id).type, 'place');
  assert.deepEqual(s, snap);
  assert.equal(botAction(s, s.players[1].id), null);
  const reg = midGame({ own: Object.fromEntries(regionTerrs('andino').map((t) => [t, 'p0'])), free: 3, regional: { andino: 3 } });
  const a = botAction(reg, 'p0');
  assert.ok(regionTerrs('andino').includes(a.terr));
  assert.deepEqual(act(reg, 'p0', a).state.turn.regional, {}, 'gasta o bônus preso');
  reg.players[0].cards = [card('coringa'), card('sol'), card('onda')];
  assert.equal(botAction(reg, 'p0').type, 'trade');
  // Interior cheio: move mais de uma vez no mesmo turno.
  let m = midGame({ own: { ...ALL, alasca: 'p1' }, armies: { patagonia: 9, uruguai: 9, alasca: 90 }, phase: 'move' });
  let moves = 0;
  for (; m.turn.idx === 0; moves++) m = act(m, 'p0', botAction(m, 'p0')).state;
  assert.ok(moves > 2, `${moves - 1} movimentos`);
});

test('simulação: partidas só de bots terminam em todos os mapas, modos e números de jogadores', () => {
  const LIMIT = 6000;
  let longest = 0;
  let games = 0;
  for (const map of MAPS) for (const mode of ['objetivos', 'dominacao']) for (let n = 2; n <= 6; n++) {
    for (let g = 0; g < 12; g++) {
      let s = createGame({ players: players(n, true), mode, seed: 1000 + g * 7919, mapId: map.id });
      let k = 0;
      while (s.turn.phase !== 'over') {
        assert.ok(k < LIMIT, `${map.id}, ${n} jogadores, ${mode}, partida ${g} passou de ${LIMIT} ações`);
        const pid = s.players[s.turn.idx].id;
        s = applyAction(s, pid, botAction(s, pid)).state;
        k++;
      }
      assert.ok(s.turn.round >= 2);
      assert.ok(s.players.find((p) => p.id === s.winner).alive);
      longest = Math.max(longest, k);
      games++;
    }
  }
  assert.equal(games, MAPS.length * 2 * 5 * 12);
  assert.ok(longest < LIMIT);
});

test('chance de conquista: exata, confere com a simulação e é instantânea', () => {
  assert.equal(conquerChance(1, 3), 0);
  // 1 dado contra 1 dado: 15/36.
  assert.ok(Math.abs(conquerChance(2, 1) - 15 / 36) < 1e-12);
  for (const [a, d] of [[4, 3], [8, 6], [3, 4], [12, 5]]) {
    let win = 0;
    const N = 3000;
    for (let i = 0; i < N; i++) {
      const s = midGame({ own: { colombia: 'p0' }, armies: { colombia: a, venezuela: d }, phase: 'attack' });
      s.rng = makeRng(i);
      if (act(s, 'p0', attack('colombia', 'venezuela', { blitz: true })).state.owner.venezuela === 'p0') win++;
    }
    assert.ok(Math.abs(win / N - conquerChance(a, d)) < 0.035, `${a}x${d}: ${win / N} e ${conquerChance(a, d)}`);
  }
  assert.ok(conquerChance(9, 3) > conquerChance(6, 3) && conquerChance(6, 3) > conquerChance(6, 5));
  const big = conquerChance(400, 400);
  assert.ok(big > 0 && big < 1);
});

test('RNG: 128 bits de estado, semente numérica ou de 4 palavras, uniforme e sem repetição', () => {
  const words = [1, 2, 3, 4];
  const a = createGame({ players: players(3), seed: words });
  assert.deepEqual(a, createGame({ players: players(3), seed: words }));
  assert.deepEqual(words, [1, 2, 3, 4], 'não altera a semente recebida');
  assert.ok(a.rng.length === 4 && a.rng.every((w) => Number.isInteger(w) && w >= 0 && w < 2 ** 32));
  assert.equal('seed' in a, false, 'a semente não fica no estado');
  // Cada uma das 4 palavras muda a partida (nada é cortado em 32 bits).
  const seen = new Set([[1, 2, 3, 4], [9, 2, 3, 4], [1, 9, 3, 4], [1, 2, 9, 4], [1, 2, 3, 9]].map((seed) => JSON.stringify(createGame({ players: players(3), seed }).owner)));
  assert.equal(seen.size, 5);
});

test('chance: segue os dados escolhidos e, com pilhas enormes, erra menos de 2 pontos', () => {
  assert.ok(Math.abs(conquerChance(598, 320) - 0.844) < 0.005, `${conquerChance(598, 320)}`);
  assert.ok(Math.abs(conquerChance(598, 320, 3) - 0.8444) < 0.005);
  for (const [a, d] of [[8, 3], [20, 10], [50, 9]]) {
    assert.ok(conquerChance(a, d, 1) < conquerChance(a, d, 2) && conquerChance(a, d, 2) < conquerChance(a, d, 3), `${a}x${d}`);
  }
  assert.equal(conquerChance(2, 4, 1), conquerChance(2, 4, 3), 'com 2 exércitos só há 1 dado');
  // Na fronteira da tabela a aproximação continua a curva exata, com 1, 2 e 3 dados.
  for (const [dice, d] of [[1, 55], [2, 100], [3, 170]]) {
    const step = conquerChance(301, d, dice) - conquerChance(300, d, dice);
    assert.ok(Math.abs(step) < 0.02, `${dice} dados: salto de ${step}`);
  }
  assert.ok(conquerChance(5000, 10) > 0.999 && conquerChance(10, 5000) < 0.001);
  // Atacar até o fim com 1 dado rola sempre 1 dado, e a frequência confere com o número mostrado.
  let win = 0;
  const N = 3000;
  for (let i = 0; i < N; i++) {
    const s = midGame({ own: { colombia: 'p0' }, armies: { colombia: 12, venezuela: 3 }, phase: 'attack' });
    s.rng = makeRng(i);
    const r = act(s, 'p0', attack('colombia', 'venezuela', { blitz: true, dice: 1 }));
    assert.ok(r.events.filter((e) => e.type === 'roll').every((e) => e.a.length === 1));
    if (r.state.owner.venezuela === 'p0') win++;
  }
  assert.ok(Math.abs(win / N - conquerChance(12, 3, 1)) < 0.035, `${win / N} e ${conquerChance(12, 3, 1)}`);
});

test('R13: quem perde o alvo para outro jogador é avisado só na própria missão', () => {
  const s = midGame({ n: 3, own: Object.fromEntries(IDS.map((t) => [t, t === 'venezuela' ? 'p2' : t === 'colombia' ? 'p0' : 'p1'])), armies: { colombia: 90 }, phase: 'attack' });
  s.players[1].mission = { id: 'elim', type: 'eliminate', text: 'Eliminar J2.', targetId: 'p2' };
  const { state, events } = act(s, 'p0', attack('colombia', 'venezuela', { blitz: true }));
  const name = s.players[2].name;
  assert.equal(state.players[1].mission.lostTarget, name);
  assert.equal(state.players[1].mission.type, 'count');
  assert.equal(redactFor(state, 'p1').players[1].mission.lostTarget, name);
  for (const other of ['p0', 'p2']) assert.equal(JSON.stringify(redactFor(state, other)).includes('lostTarget'), false);
  assert.equal(JSON.stringify([events, state.log]).includes('lostTarget'), false);
});

test('colocar com a conta desatualizada é recusado e não passa a vez', () => {
  const s = createGame({ mapId: 'americas', players: [{ id: 'p0', name: 'A' }, { id: 'p1', name: 'B' }, { id: 'p2', name: 'C' }], seed: 7 });
  const pid = s.players[0].id;
  const terr = Object.keys(s.owner).find((t) => s.owner[t] === pid);
  const { toPlace } = s.turn;
  const a = applyAction(s, pid, { type: 'place', terr, n: toPlace - 1, of: toPlace }).state;
  assert.equal(a.turn.toPlace, 1);
  // segundo envio feito com a tela antiga, que ainda mostrava tudo por colocar
  assert.throws(() => applyAction(a, pid, { type: 'place', terr, n: 1, of: toPlace }), /conta mudou/);
  assert.equal(applyAction(a, pid, { type: 'place', terr, n: 1, of: 1 }).state.turn.idx, 1);
});
