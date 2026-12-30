// Truques do dono da sala: efeito nas regras e o que cada aparelho recebe.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyAction, applyTrick, tricksOf, redactFor, reinforcementsFor, makeRng, TRICK_GIFT } from '../js/engine.js';
import { packBackup, createLocal } from '../js/net.js';
import { checkCode, cleanCode } from '../js/truques.js';

const people = (n) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `J${i + 1}` }));
const cur = (s) => s.players[s.turn.idx].id;
const pass = (s) => applyAction(s, cur(s), { type: 'endTurn', force: true }).state;
const until = (s, id) => { let x = s; do { x = pass(x); } while (cur(x) !== id); return x; };
const trick = (s, cmd) => applyTrick(s, 'p1', cmd).state;

test('mais exércitos: na hora no próprio reforço, guardados fora dele', () => {
  let s = createGame({ players: people(3), seed: 7 });
  while (cur(s) !== 'p1') s = pass(s);
  const r = applyTrick(s, 'p1', { kind: 'gift' });
  assert.equal(r.visible, true);
  assert.equal(r.state.turn.toPlace, s.turn.toPlace + TRICK_GIFT);
  assert.equal(r.state.turn.trick, TRICK_GIFT);
  assert.equal(r.state.seq, s.seq + 1);
  s = pass(r.state);
  assert.equal(s.turn.trick, undefined);
  s = trick(trick(s, { kind: 'gift' }), { kind: 'gift' });
  assert.equal(tricksOf(s, 'p1').gift, 10);
  s = until(s, 'p1');
  assert.equal(s.turn.toPlace, reinforcementsFor(s, 'p1').total + 10);
  assert.equal(tricksOf(s, 'p1').gift, 0);
  s = until(s, 'p1');
  assert.equal(s.turn.toPlace, reinforcementsFor(s, 'p1').total);
});

test('metade do reforço vale uma vez só e nunca zera', () => {
  let s = createGame({ players: people(3), seed: 3 });
  s = trick(s, { kind: 'half', target: 'p2', on: true });
  s = until(s, 'p2');
  const r = reinforcementsFor(s, 'p2');
  assert.equal(s.turn.trick, -Math.floor(r.total / 2));
  assert.equal(s.turn.toPlace, Math.ceil(r.total / 2));
  s = until(s, 'p2');
  assert.equal(s.turn.free, reinforcementsFor(s, 'p2').base);
});

test('metade do reforço corta também o bônus das regiões', () => {
  let s = createGame({ players: people(2), seed: 3, mapId: 'americas' });
  while (cur(s) !== 'p1') s = pass(s);
  for (const t of Object.keys(s.owner)) s.owner[t] = 'p2'; // tem todas as regiões
  s.owner[Object.keys(s.owner)[0]] = 'p1';
  s = until(trick(s, { kind: 'half', target: 'p2', on: true }), 'p2');
  const r = reinforcementsFor(s, 'p2');
  assert.ok(r.regions.length > 1);
  assert.equal(s.turn.toPlace, Math.ceil(r.total / 2));
  assert.equal(s.turn.toPlace, s.turn.free + Object.values(s.turn.regional).reduce((a, b) => a + b, 0));
  assert.ok(s.turn.free >= 0 && Object.values(s.turn.regional).every((n) => n > 0));
});

test('sorte e azar mudam a média dos dados; sem truque, a rolagem é a de sempre', () => {
  const base = createGame({ players: people(2), seed: 5 });
  while (cur(base) !== 'p1') Object.assign(base, pass(base));
  const from = 'p1';
  const { TERRITORIES } = { TERRITORIES: Object.keys(base.owner) };
  const s = structuredClone(base);
  s.turn.round = 2; s.turn.phase = 'attack';
  let pair = null;
  for (const a of TERRITORIES) for (const b of TERRITORIES) {
    if (!pair && s.owner[a] === from && s.owner[b] !== from) { try { s.armies[a] = 9; applyAction(s, 'p1', { type: 'attack', from: a, to: b }); pair = [a, b]; } catch { s.armies[a] = 1; } }
  }
  const [a, b] = pair;
  const run = (st) => {
    let [x, y] = [0, 0];
    for (let i = 0; i < 1500; i++) {
      st.rng = makeRng(i);
      st.armies[a] = 9; st.armies[b] = 9;
      const roll = applyAction(st, 'p1', { type: 'attack', from: a, to: b, dice: 3 }).events.find((e) => e.type === 'roll');
      assert.ok([...roll.a, ...roll.d].every((v) => v >= 1 && v <= 6) && roll.a.length === 3 && roll.d.length === 3);
      x += roll.a.reduce((p, v) => p + v, 0) / 3; y += roll.d.reduce((p, v) => p + v, 0) / 3;
    }
    return [x / 1500, y / 1500];
  };
  const plain = run(structuredClone(s));
  const lucky = run(trick(s, { kind: 'luck', on: true }));
  const bad = run(trick(s, { kind: 'bad', target: 'p2', on: true }));
  assert.ok(Math.abs(plain[0] - 3.5) < 0.12 && Math.abs(plain[1] - 3.5) < 0.12, plain.join());
  assert.ok(lucky[0] > 3.85 && Math.abs(lucky[1] - 3.5) < 0.12, lucky.join());
  assert.ok(bad[1] < 3.15 && Math.abs(bad[0] - 3.5) < 0.12, bad.join());
  const off = trick(trick(s, { kind: 'bad', target: 'p2', on: true }), { kind: 'bad', target: 'p2', on: false });
  assert.deepEqual(run(off), plain);
});

test('coringa e carta tirada', () => {
  let s = createGame({ players: people(3), seed: 9 });
  s = trick(s, { kind: 'joker' });
  assert.equal(s.players.find((p) => p.id === 'p1').cards.length, 1);
  assert.throws(() => trick(s, { kind: 'card', target: 'p2' }), /não tem cartas/);
  s.players.find((p) => p.id === 'p2').cards = [s.deck.pop(), s.deck.pop()];
  const t = trick(s, { kind: 'card', target: 'p2' });
  assert.deepEqual(t.players.find((p) => p.id === 'p2').cards, s.players.find((p) => p.id === 'p2').cards.slice(0, 1));
  assert.equal(t.discard.length, s.discard.length + 1);
});

test('alvo e truque inválidos são recusados sem mexer no estado', () => {
  const s = createGame({ players: people(3), seed: 9 });
  const copy = structuredClone(s);
  for (const cmd of [{ kind: 'bad', target: 'p1', on: true }, { kind: 'half', target: 'p9', on: true }, { kind: 'bad', target: '__proto__', on: true }, { kind: 'x', target: 'p2' }, {}, null]) assert.throws(() => trick(s, cmd));
  assert.deepEqual(s, copy);
  assert.throws(() => applyAction(s, cur(s), { type: 'trick', kind: 'gift' }), /desconhecida/);
});

test('ninguém recebe os truques: nem no estado, nem na cópia da sala', () => {
  let s = createGame({ players: people(3), seed: 4 });
  while (cur(s) !== 'p1') s = pass(s);
  s = trick(trick(trick(s, { kind: 'luck', on: true }), { kind: 'half', target: 'p2', on: true }), { kind: 'gift' });
  assert.ok(!JSON.stringify(redactFor(s, 'p2')).includes('trick'));
  assert.equal(redactFor(s, 'p1').turn.trick, TRICK_GIFT);
  assert.ok(!JSON.stringify(redactFor(s, 'p1')).includes('tricks'));
  const b = packBackup({ full: s, players: [] }, 0);
  assert.ok(!JSON.stringify(b).includes('trick'));
  assert.ok(s.tricks && s.turn.trick, 'o original continua inteiro');
  const over = structuredClone(s);
  over.turn.phase = 'over';
  assert.ok(!JSON.stringify(redactFor(over, 'p2')).includes('trick'));
});

test('partida nova e outro dono começam sem truques', () => {
  const s = trick(createGame({ players: people(3), seed: 4 }), { kind: 'luck', on: true });
  assert.equal(tricksOf(s, 'p2').luck, false);
  assert.equal(createGame({ players: people(3), seed: 4 }).tricks, undefined);
  const one = createLocal({ names: ['A'], bots: 1, seed: 1 });
  assert.equal(one.trick({ kind: 'luck', on: true }), true);
  assert.equal(one.tricks.luck, true);
  one.leave();
  const two = createLocal({ names: ['A', 'B'], bots: 0, seed: 1 });
  assert.equal(two.trick, undefined);
  two.leave();
});

test('código errado não abre', async () => {
  assert.equal(cleanCode(' Trovão-Azul 12 '), 'trovaoazul12');
  assert.equal(await checkCode('abacate'), false);
  assert.equal(await checkCode(''), false);
  if (process.env.CODIGO) assert.equal(await checkCode(process.env.CODIGO), true);
});
