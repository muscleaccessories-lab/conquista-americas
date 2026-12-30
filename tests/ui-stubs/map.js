// Mapa FALSO: círculos em grade por região, com data-terr para os testes tocarem.
const NS = 'http://www.w3.org/2000/svg';
export function createMap(container, { data: { TERRITORIES, REGIONS } }) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 600 1000');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('class', 'stub-map');
  svg.style.cssText = 'width:100%;height:100%;display:block;background:#e9eff2';
  container.append(svg);
  // toque no mar (fora dos territórios): como o map.js real, avisa com null
  svg.addEventListener('click', (e) => { if (e.target === svg) tapCb(null); });
  const nodes = {};
  let tapCb = () => {};
  const rows = [];
  REGIONS.forEach((r) => rows.push(TERRITORIES.filter((t) => t.region === r.id)));
  let y = 130;
  rows.forEach((row) => {
    const per = 4;
    row.forEach((t, i) => {
      const cx = 90 + (i % per) * 140;
      const cy = y + Math.floor(i / per) * 120;
      const g = document.createElementNS(NS, 'g');
      g.setAttribute('data-terr', t.id);
      g.style.cursor = 'pointer';
      const c = document.createElementNS(NS, 'circle');
      c.setAttribute('cx', cx); c.setAttribute('cy', cy); c.setAttribute('r', 40);
      const n = document.createElementNS(NS, 'text');
      n.setAttribute('x', cx); n.setAttribute('y', cy + 8); n.setAttribute('text-anchor', 'middle');
      n.setAttribute('font-size', '24'); n.setAttribute('font-weight', '800'); n.setAttribute('fill', '#fff');
      const l = document.createElementNS(NS, 'text');
      l.setAttribute('x', cx); l.setAttribute('y', cy + 60); l.setAttribute('text-anchor', 'middle');
      l.setAttribute('font-size', '15'); l.setAttribute('fill', '#333'); l.textContent = t.name.slice(0, 14);
      g.append(c, n, l);
      g.addEventListener('click', () => tapCb(t.id));
      svg.append(g);
      nodes[t.id] = { c, n };
    });
    y += Math.ceil(row.length / per) * 120 + 30;
  });
  return {
    render(state, { selected, targets = [] } = {}) {
      const color = Object.fromEntries(state.players.map((p) => [p.id, p.color]));
      for (const [id, { c, n }] of Object.entries(nodes)) {
        c.setAttribute('fill', color[state.owner[id]] || '#999');
        c.setAttribute('stroke', id === selected ? '#111' : targets.includes(id) ? '#ffcc00' : '#fff');
        c.setAttribute('stroke-width', id === selected || targets.includes(id) ? 8 : 3);
        n.textContent = state.armies[id];
      }
    },
    onTap(cb) { tapCb = cb; },
    onRegion() {},
    showRegion() {},
    // peças que os efeitos (fx.js) usam
    el: svg,
    pointOf(id) {
      const a = nodes[id].c.getBoundingClientRect();
      const b = container.getBoundingClientRect();
      return { x: a.x + a.width / 2 - b.x, y: a.y + a.height / 2 - b.y };
    },
    badgeOf: (id) => nodes[id].n,
    wave() {}, glow() {}, fit() {}, reveal() {}, focus() {}, resetView() {},
    crowded: false, zoom: 1, maxZoom: 4,
    destroy() { svg.remove(); },
  };
}
