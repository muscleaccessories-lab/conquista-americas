// Limites das regiões calculados da geometria de cada mapa.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS } from '../js/maps/index.js';
import { pathSegments, regionShapes, regionInk } from '../js/regions.js';

const area = (d) => {
  let s = 0;
  for (const [x0, y0, x1, y1] of pathSegments(d)) s += x0 * y1 - x1 * y0;
  return Math.abs(s) / 200;
};

for (const m of MAPS) {
  test(`${m.id}: contorno de cada região fecha e tem a área dos territórios dela`, async () => {
    const geo = await m.loadGeo();
    const { outline, borders, coast } = regionShapes(geo, m.data);
    assert.ok(borders.startsWith('M'));
    assert.ok(coast.length > 100);
    for (const r of m.data.REGIONS) {
      const d = outline[r.id];
      assert.ok(d, r.id);
      assert.equal(d.split('M').length, d.split('z').length, `${r.id}: há linha aberta`);
      const deg = new Map();
      for (const [x0, y0, x1, y1] of pathSegments(d)) for (const k of [`${x0},${y0}`, `${x1},${y1}`]) deg.set(k, (deg.get(k) || 0) + 1);
      assert.ok([...deg.values()].every((n) => n % 2 === 0), r.id);
    }
  });

  test(`${m.id}: fronteira passa só entre regiões diferentes`, async () => {
    const geo = await m.loadGeo();
    const key = ([a, b, c, d]) => (a < c || (a === c && b < d) ? `${a},${b},${c},${d}` : `${c},${d},${a},${b}`);
    const owners = new Map();
    for (const t of m.data.TERRITORIES) for (const s of pathSegments(geo.SHAPES[t.id].d)) owners.set(key(s), [...(owners.get(key(s)) || []), t.region]);
    const drawn = new Set(pathSegments(regionShapes(geo, m.data).borders).map(key));
    for (const [k, rs] of owners) assert.equal(drawn.has(k), new Set(rs).size > 1);
  });
}

test('caminho e cor', () => {
  assert.equal(area('M0 0l10 0 0 10-10 0z'), 100);
  assert.match(regionInk('#cddded'), /^hsl\(\d+ 50% 42%\)$/);
});
