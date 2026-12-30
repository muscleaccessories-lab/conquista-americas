// Conquista — o que mudou no mapa entre o fim da sua vez e o começo da próxima.
// Função pura: compara dois estados já redigidos, sem depender de ter visto cada jogada
// (vale também para quem ficou sem conexão no meio).

const joinNames = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`);
const some = (names, max = 3) => (names.length <= max ? joinNames(names) : `${names.slice(0, max).join(', ')} e mais ${names.length - max}`);

// Linhas: [{ kind: 'lost'|'held'|'region'|'out'|'gain', who, text }], das que mais importam para as que menos.
export function recap(before, now, me, map) {
  if (!before || !now || before.mapId !== now.mapId || (now.seq ?? 0) <= (before.seq ?? 0)) return [];
  const name = (id) => now.players.find((p) => p.id === id)?.name || 'Alguém';
  const terrs = map.data.TERRITORIES;
  const lines = [];

  const byFoe = new Map();
  const held = [];
  for (const t of terrs) {
    if (before.owner[t.id] !== me) continue;
    if (now.owner[t.id] !== me) byFoe.set(now.owner[t.id], [...(byFoe.get(now.owner[t.id]) || []), t.name]);
    else if (now.armies[t.id] < before.armies[t.id]) held.push([t.name, before.armies[t.id] - now.armies[t.id]]);
  }
  for (const [foe, names] of byFoe) lines.push({ kind: 'lost', who: foe, text: `${name(foe)} tomou ${some(names)} de você` });
  if (held.length) {
    const lost = held.reduce((s, [, n]) => s + n, 0);
    lines.push({ kind: 'held', who: me, text: `Você resistiu em ${some(held.map(([n]) => n))} e perdeu ${lost === 1 ? '1 exército' : `${lost} exércitos`}` });
  }

  const holder = (st, r) => {
    const [first, ...rest] = terrs.filter((t) => t.region === r.id).map((t) => st.owner[t.id]);
    return rest.every((o) => o === first) ? first : null;
  };
  for (const r of map.data.REGIONS) {
    const was = holder(before, r);
    const is = holder(now, r);
    if (was === is) continue;
    if (is) lines.push({ kind: 'region', who: is, text: `${name(is)} fechou ${r.name} e ganha +${r.bonus} por rodada` });
    else lines.push({ kind: 'region', who: was, text: was === me ? `Você perdeu o bônus de ${r.name}` : `${name(was)} perdeu o bônus de ${r.name}` });
  }
  for (const p of now.players) {
    const old = before.players.find((x) => x.id === p.id);
    if (old && old.alive !== false && p.alive === false) lines.push({ kind: 'out', who: p.eliminatedBy, text: `${name(p.eliminatedBy)} eliminou ${p.name}` });
  }

  const moved = new Map(); // conquistas entre os outros
  for (const t of terrs) {
    if (before.owner[t.id] === me || before.owner[t.id] === now.owner[t.id]) continue;
    const k = `${now.owner[t.id]}>${before.owner[t.id]}`;
    moved.set(k, (moved.get(k) || 0) + 1);
  }
  for (const [k, n] of [...moved].sort((a, b) => b[1] - a[1])) {
    const [by, from] = k.split('>');
    lines.push({ kind: 'gain', who: by, text: `${name(by)} tomou ${n === 1 ? '1 território' : `${n} territórios`} de ${name(from)}` });
  }
  return lines;
}

// Histórico em blocos, um por vez de jogar, do mais recente para o mais antigo.
export function logByTurn(log) {
  const blocks = [];
  for (const e of log || []) {
    const entry = typeof e === 'string' ? { msg: e } : e;
    if (entry.turn) blocks.push({ who: entry.turn, round: entry.round, lines: [] });
    else {
      if (!blocks.length) blocks.push({ who: null, round: null, lines: [] });
      blocks[blocks.length - 1].lines.push(entry.msg);
    }
  }
  return blocks.reverse();
}
