import test from 'node:test';
import assert from 'node:assert/strict';
import { recap, logByTurn } from '../js/recap.js';
import { createGame, applyAction, botAction } from '../js/engine.js';
import { getMap } from '../js/maps/index.js';

const map = getMap('americas');
const start = () => createGame({ players: [{ id: 'a', name: 'Ana' }, { id: 'b', name: 'Beto' }, { id: 'c', name: 'Caio' }], seed: 7, mapId: 'americas' });

test('resumo: perdas, defesa, regiões, eliminação e conquistas entre os outros', () => {
  const s = start();
  const region = map.data.REGIONS[0];
  const inR = map.data.TERRITORIES.filter((t) => t.region === region.id).map((t) => t.id);
  const out = map.data.TERRITORIES.filter((t) => t.region !== region.id).map((t) => t.id);
  inR.forEach((t) => { s.owner[t] = 'a'; });
  out.forEach((t, i) => { s.owner[t] = i < 3 ? 'c' : i % 2 ? 'a' : 'b'; s.armies[t] = 4; });
  const now = structuredClone(s);
  now.seq += 5;
  now.owner[inR[0]] = 'b';
  now.armies[out[3]] = 2; // 'a' resistiu
  [0, 1, 2].forEach((i) => { now.owner[out[i]] = 'b'; });
  Object.assign(now.players.find((p) => p.id === 'c'), { alive: false, eliminatedBy: 'b' });
  const lines = recap(s, now, 'a', map).map((l) => l.text);
  const name = (t) => map.terr[t].name;
  assert.equal(lines[0], `Beto tomou ${name(inR[0])} de você`);
  assert.equal(lines[1], `Você resistiu em ${name(out[3])} e perdeu 2 exércitos`);
  assert.ok(lines.includes(`Você perdeu o bônus de ${region.name}`));
  assert.ok(lines.includes('Beto eliminou Caio'));
  assert.ok(lines.includes('Beto tomou 3 territórios de Caio'));
});

test('resumo: nada a dizer sem estado anterior, sem mudança ou em outra partida', () => {
  const s = start();
  assert.deepEqual(recap(null, s, 'a', map), []);
  assert.deepEqual(recap(s, s, 'a', map), []);
  assert.deepEqual(recap(s, { ...structuredClone(s), seq: s.seq + 3 }, 'a', map), []);
  assert.deepEqual(recap({ ...s, seq: 90 }, s, 'a', map), []);
});

test('histórico: um bloco por vez de jogar, do mais recente ao mais antigo, com o resultado de cada batalha', () => {
  let s = start();
  while (s.turn.round < 4 && s.turn.phase !== 'over') { const id = s.players[s.turn.idx].id; s = applyAction(s, id, botAction(s, id)).state; }
  const blocks = logByTurn(s.log);
  assert.equal(blocks[0].who, s.players[s.turn.idx].id);
  assert.ok(blocks.length >= 4);
  assert.ok(blocks.some((b) => b.lines.some((l) => /(tomou|atacou) .+, de .+ \(perdeu \d+, derrubou \d+\)\.$/.test(l))), JSON.stringify(blocks));
  assert.deepEqual(logByTurn(['a', 'b']), [{ who: null, round: null, lines: ['a', 'b'] }]);
  assert.deepEqual(logByTurn(undefined), []);
});

test('histórico: rolagens seguidas do mesmo ataque somam numa linha só', () => {
  let s = start();
  s.turn.round = 2; s.turn.phase = 'attack'; s.turn.toPlace = 0; s.turn.free = 0; s.turn.regional = {};
  const me = s.players[s.turn.idx].id;
  const from = Object.keys(s.owner).find((t) => s.owner[t] === me && map.terr[t].adj.some((n) => s.owner[n] !== me));
  const to = map.terr[from].adj.find((n) => s.owner[n] !== me);
  s.armies[from] = 60; s.armies[to] = 60;
  const n0 = s.log.length;
  for (let i = 0; i < 5; i++) s = applyAction(s, me, { type: 'attack', from, to, dice: 3 }).state;
  assert.equal(s.log.length, n0 + 1);
  const [, a, d] = /perdeu (\d+), derrubou (\d+)/.exec(s.log.at(-1).msg).map(Number);
  assert.deepEqual([a, d], [60 - s.armies[from], 60 - s.armies[to]]);
});
