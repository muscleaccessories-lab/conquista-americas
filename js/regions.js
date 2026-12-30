// Conquista — limites das regiões (continentes), calculados a partir da própria geometria do mapa.
// Territórios vizinhos compartilham exatamente os mesmos pontos (décimos de unidade), então a
// fronteira entre regiões é o conjunto de segmentos usados por territórios de regiões diferentes.

const key = (x, y) => x * 100000 + y;

// Segmentos de um caminho "M x y l dx dy … z" em décimos inteiros: [[x1,y1,x2,y2], …]
export function pathSegments(d) {
  const out = [];
  const toks = String(d).match(/[a-zA-Z]|-?\d*\.?\d+/g) || [];
  let cmd = '';
  let [x, y, sx, sy] = [0, 0, 0, 0];
  const line = (nx, ny) => {
    if (nx !== x || ny !== y) out.push([x, y, nx, ny]);
    x = nx;
    y = ny;
  };
  for (let i = 0; i < toks.length;) {
    if (/[a-zA-Z]/.test(toks[i])) {
      cmd = toks[i];
      i += 1;
      if (cmd === 'z' || cmd === 'Z') { line(sx, sy); continue; }
      if (!'MlL'.includes(cmd)) throw new Error(`Comando de desenho não previsto: ${cmd}`);
    }
    const a = Math.round(Number(toks[i]) * 10);
    const b = Math.round(Number(toks[i + 1]) * 10);
    i += 2;
    if (cmd === 'M') { [x, y, sx, sy] = [a, b, a, b]; cmd = 'L'; } else if (cmd === 'l') line(x + a, y + b);
    else line(a, b);
  }
  return out;
}

// Emenda segmentos soltos em linhas contínuas, para as pontas não aparecerem no traço.
function chain(segs) {
  const at = new Map();
  segs.forEach((s, i) => {
    for (const k of [key(s[0], s[1]), key(s[2], s[3])]) {
      if (!at.has(k)) at.set(k, []);
      at.get(k).push(i);
    }
  });
  const used = new Uint8Array(segs.length);
  let d = '';
  const walk = (i, x, y) => {
    d += `M${x / 10} ${y / 10}`;
    const [x0, y0] = [x, y];
    for (let n = i; n != null;) {
      used[n] = 1;
      const s = segs[n];
      [x, y] = s[0] === x && s[1] === y ? [s[2], s[3]] : [s[0], s[1]];
      if (x === x0 && y === y0) { d += 'z'; return; }
      d += `L${x / 10} ${y / 10}`;
      n = at.get(key(x, y)).find((j) => !used[j]);
    }
  };
  // primeiro as linhas abertas, a partir das pontas; depois os anéis
  segs.forEach((s, i) => {
    if (used[i]) return;
    if (at.get(key(s[0], s[1])).length % 2) walk(i, s[0], s[1]);
    else if (at.get(key(s[2], s[3])).length % 2) walk(i, s[2], s[3]);
  });
  segs.forEach((s, i) => { if (!used[i]) walk(i, s[0], s[1]); });
  return d;
}

// borders: linhas entre regiões diferentes. outline[região]: contorno completo dela.
// coast: segmentos de costa (contorno de toda a terra). points[região]: pontos do contorno.
export function regionShapes(geo, data) {
  const edges = new Map();
  for (const t of data.TERRITORIES) {
    const shape = geo.SHAPES[t.id];
    if (!shape) continue;
    for (const s of pathSegments(shape.d)) {
      const [a, b] = [key(s[0], s[1]), key(s[2], s[3])];
      const k = a < b ? `${a}|${b}` : `${b}|${a}`;
      const e = edges.get(k);
      if (e) e.regions.push(t.region);
      else edges.set(k, { s, regions: [t.region] });
    }
  }
  const borders = [];
  const coast = [];
  const per = Object.fromEntries(data.REGIONS.map((r) => [r.id, []]));
  for (const { s, regions } of edges.values()) {
    if (regions.length === 1) coast.push(s);
    const set = new Set(regions);
    if (set.size > 1) borders.push(s);
    for (const r of set) if (set.size > 1 || regions.length === 1) per[r].push(s);
  }
  const outline = {};
  const points = {};
  for (const r of data.REGIONS) {
    outline[r.id] = chain(per[r.id]);
    points[r.id] = per[r.id].map((s) => [s[0] / 10, s[1] / 10]);
  }
  return { borders: chain(borders), outline, points, coast: coast.map((s) => s.map((v) => v / 10)) };
}

// Cor de traço da região: o mesmo matiz do fundo claro dela, mais escuro e mais vivo.
export function regionInk(tint, light = 0.42, sat = 0.5) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(String(tint).slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const c = max - Math.min(r, g, b);
  let hue = 0;
  if (c) hue = max === r ? ((g - b) / c + 6) % 6 : max === g ? (b - r) / c + 2 : (r - g) / c + 4;
  return `hsl(${Math.round(hue * 60)} ${Math.round(sat * 100)}% ${Math.round(light * 100)}%)`;
}

const overlap = (a, b, pad) => {
  const w = Math.min(a.x1, b.x1 + pad) - Math.max(a.x0, b.x0 - pad);
  const h = Math.min(a.y1, b.y1 + pad) - Math.max(a.y0, b.y0 - pad);
  return w > 0 && h > 0 ? w * h : 0;
};

// Escolhe onde fica a plaquinha de cada região: perto dela, de preferência no mar e sem cobrir
// selo nem outra plaquinha. Tudo em px de tela com o mapa inteiro à vista.
// corner = canto de baixo à esquerda tapado pelo painel: {x: borda direita, y: borda de cima}
// boxes[região] = tamanhos possíveis, do preferido ao mais compacto: [{w,h}, …]
export function placeLabels({ regions, points, coast, badges, badgeR, area, corner = null, toPx, boxes }) {
  const STEP = 8; // malha de terra e mar
  const REACH = 110; // até onde a plaquinha pode se afastar dos selos da região
  const cols = Math.max(1, Math.floor(area.w / STEP));
  const rows = Math.max(1, Math.floor(area.h / STEP));
  // terra ou mar em cada célula (par ou ímpar de cruzamentos com a costa)
  const segs = coast.map(([a, b, c, d]) => [...toPx(a, b), ...toPx(c, d)]);
  const crossings = Array.from({ length: rows }, () => []);
  for (const [ax, ay, bx, by] of segs) {
    const [y0, y1] = [Math.min(ay, by), Math.max(ay, by)];
    for (let j = Math.max(0, Math.ceil((y0 - area.y) / STEP - 0.5)); j < rows; j++) {
      const y = area.y + (j + 0.5) * STEP;
      if (y < y0) continue;
      if (y >= y1) break;
      crossings[j].push(ax + ((y - ay) / (by - ay)) * (bx - ax));
    }
  }
  const land = crossings.map((xs) => {
    xs.sort((a, b) => a - b);
    const row = new Uint8Array(cols);
    for (let i = 0; i < cols; i++) {
      const x = area.x + (i + 0.5) * STEP;
      let n = 0;
      while (n < xs.length && xs[n] <= x) n += 1;
      row[i] = n % 2;
    }
    return row;
  });
  const landShare = (b) => {
    let n = 0;
    let hit = 0;
    for (let j = Math.max(0, Math.floor((b.y0 - area.y) / STEP)); j < rows && area.y + j * STEP < b.y1; j++) {
      for (let i = Math.max(0, Math.floor((b.x0 - area.x) / STEP)); i < cols && area.x + i * STEP < b.x1; i++) { n += 1; hit += land[j][i]; }
    }
    return n ? hit / n : 1;
  };
  const pts = Object.fromEntries(regions.map((id) => {
    const all = points[id];
    const every = Math.max(1, Math.floor(all.length / 60));
    return [id, all.filter((_, i) => i % every === 0).map(([x, y]) => toPx(x, y))];
  }));
  // ponto do contorno mais próximo da plaquinha
  const nearest = (id, b) => {
    let best = Infinity;
    let at = null;
    for (const [x, y] of pts[id]) {
      const d = Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.y0 - y, 0, y - b.y1));
      if (d < best) { best = d; at = [x, y]; }
    }
    return { d: best, at };
  };
  const marks = badges.map(({ x, y }) => ({ x0: x - badgeR, x1: x + badgeR, y0: y - badgeR, y1: y + badgeR }));
  const home = Object.fromEntries(regions.map((id) => [id, badges.filter((m) => m.region === id)]));
  const placed = {};
  const taken = [];
  // as maiores primeiro: são as mais difíceis de encaixar
  const order = [...regions].sort((a, b) => boxes[b][0].w - boxes[a][0].w);
  for (const id of order) {
    const near = home[id];
    const [hx0, hx1] = [Math.min(...near.map((m) => m.x)) - REACH, Math.max(...near.map((m) => m.x)) + REACH];
    const [hy0, hy1] = [Math.min(...near.map((m) => m.y)) - REACH, Math.max(...near.map((m) => m.y)) + REACH];
    let best = null;
    const test = (box, v, x, y) => {
      const b = { x0: x - box.w / 2, x1: x + box.w / 2, y0: y - box.h / 2, y1: y + box.h / 2 };
      if (corner && b.x0 < corner.x && b.y1 > corner.y) return; // atrás do painel
      // do mais barato de calcular ao mais caro, desistindo assim que perde do melhor até aqui
      let cost = v * 14;
      let home2 = Infinity;
      for (const m of near) home2 = Math.min(home2, (m.x - x) ** 2 + (m.y - y) ** 2);
      cost += Math.sqrt(home2) * 0.15;
      if (best && cost >= best.cost) return;
      for (const m of taken) cost += overlap(b, m, 4) * 3;
      for (const m of marks) cost += overlap(b, m, 1) * 0.8;
      if (best && cost >= best.cost) return;
      const own = nearest(id, b);
      cost += own.d * 0.9;
      if (best && cost >= best.cost) return;
      cost += landShare(b) * 34;
      if (best && cost >= best.cost) return;
      for (const o of regions) if (o !== id && nearest(o, b).d < own.d) cost += 16;
      if (!best || cost < best.cost) best = { cost, x, y, box, v, b, d: own.d, at: own.at };
    };
    // grade larga em volta da região; depois, ajuste fino em torno do melhor ponto
    boxes[id].forEach((box, v) => {
      const [x0, x1] = [area.x + box.w / 2 + 3, area.x + area.w - box.w / 2 - 3];
      const [y0, y1] = [area.y + box.h / 2 + 2, area.y + area.h - box.h / 2 - 2];
      const sx = Math.max(12, area.w / 70);
      const sy = Math.max(9, area.h / 70);
      for (let y = Math.max(y0, hy0); y <= Math.min(y1, hy1); y += sy) {
        for (let x = Math.max(x0, hx0 - box.w / 2); x <= Math.min(x1, hx1 + box.w / 2); x += sx) test(box, v, x, y);
      }
      if (best && best.v === v) {
        const c = best;
        for (let dy = -8; dy <= 8; dy += 4) for (let dx = -12; dx <= 12; dx += 4) {
          const [x, y] = [c.x + dx, c.y + dy];
          if (x >= x0 && x <= x1 && y >= y0 && y <= y1) test(box, v, x, y);
        }
      }
    });
    if (!best) continue;
    taken.push(best.b);
    placed[id] = best;
  }
  return placed;
}
