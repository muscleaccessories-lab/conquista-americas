// Todos os mapas (node --test tests/maps.test.mjs): dados, desenho e coerência entre os dois.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MAPS, getMap } from '../js/maps/index.js';

const key = (a, b) => [a, b].sort().join('|');
// Só M, l e z (o que os geradores escrevem). Devolve anéis de pontos em décimos inteiros.
function rings(d) {
  const out = [];
  let cur = null, x = 0, y = 0, first = false;
  const tk = d.match(/[Mlz]|-?(?:\d+\.?\d*|\.\d+)/g);
  assert.equal(d.replace(/[Mlz\s.\d-]/g, ''), '', 'comando inesperado no caminho');
  for (let i = 0; i < tk.length;) {
    if (tk[i] === 'M') { first = true; cur = []; out.push(cur); i++; continue; }
    if (tk[i] === 'l' || tk[i] === 'z') { i++; continue; }
    const a = Math.round(Number(tk[i]) * 10), b = Math.round(Number(tk[i + 1]) * 10); i += 2;
    if (first) { x = a; y = b; first = false; } else { x += a; y += b; }
    cur.push([x, y]);
  }
  return out;
}
function insideDist(px, py, rs) {
  let c = false, m = Infinity;
  for (const r of rs) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [ax, ay] = r[i], [bx, by] = r[j];
    if ((ay > py) !== (by > py) && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) c = !c;
    const dx = bx - ax, dy = by - ay;
    const t = dx || dy ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))) : 0;
    m = Math.min(m, Math.hypot(px - ax - dx * t, py - ay - dy * t));
  }
  return c ? m : -m;
}
const area = (r) => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);

test('catálogo de mapas: ids únicos e getMap com padrão', () => {
  assert.deepEqual(MAPS.map((m) => m.id), ['americas', 'mundo', 'brasil', 'corpo']);
  assert.equal(getMap('brasil').id, 'brasil');
  assert.equal(getMap('inexistente').id, 'americas');
  assert.deepEqual(MAPS.map((m) => m.data.TERRITORIES.length), [29, 40, 27, 28]);
});

for (const map of MAPS) {
  const { TERRITORIES: T, REGIONS: R, SEA_LINKS: S, MISSIONS: M } = map.data;
  const ids = T.map((t) => t.id);
  const by = Object.fromEntries(T.map((t) => [t.id, t]));
  const sea = new Set(S.map(([a, b]) => key(a, b)));

  test(`${map.id}: territórios e regiões`, () => {
    for (const list of [ids, T.map((t) => t.name), R.map((r) => r.id), R.map((r) => r.name)]) assert.equal(new Set(list).size, list.length, 'repetido');
    for (const t of T) {
      assert.match(t.id, /^[a-z]+(-[a-z]+)*$/);
      assert.ok(R.some((r) => r.id === t.region), `${t.id}: região`);
      assert.ok(t.adj.length >= 1 && new Set(t.adj).size === t.adj.length && !t.adj.includes(t.id), t.id);
      for (const a of t.adj) assert.ok(by[a]?.adj.includes(t.id), `${t.id} – ${a}: vizinhança não é simétrica`);
    }
    const seen = new Set([ids[0]]);
    for (const id of seen) for (const a of by[id].adj) seen.add(a);
    assert.equal(seen.size, ids.length, 'grafo desconexo');
    assert.equal(sea.size, S.length, 'ligação repetida');
    for (const [a, b] of S) assert.ok(by[a]?.adj.includes(b), `ligação ${a}–${b} sem vizinhança`);
  });

  test(`${map.id}: bônus proporcional a tamanho e fronteiras`, () => {
    for (const r of R) {
      const mine = T.filter((t) => t.region === r.id);
      const border = mine.filter((t) => t.adj.some((a) => by[a].region !== r.id)).length;
      assert.ok(mine.length >= 3 && border >= 1, r.id);
      const ideal = mine.length * 0.4 + border * 0.6;
      assert.ok(Math.abs(r.bonus - ideal) <= 1.5, `${r.id}: bônus ${r.bonus}, ideal ${ideal.toFixed(1)}`);
      assert.match(r.tint, /^#[0-9a-f]{6}$/);
    }
  });

  test(`${map.id}: objetivos de região`, () => {
    assert.ok(M.length >= 4 && M.length <= 6);
    assert.equal(new Set(M.map((m) => m.id)).size, M.length);
    assert.equal(new Set(M.map((m) => [...m.regions].sort().join())).size, M.length);
    const size = (r) => T.filter((t) => t.region === r).length;
    for (const m of M) {
      assert.equal(m.type, 'regions');
      assert.ok([0, 1].includes(m.extra) && m.regions.length >= 2 && m.regions.length + m.extra < R.length + 1);
      assert.equal(new Set(m.regions).size, m.regions.length);
      for (const r of m.regions) assert.ok(R.some((x) => x.id === r), `${m.id}: ${r}`);
      const rest = R.filter((r) => !m.regions.includes(r.id)).map((r) => size(r.id));
      const need = m.regions.reduce((s, r) => s + size(r), 0) + (m.extra ? Math.min(...rest) : 0);
      const pct = need / T.length;
      assert.ok(pct >= 0.4 && pct <= 0.56, `${m.id}: ${(pct * 100).toFixed(0)}% do mapa`);
    }
  });

  test(`${map.id}: desenho completo, rótulos tocáveis e fronteiras iguais à vizinhança`, async () => {
    const geo = await map.loadGeo();
    const file = new URL(`../js/maps/${map.id}-geo.js`, import.meta.url);
    assert.ok(fs.statSync(file).size < 150 * 1024, 'arquivo passa de 150 KB');
    const [x0, y0, W, H] = geo.VIEWBOX.split(' ').map(Number);
    assert.ok(x0 === 0 && y0 === 0 && W > 0 && H > 0);
    assert.deepEqual(Object.keys(geo.SHAPES).sort(), [...ids].sort());
    const px = Math.max(W / 390, H / 620); // unidades por px no iPhone, sem zoom
    const shape = {};
    for (const id of ids) {
      const { d, label } = geo.SHAPES[id];
      shape[id] = rings(d);
      for (const r of shape[id]) for (const [x, y] of r) assert.ok(x >= 0 && y >= 0 && x <= W * 10 && y <= H * 10, `${id}: fora do viewBox`);
      const dist = insideDist(label.x * 10, label.y * 10, shape[id].filter((r) => area(r) >= 1)) / 10;
      assert.ok(dist > 0, `${id}: rótulo fora da forma`);
      // com zoom 4 (máximo do jogo) sobram ao menos 6 px até a borda (Antilhas são a exceção conhecida)
      if (map.id !== 'americas') assert.ok((dist / px) * 4 >= 6, `${id}: rótulo a ${((dist / px) * 4).toFixed(1)} px da borda`);
    }
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = geo.SHAPES[ids[i]].label, b = geo.SHAPES[ids[j]].label;
      const sep = (Math.hypot(a.x - b.x, a.y - b.y) / px) * 4;
      assert.ok(sep >= 44, `${ids[i]}–${ids[j]}: selos a ${sep.toFixed(0)} px com zoom 4`);
    }
    // fronteira = segmento idêntico nos dois contornos (linhas internas de área zero ficam de fora)
    const edges = new Map(), pts = new Map();
    for (const id of ids) for (const r of shape[id]) {
      if (area(r) < 1) continue;
      r.forEach((p, i) => {
        const k = [String(p), String(r[(i + 1) % r.length])].sort().join(' ');
        if (!edges.has(k)) edges.set(k, new Set());
        edges.get(k).add(id);
        if (!pts.has(String(p))) pts.set(String(p), new Set());
        pts.get(String(p)).add(id);
      });
    }
    const touch = new Set();
    for (const s of edges.values()) { const l = [...s]; assert.ok(l.length <= 2, `sobreposição: ${l}`); if (l.length === 2) touch.add(key(...l)); }
    const wanted = new Set(T.flatMap((t) => t.adj.map((a) => key(t.id, a))));
    assert.deepEqual([...wanted].filter((k) => !touch.has(k) && !sea.has(k)), [], 'vizinhos sem fronteira nem ligação');
    assert.deepEqual([...touch].filter((k) => !wanted.has(k)), [], 'fronteira desenhada entre não vizinhos');
    for (const s of pts.values()) { const l = [...s]; for (const a of l) for (const b of l) if (a < b) assert.ok(wanted.has(key(a, b)), `${a} e ${b} se tocam num ponto e não são vizinhos`); }
    // uma linha por ligação
    assert.deepEqual(geo.DECOR.links.map((l) => key(l.a, l.b)).sort(), [...sea].sort());
    for (const l of geo.DECOR.links) { assert.match(l.d, /^M[-\d.\sQM]+$/); assert.ok(!/NaN|undefined/.test(l.d)); }
    assert.equal(typeof geo.DECOR.sea, 'string');
    assert.equal(typeof geo.DECOR.graticule, 'string');
  });
}

test('brasil: 27 unidades, regiões do IBGE e divisas reais', () => {
  const T = getMap('brasil').data.TERRITORIES;
  const uf = {
    norte: 'ac am ap pa ro rr to', nordeste: 'al ba ce ma pb pe pi rn se',
    'centro-oeste': 'df go ms mt', sudeste: 'es mg rj sp', sul: 'pr rs sc',
  };
  for (const [r, l] of Object.entries(uf)) assert.equal(T.filter((t) => t.region === r).map((t) => t.id).sort().join(' '), l);
  // Lista escrita à parte dos dados do mapa: cada divisa uma vez.
  const real = `ac-am ac-ro am-ro am-rr am-pa am-mt rr-pa ro-mt pa-ap pa-ma pa-to pa-mt to-ma to-pi to-ba to-go to-mt
    ma-pi pi-ce pi-pe pi-ba ce-rn ce-pb ce-pe rn-pb pb-pe pe-al pe-ba al-se al-ba se-ba ba-go ba-mg ba-es
    mt-go mt-ms go-ms go-mg go-df df-mg ms-mg ms-sp ms-pr mg-es mg-rj mg-sp es-rj rj-sp sp-pr pr-sc sc-rs`.trim().split(/\s+/);
  const have = new Set(T.flatMap((t) => t.adj.map((a) => key(t.id, a))));
  assert.deepEqual([...have].sort(), real.map((p) => key(...p.split('-'))).sort());
});

test('corpo: lado anatômico correto (direito do paciente à esquerda da tela)', async () => {
  const { SHAPES: s } = await getMap('corpo').loadGeo();
  for (const [d, e] of [['pulmao-direito', 'pulmao-esquerdo'], ['rim-direito', 'rim-esquerdo'], ['coxa-direita', 'coxa-esquerda'], ['braco-direito', 'braco-esquerdo'], ['cerebro-direito', 'cerebro-esquerdo'], ['figado', 'estomago'], ['estomago', 'baco']]) {
    assert.ok(s[d].label.x < s[e].label.x, `${d} deveria estar à esquerda de ${e}`);
  }
  assert.ok(s.coracao.label.x > s['grandes-vasos'].label.x, 'coração desviado para a esquerda do paciente');
  assert.ok(s['rim-direito'].label.y >= s['rim-esquerdo'].label.y - 5, 'rim direito não fica acima do esquerdo');
});
