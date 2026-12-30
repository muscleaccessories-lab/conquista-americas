// Testes do engine (node --test).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame, applyAction, redactFor, reinforcementsFor, attackTargets,
  moveTargets, tradeValue, botAction,
} from '../js/engine.js';
import { TERRITORIES, REGIONS, SETUP_ARMIES, PLAYER_COLORS } from '../js/map-data.js';

const IDS = TERRITORIES.map((t) => t.id);
const players = (n, bots = false) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `J${i}`, isBot: bots }));

// Partida já na rodada 2 (a rodada 1 não tem ataques), fase de reforço do p0, com o mapa dado
// (por padrão tudo de p1, 1 exército).
function midGame({ n = 2, mode = 'objetivos', seed = 7, own = {}, armies = {}, phase = 'reinforce', toPlace = 0, round = 2 } = {}) {
  const s = createGame({ players: players(n), mode, seed });
  for (const t of IDS) { s.owner[t] = 'p1'; s.armies[t] = 1; }
  Object.assign(s.owner, own);
  Object.assign(s.armies, armies);
  s.turn = { idx: 0, round, phase, toPlace, conquered: false, pending: null, lastRoll: null };
  for (const p of s.players) p.mission = { id: 5, text: 'x' };
  return s;
}

const act = (s, pid, a) => applyAction(s, pid, a);

test('mapa: vizinhança simétrica e grafo conexo', () => {
  const byId = Object.fromEntries(TERRITORIES.map((t) => [t.id, t]));
  for (const t of TERRITORIES) for (const n of t.adj) assert.ok(byId[n].adj.includes(t.id), `${t.id}-${n}`);
  const seen = new Set([IDS[0]]);
  const q = [IDS[0]];
  while (q.length) for (const n of byId[q.shift()].adj) if (!seen.has(n)) { seen.add(n); q.push(n); }
  assert.equal(seen.size, 29);
});

test('createGame: distribuição, cores, objetivos e determinismo', () => {
  for (let n = 2; n <= 6; n++) {
    const s = createGame({ players: players(n), mode: 'objetivos', seed: 42 });
    assert.equal(Object.keys(s.owner).length, 29);
    assert.ok(IDS.every((t) => s.armies[t] === 1));
    const counts = s.players.map((p) => IDS.filter((t) => s.owner[t] === p.id).length);
    assert.ok(Math.max(...counts) - Math.min(...counts) <= 1);
    assert.deepEqual(s.players.map((p) => p.color), PLAYER_COLORS.slice(0, n).map((c) => c.hex));
    assert.equal(s.turn.phase, 'setup');
    assert.equal(s.turn.toPlace, SETUP_ARMIES[n]); // o primeiro jogador não tem bônus de posição
    for (const p of s.players) {
      assert.ok(p.mission && p.mission.text);
      if (p.mission.id === 7) assert.notEqual(p.mission.targetId, p.id);
    }
    const nonFive = s.players.map((p) => (p.mission.id === 7 ? `7${p.mission.targetId}` : p.mission.id)).filter((x) => x !== 5);
    assert.equal(new Set(nonFive).size, nonFive.length, 'objetivos sem repetição');
  }
  assert.deepEqual(createGame({ players: players(4), seed: 9 }), createGame({ players: players(4), seed: 9 }));
  assert.equal(createGame({ players: players(3), mode: 'dominacao', seed: 1 }).players[0].mission, null);
  assert.throws(() => createGame({ players: players(1) }), /2 a 6/);
  assert.throws(() => createGame({ players: players(7) }), /2 a 6/);
  assert.throws(() => createGame({ players: players(2), mode: 'xx' }), /Modo/);
});

test('setup: um place por vez, passa ao próximo e começa a rodada 1', () => {
  let s = createGame({ players: players(3), seed: 3 });
  const mine = (pid) => IDS.find((t) => s.owner[t] === pid);
  assert.throws(() => act(s, 'p1', { type: 'place', terr: mine('p1'), n: 1 }), /sua vez/);
  assert.throws(() => act(s, 'p0', { type: 'place', terr: mine('p1'), n: 1 }), /não é seu/);
  assert.throws(() => act(s, 'p0', { type: 'place', terr: mine('p0'), n: 13 }), /só tem 12/);
  s = act(s, 'p0', { type: 'place', terr: mine('p0'), n: 5 }).state;
  assert.equal(s.turn.toPlace, 7);
  let r = act(s, 'p0', { type: 'place', terr: mine('p0'), n: 7 });
  s = r.state;
  assert.equal(s.turn.idx, 1);
  assert.equal(s.turn.toPlace, 13); // 12 + 1 de compensação por jogar depois (revisão de dados)
  assert.deepEqual(r.events, [{ type: 'turn', who: 'p1' }]);
  s = act(s, 'p1', { type: 'place', terr: mine('p1'), n: 13 }).state;
  assert.equal(s.turn.toPlace, 14);
  r = act(s, 'p2', { type: 'place', terr: mine('p2'), n: 14 });
  s = r.state;
  assert.equal(s.turn.round, 1);
  assert.equal(s.turn.idx, 0);
  assert.equal(s.turn.phase, 'reinforce');
  assert.equal(s.turn.toPlace, reinforcementsFor(s, 'p0').total);
});

test('reforço: base mínima 3, metade dos territórios e bônus de região', () => {
  const andino = TERRITORIES.filter((t) => t.region === 'andino').map((t) => t.id);
  let s = midGame({ own: Object.fromEntries(andino.map((t) => [t, 'p0'])) });
  let r = reinforcementsFor(s, 'p0');
  assert.deepEqual(r, { base: 3, regions: [{ id: 'andino', bonus: 3 }], total: 6 });
  const norte = TERRITORIES.filter((t) => t.region === 'norte').map((t) => t.id);
  s = midGame({ own: Object.fromEntries([...norte, ...andino, 'colombia', 'mexico-norte', 'mexico-sul'].map((t) => [t, 'p0'])) });
  r = reinforcementsFor(s, 'p0'); // 15 territórios → 7, + 5 + 3
  assert.equal(r.base, 7);
  assert.equal(r.total, 7 + 5 + 3);
  // Ao terminar de colocar, vai para o ataque.
  s = midGame({ own: { colombia: 'p0' }, phase: 'reinforce', toPlace: 3 });
  s = act(s, 'p0', { type: 'place', terr: 'colombia', n: 3 }).state;
  assert.equal(s.turn.phase, 'attack');
  assert.equal(s.armies.colombia, 4);
});

test('ataque: regras dos dados com semente fixa', () => {
  const base = midGame({ own: { colombia: 'p0' }, armies: { colombia: 10, venezuela: 5 }, phase: 'attack' });
  assert.deepEqual(attackTargets(base, 'colombia').sort(), ['america-central', 'br-norte', 'equador', 'peru', 'venezuela']);
  assert.throws(() => act(base, 'p0', { type: 'attack', from: 'colombia', to: 'guianas' }), /vizinhos/);
  assert.throws(() => act(base, 'p0', { type: 'attack', from: 'colombia', to: 'venezuela', dice: 4 }), /1 a 3/);
  assert.throws(() => act(base, 'p0', { type: 'attack', from: 'venezuela', to: 'colombia' }), /seu/);

  let s = base;
  let checked = 0;
  for (let i = 0; i < 200 && s.armies.colombia >= 2 && s.owner.venezuela === 'p1'; i++) {
    const dice = 1 + (i % Math.min(3, s.armies.colombia - 1));
    const defBefore = s.armies.venezuela;
    const atkBefore = s.armies.colombia;
    const r = act(s, 'p0', { type: 'attack', from: 'colombia', to: 'venezuela', dice });
    const roll = r.events.find((e) => e.type === 'roll');
    assert.equal(roll.a.length, dice);
    assert.equal(roll.d.length, Math.min(2, defBefore));
    assert.deepEqual(roll.a, [...roll.a].sort((x, y) => y - x));
    assert.deepEqual(roll.d, [...roll.d].sort((x, y) => y - x));
    let la = 0; let ld = 0;
    for (let k = 0; k < Math.min(roll.a.length, roll.d.length); k++) (roll.a[k] > roll.d[k] ? ld++ : la++); // empate: defesa
    assert.equal(roll.lossA, la);
    assert.equal(roll.lossD, ld);
    // na conquista, a ocupação mínima já sai da origem (revisão de dados)
    const moved = r.state.turn.phase === 'occupy' ? r.state.turn.pending.min : 0;
    assert.equal(r.state.armies.colombia, atkBefore - la - moved);
    s = r.state;
    if (s.turn.phase === 'occupy') s = act(s, 'p0', { type: 'occupy', n: s.turn.pending.min }).state;
    checked++;
  }
  assert.ok(checked > 3);
  // Mesma semente, mesmo resultado.
  const a1 = act(base, 'p0', { type: 'attack', from: 'colombia', to: 'venezuela' });
  const a2 = act(base, 'p0', { type: 'attack', from: 'colombia', to: 'venezuela' });
  assert.deepEqual(a1.events, a2.events);
  // Sem exércitos suficientes.
  const weak = midGame({ own: { colombia: 'p0' }, armies: { colombia: 1 }, phase: 'attack' });
  assert.throws(() => act(weak, 'p0', { type: 'attack', from: 'colombia', to: 'venezuela' }), /pelo menos 2/);
  assert.deepEqual(attackTargets(weak, 'colombia'), []);
});

test('ataque rápido e ocupação com mínimo e máximo', () => {
  const s0 = midGame({ own: { colombia: 'p0' }, armies: { colombia: 30, venezuela: 3 }, phase: 'attack' });
  const r = act(s0, 'p0', { type: 'attack', from: 'colombia', to: 'venezuela', blitz: true });
  const s = r.state;
  assert.equal(s.owner.venezuela, 'p0');
  assert.equal(s.turn.phase, 'occupy');
  assert.equal(s.turn.conquered, true);
  assert.ok(r.events.filter((e) => e.type === 'roll').length >= 1);
  assert.ok(r.events.some((e) => e.type === 'conquer' && e.terr === 'venezuela' && e.by === 'p0'));
  const { min, max } = s.turn.pending;
  assert.equal(min, s.turn.lastRoll.a.length);
  assert.equal(max, s.armies.colombia + min - 1); // o mínimo já foi para o conquistado
  assert.equal(s.armies.venezuela, min);
  assert.throws(() => act(s, 'p0', { type: 'occupy', n: min - 1 }), /Mova entre/);
  assert.throws(() => act(s, 'p0', { type: 'occupy', n: max + 1 }), /Mova entre/);
  assert.throws(() => act(s, 'p0', { type: 'attack', from: 'colombia', to: 'peru' }), /hora de atacar/);
  assert.throws(() => act(s, 'p0', { type: 'endTurn' }), /Ocupe/);
  const o = act(s, 'p0', { type: 'occupy', n: max }).state;
  assert.equal(o.armies.venezuela, max);
  assert.equal(o.armies.colombia, 1);
  assert.equal(o.turn.phase, 'attack');
  // min limitado ao max: origem com 2 exércitos, 1 dado.
  const t0 = midGame({ own: { colombia: 'p0' }, armies: { colombia: 2, venezuela: 1 }, phase: 'attack' });
  let t = t0;
  for (let i = 0; i < 50 && t.turn.phase !== 'occupy'; i++) {
    t = { ...t0, rng: i + 1 };
    t = act(t, 'p0', { type: 'attack', from: 'colombia', to: 'venezuela' }).state;
  }
  assert.equal(t.turn.phase, 'occupy');
  assert.deepEqual([t.turn.pending.min, t.turn.pending.max], [1, 1]);
});

test('movimento: só por caminho próprio, deixa 1, encerra o turno', () => {
  const own = { colombia: 'p0', peru: 'p0', bolivia: 'p0', chile: 'p0', guianas: 'p0' };
  const s = midGame({ own, armies: { colombia: 6 }, phase: 'attack' });
  assert.deepEqual(moveTargets(s, 'colombia').sort(), ['bolivia', 'chile', 'peru']);
  assert.throws(() => act(s, 'p0', { type: 'move', from: 'colombia', to: 'guianas', n: 1 }), /caminho/);
  assert.throws(() => act(s, 'p0', { type: 'move', from: 'colombia', to: 'chile', n: 6 }), /1 a 5/);
  assert.throws(() => act(s, 'p0', { type: 'move', from: 'colombia', to: 'venezuela', n: 1 }), /seus/);
  const r = act(s, 'p0', { type: 'move', from: 'colombia', to: 'chile', n: 5 });
  assert.equal(r.state.armies.colombia, 1);
  assert.equal(r.state.armies.chile, 6);
  assert.equal(r.state.turn.idx, 1);
  assert.equal(r.state.turn.phase, 'reinforce');
  assert.ok(r.events.some((e) => e.type === 'turn' && e.who === 'p1'));
  // endAttack leva à fase de movimento.
  const m = act(s, 'p0', { type: 'endAttack' }).state;
  assert.equal(m.turn.phase, 'move');
  assert.throws(() => act(m, 'p0', { type: 'attack', from: 'colombia', to: 'venezuela' }), /hora de atacar/);
});

test('cartas: ganha ao conquistar, valores e regras de troca', () => {
  // valores da troca global
  const s = midGame();
  const vals = [];
  for (let n = 0; n < 9; n++) vals.push(tradeValue({ ...s, trades: n }));
  assert.deepEqual(vals, [4, 6, 8, 10, 12, 15, 20, 25, 30]);

  // Sem conquista não ganha carta; com conquista ganha.
  const a = midGame({ own: { colombia: 'p0' }, phase: 'attack' });
  let r = act(a, 'p0', { type: 'endTurn' });
  assert.equal(r.state.players[0].cards.length, 0);
  r = act({ ...a, turn: { ...a.turn, conquered: true } }, 'p0', { type: 'endTurn' });
  assert.equal(r.state.players[0].cards.length, 1);
  assert.ok(['sol', 'montanha', 'onda'].includes(r.state.players[0].cards[0]));
  assert.ok(r.events.some((e) => e.type === 'card' && e.who === 'p0'));

  // Troca
  const t = midGame({ own: { colombia: 'p0' }, toPlace: 3 });
  t.players[0].cards = ['sol', 'onda', 'sol', 'montanha'];
  assert.throws(() => act(t, 'p0', { type: 'trade', cards: [0, 2, 1] }), /iguais ou 3 diferentes/);
  assert.throws(() => act(t, 'p0', { type: 'trade', cards: [0, 0, 1] }), /3 cartas diferentes/);
  assert.throws(() => act(t, 'p0', { type: 'trade', cards: [0, 1, 9] }), /3 cartas diferentes/);
  r = act(t, 'p0', { type: 'trade', cards: [0, 1, 3] });
  assert.deepEqual(r.state.players[0].cards, ['sol']);
  assert.equal(r.state.turn.toPlace, 7);
  assert.equal(r.state.trades, 1);
  assert.deepEqual(r.events, [{ type: 'trade', who: 'p0', value: 4 }]);
  const atk = { ...t, turn: { ...t.turn, phase: 'attack' } };
  assert.throws(() => act(atk, 'p0', { type: 'trade', cards: [0, 1, 3] }), /reforço/);
});

test('troca obrigatória com 5 cartas', () => {
  const s = midGame({ own: { colombia: 'p0' }, toPlace: 3 });
  s.players[0].cards = ['sol', 'sol', 'onda', 'onda', 'montanha'];
  assert.throws(() => act(s, 'p0', { type: 'place', terr: 'colombia', n: 1 }), /5 ou mais cartas/);
  const t = act(s, 'p0', { type: 'trade', cards: [0, 2, 4] }).state;
  assert.equal(t.players[0].cards.length, 2);
  const p = act(t, 'p0', { type: 'place', terr: 'colombia', n: 7 }).state;
  assert.equal(p.turn.phase, 'attack');
});

test('eliminação: herda cartas e objetivo de eliminar vira o de territórios (5)', () => {
  const s = midGame({ n: 3, own: { colombia: 'p0', venezuela: 'p2' }, armies: { colombia: 40, venezuela: 1 }, phase: 'attack' });
  s.players[0].cards = ['sol'];
  s.players[2].cards = ['onda', 'montanha'];
  s.players[1].mission = { id: 7, text: 'Eliminar J2.', targetId: 'p2' };
  const r = act(s, 'p0', { type: 'attack', from: 'colombia', to: 'venezuela', blitz: true });
  assert.ok(r.events.some((e) => e.type === 'eliminate' && e.who === 'p2' && e.by === 'p0'));
  const st = r.state;
  assert.equal(st.players[2].alive, false);
  assert.deepEqual(st.players[0].cards, ['sol', 'onda', 'montanha']);
  assert.deepEqual(st.players[2].cards, []);
  assert.equal(st.players[1].mission.id, 5);
  // O eliminado é pulado na ordem dos turnos.
  let e = act(st, 'p0', { type: 'occupy', n: st.turn.pending.min }).state;
  e.players[1].mission = { id: 2, text: 'x' }; // p1 tem 27 territórios: evita vitória por 18
  e = act(e, 'p0', { type: 'endTurn' }).state;
  assert.equal(e.turn.idx, 1);
  const p1t = IDS.find((x) => e.owner[x] === 'p1');
  e = act(e, 'p1', { type: 'place', terr: p1t, n: e.turn.toPlace }).state;
  e = act(e, 'p1', { type: 'endTurn' }).state;
  assert.equal(e.turn.idx, 0);
  assert.equal(e.turn.round, 3); // midGame começa na rodada 2
});

function regionTerrs(...regions) {
  return TERRITORIES.filter((t) => regions.includes(t.region)).map((t) => t.id);
}

test('objetivos de região (1 a 4) dão vitória', () => {
  // 4 jogadores: só o objetivo 3 pede total mínimo (14 territórios = 11 das regiões + 3).
  const cases = { 1: ['norte', 'brasil'], 2: ['central', 'andino', 'cone'], 3: ['brasil', 'cone'], 4: ['norte', 'andino'] };
  for (const [id, regs] of Object.entries(cases)) {
    const terrs = regionTerrs(...regs);
    if (id === '3') terrs.push('colombia', 'peru', 'equador');
    const s = midGame({ n: 4, own: Object.fromEntries(terrs.map((t) => [t, 'p0'])), toPlace: 2 });
    s.players[0].mission = { id: Number(id), text: 'x' };
    // falta um território: não vence
    const almost = structuredClone(s);
    almost.owner[terrs[0]] = 'p1';
    const r0 = act(almost, 'p0', { type: 'place', terr: terrs[1], n: 1 });
    assert.equal(r0.state.turn.phase, 'reinforce', `objetivo ${id} incompleto`);
    const r = act(s, 'p0', { type: 'place', terr: terrs[0], n: 1 });
    assert.equal(r.state.turn.phase, 'over', `objetivo ${id}`);
    assert.equal(r.state.winner, 'p0');
    assert.deepEqual(r.events.at(-1), { type: 'win', who: 'p0' });
    assert.throws(() => act(r.state, 'p0', { type: 'endTurn' }), /terminou/);
  }
});

test('objetivos 5 (18 territórios) e 6 (14 com 2+) com 4 jogadores', () => {
  const t18 = IDS.slice(0, 18);
  let s = midGame({ n: 4, own: Object.fromEntries(t18.slice(0, 17).map((t) => [t, 'p0'])), toPlace: 2 });
  assert.equal(act(s, 'p0', { type: 'place', terr: t18[0], n: 1 }).state.turn.phase, 'reinforce');
  s.owner[t18[17]] = 'p0';
  assert.equal(act(s, 'p0', { type: 'place', terr: t18[0], n: 1 }).state.winner, 'p0');

  const t14 = IDS.slice(0, 14);
  s = midGame({ n: 4, own: Object.fromEntries(t14.map((t) => [t, 'p0'])), armies: Object.fromEntries(t14.map((t) => [t, 2])), toPlace: 2 });
  s.players[0].mission = { id: 6, text: 'x' };
  s.armies[t14[5]] = 1;
  assert.equal(act(s, 'p0', { type: 'place', terr: t14[0], n: 1 }).state.turn.phase, 'reinforce');
  assert.equal(act(s, 'p0', { type: 'place', terr: t14[5], n: 1 }).state.winner, 'p0');
});

test('objetivo 7: vence quem elimina o alvo', () => {
  const s = midGame({ n: 3, own: { colombia: 'p0', venezuela: 'p2' }, armies: { colombia: 40, venezuela: 1 }, phase: 'attack' });
  s.players[0].mission = { id: 7, text: 'Eliminar J2.', targetId: 'p2' };
  const r = act(s, 'p0', { type: 'attack', from: 'colombia', to: 'venezuela', blitz: true });
  assert.equal(r.state.turn.phase, 'over');
  assert.equal(r.state.winner, 'p0');
  assert.equal(r.state.turn.pending, null);
  assert.ok(r.state.armies.venezuela >= 1, 'ocupação mínima aplicada ao vencer');
});

test('dominação e último vivo', () => {
  const all = Object.fromEntries(IDS.map((t) => [t, 'p0']));
  const s = midGame({ mode: 'dominacao', own: { ...all, venezuela: 'p1' }, armies: { colombia: 40 }, phase: 'attack' });
  for (const p of s.players) p.mission = null;
  const r = act(s, 'p0', { type: 'attack', from: 'colombia', to: 'venezuela', blitz: true });
  assert.equal(r.state.winner, 'p0');
  assert.ok(r.events.some((e) => e.type === 'eliminate'));
  // Modo objetivos: eliminar todos também vence (último vivo).
  const o = midGame({ own: { ...all, venezuela: 'p1' }, armies: { colombia: 40 }, phase: 'attack' });
  o.players[0].mission = { id: 1, text: 'x' };
  o.owner['alasca'] = 'p0';
  assert.equal(act(o, 'p0', { type: 'attack', from: 'colombia', to: 'venezuela', blitz: true }).state.winner, 'p0');
});

test('redactFor esconde objetivos e cartas alheios', () => {
  const s = createGame({ players: players(3), mode: 'objetivos', seed: 11 });
  s.players[1].cards = ['sol', 'onda'];
  s.players[0].cards = ['montanha'];
  const v = redactFor(s, 'p0');
  assert.deepEqual(v.players[0].mission, s.players[0].mission);
  assert.deepEqual(v.players[0].cards, ['montanha']);
  assert.equal(v.players[1].mission, null);
  assert.deepEqual(v.players[1].cards, [null, null]);
  assert.equal(v.players[2].mission, null);
  assert.equal(v.rng, 0);
  assert.notEqual(s.players[1].mission, null, 'não muta o original');
  const over = { ...structuredClone(s), turn: { ...s.turn, phase: 'over' } };
  assert.deepEqual(redactFor(over, 'p0').players[1].cards, ['sol', 'onda']);
});

test('applyAction não muta a entrada', () => {
  const s = midGame({ own: { colombia: 'p0' }, armies: { colombia: 10 }, phase: 'attack' });
  const snap = structuredClone(s);
  act(s, 'p0', { type: 'attack', from: 'colombia', to: 'venezuela', blitz: true });
  act(s, 'p0', { type: 'endTurn' });
  assert.deepEqual(s, snap);
});

test('endTurn forçado (passar a vez de ausente) funciona em qualquer fase', () => {
  let s = createGame({ players: players(2), seed: 5 });
  s = act(s, 'p0', { type: 'endTurn', force: true }).state;
  assert.equal(s.turn.idx, 1);
  assert.equal(s.turn.phase, 'setup');
  const r = midGame({ own: { colombia: 'p0' }, toPlace: 5 });
  assert.throws(() => act(r, 'p0', { type: 'endTurn' }), /Coloque/);
  const f = act(r, 'p0', { type: 'endTurn', force: true }).state;
  assert.equal(f.armies.colombia, 6);
  assert.equal(f.turn.idx, 1);
});

test('botAction devolve sempre ação válida e é pura', () => {
  const s = createGame({ players: players(3, true), seed: 2 });
  const snap = structuredClone(s);
  const a = botAction(s, 'p0');
  assert.equal(a.type, 'place');
  assert.deepEqual(s, snap);
  assert.equal(botAction(s, 'p1'), null);
});

test('simulação: 200 partidas só de bots terminam sem travar', () => {
  const LIMIT = 20000;
  let maxActions = 0;
  for (let g = 0; g < 200; g++) {
    const n = 2 + (g % 5);
    const mode = g % 2 ? 'objetivos' : 'dominacao';
    let s = createGame({ players: players(n, true), mode, seed: 1000 + g });
    let k = 0;
    while (s.turn.phase !== 'over') {
      assert.ok(k < LIMIT, `partida ${g} (${n} jogadores, ${mode}) passou de ${LIMIT} ações`);
      const pid = s.players[s.turn.idx].id;
      const a = botAction(s, pid);
      assert.ok(a, 'bot sem ação');
      s = applyAction(s, pid, a).state;
      k++;
    }
    assert.ok(s.winner);
    assert.ok(s.players.find((p) => p.id === s.winner).alive);
    maxActions = Math.max(maxActions, k);
  }
  assert.ok(maxActions < LIMIT);
});

test('regiões: bônus definidos', () => {
  assert.equal(REGIONS.length, 5);
});
