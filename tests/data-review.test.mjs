// Revisão de dados (node --test): mapa x geometria, nomes, dados, equilíbrio e invariantes do estado.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame, applyAction, botAction, missionCount, missionTotal, setupArmiesFor,
} from '../js/engine.js';
import {
  TERRITORIES, REGIONS, SEA_LINKS, SETUP_ARMIES, TERRITORY_BY_ID,
} from '../js/map-data.js';
import { SHAPES } from '../js/map-geo.js';

const IDS = TERRITORIES.map((t) => t.id);
const players = (n, bots = true) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `J${i}`, isBot: bots }));
const pairKey = (a, b) => [a, b].sort().join('|');
const SEA = new Set(SEA_LINKS.map(([a, b]) => pairKey(a, b)));

// PRNG próprio do teste (mulberry32), para os testes serem reprodutíveis.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    let t = (s = (s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- 1. Mapa x geometria ----------

// Pontos (vértices) de um "d" com M/L/H/V/Z absolutos ou relativos (o gerador só usa M, l e z).
function pathPoints(d) {
  const out = [];
  const tk = d.match(/[MmLlHhVvZz]|-?(?:\d+\.?\d*|\.\d+)/g) || [];
  let c = ''; let x = 0; let y = 0; let sx = 0; let sy = 0; let i = 0;
  while (i < tk.length) {
    const t = tk[i];
    if (/[A-Za-z]/.test(t)) {
      c = t; i++;
      if (c === 'z' || c === 'Z') { x = sx; y = sy; }
      continue;
    }
    const a = Number(t);
    if (c === 'H') { x = a; i++; } else if (c === 'h') { x += a; i++; } else if (c === 'V') { y = a; i++; } else if (c === 'v') { y += a; i++; } else {
      const b = Number(tk[i + 1]); i += 2;
      if (c === 'M' || c === 'm') {
        if (c === 'm') { x += a; y += b; } else { x = a; y = b; }
        sx = x; sy = y; c = c === 'm' ? 'l' : 'L';
      } else if (c === 'l') { x += a; y += b; } else { x = a; y = b; }
    }
    out.push([x, y]);
  }
  return out;
}

// Menor distância entre vértices de dois contornos (grade de 4 unidades; acima disso devolve Infinity).
function minDist(A, B) {
  const C = 4;
  const grid = new Map();
  for (const p of B) {
    const k = `${Math.floor(p[0] / C)},${Math.floor(p[1] / C)}`;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(p);
  }
  let m = Infinity;
  for (const p of A) {
    const gx = Math.floor(p[0] / C); const gy = Math.floor(p[1] / C);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const q of grid.get(`${gx + dx},${gy + dy}`) || []) m = Math.min(m, Math.hypot(p[0] - q[0], p[1] - q[1]));
    }
  }
  return m;
}

test('mapa: quem divide fronteira no desenho é vizinho, e vice-versa (fora as ligações por mar)', () => {
  const pts = Object.fromEntries(IDS.map((id) => [id, pathPoints(SHAPES[id].d)]));
  const touchingNotAdj = [];
  const adjNotTouching = [];
  for (let i = 0; i < IDS.length; i++) {
    for (let j = i + 1; j < IDS.length; j++) {
      const a = IDS[i]; const b = IDS[j];
      const d = minDist(pts[a], pts[b]);
      const adj = TERRITORY_BY_ID[a].adj.includes(b);
      if (d < 3 && !adj) touchingNotAdj.push(`${a}–${b} (${d.toFixed(1)})`);
      if (adj && !SEA.has(pairKey(a, b)) && d >= 3) adjNotTouching.push(`${a}–${b}`);
    }
  }
  assert.deepEqual(touchingNotAdj, [], 'encostam no desenho mas não são vizinhos');
  assert.deepEqual(adjNotTouching, [], 'vizinhos por terra sem fronteira no desenho (deveriam estar em SEA_LINKS)');
  // Toda ligação por mar liga vizinhos de verdade.
  for (const [a, b] of SEA_LINKS) assert.ok(TERRITORY_BY_ID[a].adj.includes(b), `${a}–${b}`);
});

test('mapa: listas de vizinhos sem repetição nem auto-ligação; ids e nomes únicos', () => {
  for (const t of TERRITORIES) {
    assert.equal(new Set(t.adj).size, t.adj.length, `${t.id}: vizinho repetido`);
    assert.ok(!t.adj.includes(t.id), `${t.id}: vizinho de si mesmo`);
    assert.ok(REGIONS.some((r) => r.id === t.region), `${t.id}: região inexistente`);
  }
  assert.equal(new Set(TERRITORIES.map((t) => t.name)).size, TERRITORIES.length, 'nomes repetidos');
  assert.equal(new Set(REGIONS.map((r) => r.name)).size, REGIONS.length);
});

test('mapa: nomes em português com acentuação correta', () => {
  const names = [...TERRITORIES.map((t) => t.name), ...REGIONS.map((r) => r.name)].join(' | ');
  // Grafias sem acento que não podem aparecer.
  for (const bad of ['Groenlandia', 'Canada', 'Mexico', 'Colombia', 'Bolivia', 'Patagonia', 'America ']) {
    assert.ok(!new RegExp(`\\b${bad}`).test(names), `grafia sem acento: ${bad}`);
  }
  const expected = {
    groenlandia: 'Groenlândia', 'noroeste-canada': 'Noroeste do Canadá', 'mexico-norte': 'Norte do México',
    colombia: 'Colômbia', bolivia: 'Bolívia', patagonia: 'Patagônia', 'america-central': 'América Central',
  };
  for (const [id, name] of Object.entries(expected)) assert.equal(TERRITORY_BY_ID[id].name, name);
  for (const n of names.split(' | ')) assert.equal(n, n.trim(), `espaço sobrando em "${n}"`);
});

test('regiões: bônus acompanha o número de territórios de fronteira', () => {
  for (const r of REGIONS) {
    const terrs = TERRITORIES.filter((t) => t.region === r.id);
    const borders = terrs.filter((t) => t.adj.some((n) => TERRITORY_BY_ID[n].region !== r.id)).length;
    // Regra de revisão: bônus >= 3/4 das fronteiras (arredondado para cima) e entre 2 e 6.
    assert.ok(r.bonus >= Math.ceil(borders * 0.75), `${r.id}: bônus ${r.bonus} baixo para ${borders} fronteiras`);
    assert.ok(r.bonus >= 2 && r.bonus <= 6, `${r.id}: bônus fora de 2..6`);
  }
});

// ---------- 2. Dados ----------

// Distribuição exata de perdas do atacante (0..min(a,d)) para a dados contra d dados, empate da defesa.
function exactLosses(a, d) {
  const n = Math.min(a, d);
  const counts = Array(n + 1).fill(0);
  let total = 0;
  const rollAll = (k, acc, cb) => {
    if (k === 0) { cb(acc); return; }
    for (let f = 1; f <= 6; f++) rollAll(k - 1, [...acc, f], cb);
  };
  rollAll(a + d, [], (faces) => {
    const ra = faces.slice(0, a).sort((x, y) => y - x);
    const rd = faces.slice(a).sort((x, y) => y - x);
    let lossA = 0;
    for (let i = 0; i < n; i++) if (ra[i] <= rd[i]) lossA++;
    counts[lossA]++;
    total++;
  });
  return counts.map((c) => c / total);
}

test('dados: distribuição exata confere com a tabela clássica (3x2 = 37,2% / 33,6% / 29,3%)', () => {
  const p = exactLosses(3, 2);
  assert.ok(Math.abs(p[0] - 2890 / 7776) < 1e-12);
  assert.ok(Math.abs(p[1] - 2611 / 7776) < 1e-12);
  assert.ok(Math.abs(p[2] - 2275 / 7776) < 1e-12);
  assert.ok(Math.abs(exactLosses(1, 1)[0] - 15 / 36) < 1e-12); // 1x1: atacante vence 41,7%
  assert.ok(Math.abs(exactLosses(2, 2)[0] - 295 / 1296) < 1e-12); // 2x2: 22,8% / 32,4% / 44,8%
});

test('dados: o engine resolve cada rolagem pela SPEC e a distribuição empírica bate com a teórica', () => {
  const N = 12000;
  const faceCount = Array(7).fill(0);
  let faces = 0;
  for (const [aDice, dDice] of [[1, 1], [2, 1], [3, 1], [1, 2], [2, 2], [3, 2]]) {
    const s0 = createGame({ players: players(2, false), seed: 77 });
    for (const t of IDS) { s0.owner[t] = 'p1'; s0.armies[t] = 1; }
    s0.owner.colombia = 'p0';
    s0.turn = { idx: 0, round: 2, phase: 'attack', toPlace: 0, conquered: false, pending: null, lastRoll: null };
    const exact = exactLosses(aDice, dDice);
    const seen = Array(exact.length).fill(0);
    let rngState = 12345 + aDice * 10 + dDice;
    for (let i = 0; i < N; i++) {
      s0.armies.colombia = 10;
      s0.armies.venezuela = dDice; // 1 exército = 1 dado de defesa; 2+ = 2 dados
      s0.rng = rngState;
      const { state, events } = applyAction(s0, 'p0', { type: 'attack', from: 'colombia', to: 'venezuela', dice: aDice });
      rngState = state.rng;
      const roll = events.find((e) => e.type === 'roll');
      assert.equal(roll.a.length, aDice);
      assert.equal(roll.d.length, dDice);
      // empate vence a defesa, comparando os maiores pares
      let la = 0;
      for (let k = 0; k < Math.min(aDice, dDice); k++) if (roll.a[k] <= roll.d[k]) la++;
      assert.equal(roll.lossA, la);
      assert.equal(roll.lossA + roll.lossD, Math.min(aDice, dDice));
      seen[roll.lossA]++;
      for (const f of [...roll.a, ...roll.d]) { faceCount[f]++; faces++; }
    }
    for (let k = 0; k < exact.length; k++) {
      const emp = seen[k] / N;
      const sigma = Math.sqrt((exact[k] * (1 - exact[k])) / N);
      assert.ok(Math.abs(emp - exact[k]) < 4 * sigma + 1e-9,
        `${aDice}x${dDice}: atacante perde ${k}: empírico ${(emp * 100).toFixed(1)}% x teórico ${(exact[k] * 100).toFixed(1)}%`);
    }
  }
  for (let f = 1; f <= 6; f++) assert.ok(Math.abs(faceCount[f] / faces - 1 / 6) < 0.006, `face ${f}`);
});

// ---------- 3. Equilíbrio ----------

function playBots(n, mode, seed) {
  let s = createGame({ players: players(n), mode, seed });
  const startMission = s.players.map((p) => (p.mission ? p.mission.id : null));
  for (let k = 0; s.turn.phase !== 'over'; k++) {
    if (k > 30000) throw new Error('partida travada');
    const pid = s.players[s.turn.idx].id;
    s = applyAction(s, pid, botAction(s, pid)).state;
  }
  return { s, winnerIdx: s.players.findIndex((p) => p.id === s.winner), startMission };
}

test('equilíbrio: 2 e 3 jogadores (objetivos) duram ~6 rodadas e ninguém vence na rodada 1', () => {
  for (const [n, minAvg] of [[2, 5.4], [3, 5.8]]) {
    const G = 150;
    let sum = 0; let first = 0; let early = 0;
    for (let g = 0; g < G; g++) {
      const { s, winnerIdx } = playBots(n, 'objetivos', 5000 + g * 7919);
      assert.ok(s.turn.round >= 2, 'a rodada 1 não tem ataques: ninguém vence nela');
      sum += s.turn.round;
      if (winnerIdx === 0) first++;
      if (s.turn.round <= 2) early++;
    }
    assert.ok(sum / G >= minAvg, `${n} jogadores: média de ${(sum / G).toFixed(1)} rodadas`);
    assert.ok(first / G < (n === 2 ? 0.8 : 0.45), `${n} jogadores: primeiro vence ${(100 * first / G).toFixed(0)}%`);
    assert.ok(early / G < 0.15, `${n} jogadores: ${(100 * early / G).toFixed(0)}% acabam na rodada 2`);
  }
});

test('equilíbrio: objetivos de contagem escalam por número de jogadores e o texto mostra o número', () => {
  assert.deepEqual([2, 3, 4, 5, 6].map((n) => missionCount(5, n)), [24, 21, 18, 18, 18]);
  assert.deepEqual([2, 3, 4, 5, 6].map((n) => missionCount(6, n)), [20, 17, 14, 14, 14]);
  assert.deepEqual([2, 3, 4].map((n) => missionTotal(3, n)), [20, 16, 14]);
  assert.equal(missionTotal(1, 4), 0);
  const seenText = new Set();
  for (let n = 2; n <= 6; n++) {
    for (let seed = 1; seed <= 80; seed++) {
      for (const p of createGame({ players: players(n), seed }).players) {
        const m = p.mission;
        seenText.add(`${n}:${m.id}`);
        if (m.id === 5) assert.equal(m.text, `Controlar ${missionCount(5, n)} territórios.`);
        if (m.id === 6) assert.equal(m.text, `Controlar ${missionCount(6, n)} territórios com pelo menos 2 exércitos em cada.`);
        if (m.id >= 1 && m.id <= 4) {
          const total = missionTotal(m.id, n);
          if (total) assert.ok(m.text.endsWith(`com pelo menos ${total} territórios no total.`), m.text);
          else assert.ok(!/\d/.test(m.text), m.text);
        }
      }
    }
  }
  for (let n = 2; n <= 6; n++) for (let id = 1; id <= 6; id++) assert.ok(seenText.has(`${n}:${id}`), `objetivo ${id} nunca sorteado com ${n}`);
});

test('equilíbrio: compensação de posição no posicionamento inicial', () => {
  assert.equal(setupArmiesFor(2, 0), SETUP_ARMIES[2]);
  assert.ok(setupArmiesFor(2, 1) > SETUP_ARMIES[2]);
  for (let n = 2; n <= 6; n++) for (let i = 1; i < n; i++) assert.ok(setupArmiesFor(n, i) >= setupArmiesFor(n, i - 1));
});

test('rodada 1: só reforço (e movimento), sem ataques', () => {
  let s = createGame({ players: players(2, false), seed: 4 });
  while (s.turn.phase === 'setup') {
    const pid = s.players[s.turn.idx].id;
    s = applyAction(s, pid, { type: 'endTurn', force: true }).state;
  }
  assert.equal(s.turn.round, 1);
  const terr = IDS.find((t) => s.owner[t] === 'p0');
  s = applyAction(s, 'p0', { type: 'place', terr, n: s.turn.toPlace }).state;
  assert.equal(s.turn.phase, 'move');
  const from = IDS.find((t) => s.owner[t] === 'p0' && s.armies[t] >= 2 && TERRITORY_BY_ID[t].adj.some((n) => s.owner[n] !== 'p0'));
  const to = TERRITORY_BY_ID[from].adj.find((n) => s.owner[n] !== 'p0');
  assert.throws(() => applyAction(s, 'p0', { type: 'attack', from, to }), /primeira rodada/);
  s = applyAction(s, 'p0', { type: 'endTurn' }).state;
  assert.equal(s.turn.idx, 1);
});

// ---------- 4. Invariantes do estado (teste de propriedade) ----------

function randomAction(s, r) {
  const p = s.players[s.turn.idx];
  const mine = IDS.filter((t) => s.owner[t] === p.id);
  const pick = (arr) => arr[Math.floor(r() * arr.length)];
  const x = r();
  if (x < 0.05) return { type: pick(['place', 'trade', 'attack', 'occupy', 'endAttack', 'move', 'endTurn', 'nada']), terr: pick(IDS), from: pick(IDS), to: pick(IDS), n: Math.floor(r() * 8) - 2, cards: [0, 1, 2] };
  if (x < 0.08) return { type: 'endTurn', force: true };
  switch (s.turn.phase) {
    case 'setup':
    case 'reinforce':
      if (p.cards.length >= 3 && r() < 0.5) return { type: 'trade', cards: [0, 1, 2] };
      return { type: 'place', terr: pick(mine), n: 1 + Math.floor(r() * s.turn.toPlace) };
    case 'occupy': {
      const { min, max } = s.turn.pending;
      return { type: 'occupy', n: min + Math.floor(r() * (max - min + 1)) };
    }
    case 'attack': {
      if (r() < 0.1) return { type: 'endAttack' };
      const from = pick(mine);
      return { type: 'attack', from, to: pick(TERRITORY_BY_ID[from].adj), dice: 1 + Math.floor(r() * 3), blitz: r() < 0.3 };
    }
    default: {
      const from = pick(mine);
      return { type: 'move', from, to: pick(mine), n: 1 + Math.floor(r() * 4) };
    }
  }
}

function checkInvariants(s, ctx) {
  const ids = new Set(s.players.map((p) => p.id));
  for (const t of IDS) {
    assert.ok(ids.has(s.owner[t]), `${ctx}: ${t} sem dono`);
    assert.ok(Number.isInteger(s.armies[t]) && s.armies[t] >= 1, `${ctx}: ${t} com ${s.armies[t]} exércitos`);
    const owner = s.players.find((p) => p.id === s.owner[t]);
    assert.ok(owner.alive, `${ctx}: ${t} pertence a eliminado`);
  }
  for (const p of s.players) {
    const n = IDS.filter((t) => s.owner[t] === p.id).length;
    if (!p.alive) assert.equal(p.cards.length, 0, `${ctx}: eliminado com cartas`);
    if (p.alive && s.turn.phase !== 'setup') assert.ok(n > 0, `${ctx}: vivo sem territórios`);
    for (const c of p.cards) assert.ok(['sol', 'montanha', 'onda'].includes(c));
  }
  if (s.turn.phase !== 'over') assert.ok(s.players[s.turn.idx].alive, `${ctx}: vez de um eliminado`);
  assert.ok(s.log.length <= 40, `${ctx}: log com ${s.log.length}`);
  assert.ok(Number.isInteger(s.turn.toPlace) && s.turn.toPlace >= 0);
  if (s.turn.phase === 'occupy') {
    const { from, to, min, max } = s.turn.pending;
    assert.equal(s.owner[from], s.owner[to]);
    // o mínimo já foi movido na conquista
    assert.ok(min >= 1 && min <= max && max === s.armies[from] + min - 1, `${ctx}: ocupação ${min}..${max}`);
    assert.equal(s.armies[to], min);
  } else {
    assert.equal(s.turn.pending, null);
  }
  if (s.turn.phase === 'over') assert.ok(s.players.find((p) => p.id === s.winner)?.alive);
}

test('invariantes: partidas aleatórias mantêm o estado coerente depois de cada ação', () => {
  const r = rng(2026);
  let actions = 0; let rejected = 0;
  for (let g = 0; g < 120; g++) {
    const n = 2 + (g % 5);
    const mode = g % 3 === 0 ? 'dominacao' : 'objetivos';
    let s = createGame({ players: players(n), mode, seed: 300 + g });
    let earned = 0; let traded = 0;
    for (let k = 0; s.turn.phase !== 'over'; k++) {
      const pid = s.players[s.turn.idx].id;
      // eliminado nunca age
      for (const p of s.players) if (!p.alive) assert.throws(() => applyAction(s, p.id, { type: 'endTurn', force: true }), /sua vez/);
      const useBot = k > 4000 || r() < 0.6;
      const a = useBot ? botAction(s, pid) : randomAction(s, r);
      const before = s;
      const snap = r() < 0.05 ? structuredClone(s) : null;
      let res;
      try {
        res = applyAction(s, pid, a);
      } catch (e) {
        assert.ok(!useBot, `bot fez ação ilegal: ${e.message}`);
        assert.ok(e instanceof Error && /[a-zà-ú]/i.test(e.message));
        if (snap) assert.deepEqual(s, snap, 'ação recusada mudou o estado');
        rejected++;
        continue;
      }
      s = res.state;
      actions++;
      earned += res.events.filter((e) => e.type === 'card').length;
      traded += res.events.filter((e) => e.type === 'trade').length;
      const hand = s.players.reduce((sum, p) => sum + p.cards.length, 0);
      assert.equal(hand, earned - 3 * traded, `partida ${g}: soma das cartas`);
      // Ataques só tiram exércitos pelos dados.
      if (a.type === 'attack') {
        const lost = res.events.filter((e) => e.type === 'roll').reduce((m, e) => m + e.lossA + e.lossD, 0);
        const sum = (st) => IDS.reduce((m, t) => m + st.armies[t], 0);
        assert.equal(sum(s), sum(before) - lost);
      }
      checkInvariants(s, `partida ${g}, ação ${k} (${a.type})`);
      assert.ok(k < 20000, `partida ${g} não termina`);
    }
  }
  assert.ok(actions > 10000 && rejected > 100, `${actions} ações, ${rejected} recusadas`);
});
