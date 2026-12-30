#!/usr/bin/env node
// Gera js/maps/mundo-geo.js (Natural Earth 1:10m admin-1). Uso: cd tools && npm install && node build-mundo.mjs
import * as G from './lib/geo.mjs';
import { TERRITORIES, SEA_LINKS } from '../js/maps/mundo-data.js';

const set = (s) => new Set(s.split('|'));
// ---------------------------------------------------------- agrupamento
// Divisão própria por grandes conjuntos físicos (bacias, planaltos, penínsulas, arcos de ilhas).
const COUNTRIES = {
  artico: 'GRL',
  mesoamerica: 'MEX GTM BLZ SLV HND NIC CRI PAN CUB USG JAM HTI DOM PRI BHS TCA VIR VGB CYM',
  orinoco: 'COL VEN GUY SUR TTO ABW CUW BRB GRD VCT LCA DMA ATG KNA MSR AIA',
  andes: 'ECU PER BOL',
  'cone-sul': 'ARG CHL URY PRY FLK',
  nordicos: 'ISL NOR SWE FIN DNK ALD FRO',
  'reno-canal': 'GBR IRL NLD BEL LUX DEU IMN GGY JEY',
  'galia-iberia': 'FRA ESP PRT AND MCO GIB',
  'alpes-balcas': 'CHE AUT ITA SVN HRV BIH SRB MNE ALB MKD KOS GRC BGR LIE SMR VAT MLT',
  'vistula-dniepre': 'POL CZE SVK HUN ROU MDA EST LVA LTU BLR UKR',
  magrebe: 'MAR SAH DZA TUN LBY',
  nilo: 'EGY SDN SDS SSD ERI',
  'niger-guine': 'MRT MLI NER BFA SEN GMB GNB GIN SLE LBR CIV GHA TGO BEN NGA TCD CPV',
  congo: 'CMR GNQ GAB COG COD CAF AGO STP',
  'grande-vale': 'ETH DJI SOM SOL KEN UGA RWA BDI TZA',
  austral: 'ZMB NAM BWA ZAF LSO SWZ MOZ MWI ZWE MDG COM MUS REU',
  levante: 'TUR CYP CYN SYR LBN ISR PSE PSX JOR GEO ARM AZE IRQ WSB CNM ESB',
  arabia: 'SAU YEM OMN ARE QAT BHR KWT',
  'planalto-persa': 'IRN AFG TKM',
  estepes: 'KAZ UZB KGZ TJK KAB',
  ganges: 'PAK NPL BTN BGD KAS',
  deca: 'LKA',
  indochina: 'MMR THA LAO KHM VNM',
  'arco-leste': 'JPN KOR PRK TWN KNX',
  sonda: 'MYS SGP IDN BRN TLS',
  'filipinas-papua': 'PHL PNG SLB PLW',
  coral: 'NZL VUT NCL',
};
const BY = {};
for (const [t, l] of Object.entries(COUNTRIES)) for (const c of l.split(' ')) BY[c] = t;

const US_PAC = set('Alaska|Washington|Oregon|California|Nevada|Idaho');
const US_PLAIN = set('Montana|Wyoming|Utah|Colorado|Arizona|New Mexico|North Dakota|South Dakota|Nebraska|Kansas');
const US_LAKES = set('Minnesota|Wisconsin|Iowa|Michigan|Illinois|Indiana|Ohio|Pennsylvania|New York|New Jersey|Connecticut|Rhode Island|Massachusetts|Vermont|New Hampshire|Maine');
const RU_VOLGA_MAX = 60; // Rússia a oeste dos Urais
const RU_OB = set('Tyumen|Khanty-Mansiy|Yamal-Nenets|Omsk|Tomsk|Novosibirsk|Kemerovo|Altay|Sverdlovsk|Chelyabinsk|Kurgan|Krasnoyarsk|Khakass|Tuva|Taymyr|Evenk|Irkutsk');
const BR_AMZ = set('AC|AM|RR|RO|PA|AP|TO|MT|MA');
const IN_DECA = set('Karnataka|Kerala|Tamil Nadu|Puducherry|Andhra Pradesh|Telangana|Maharashtra|Goa|Odisha|Chhattisgarh|Gujarat|Dadra and Nagar Haveli|Daman and Diu|Lakshadweep|Madhya Pradesh');
const CN_WEST = set('Xinjiang|Xizang|Qinghai|Gansu|Tibet');
const CN_SOUTH = set('Yunnan|Guizhou|Guangxi|Guangdong|Hainan|Hunan|Jiangxi|Fujian|Zhejiang|Shanghai|Hubei|Anhui|Jiangsu|Sichuan|Chongqing');
const AU_WEST = set('Western Australia|Northern Territory|South Australia');

function assign(p, lon, lat) {
  const c = p.adm0_a3, n = p.name || '', uf = String(p.iso_3166_2 || '').slice(3);
  if (c === 'USA') return n === 'Hawaii' ? null : US_PAC.has(n) ? 'pacifico' : US_PLAIN.has(n) ? 'pradarias' : US_LAKES.has(n) ? 'grandes-lagos' : 'golfo-apalaches';
  if (c === 'CAN') return ['Northwest Territories', 'Nunavut'].includes(n) ? 'artico' : ['Yukon', 'British Columbia'].includes(n) ? 'pacifico' : ['Alberta', 'Saskatchewan', 'Manitoba'].includes(n) ? 'pradarias' : 'grandes-lagos';
  if (c === 'BRA') return BR_AMZ.has(uf) ? 'amazonia' : ['PR', 'SC', 'RS'].includes(uf) ? 'cone-sul' : 'planalto-brasileiro';
  if (c === 'FRA') {
    if (n === 'Guyane française') return 'orinoco';
    if (n === 'Guadeloupe' || n === 'Martinique') return 'orinoco';
    return lat > 40 && lon > -10 && lon < 12 ? 'galia-iberia' : null;
  }
  if (c === 'RUS') {
    if (n === 'Crimea' || n === 'Sevastopol' || n === 'Kaliningrad') return 'vistula-dniepre';
    const r = p.region || '';
    if (n === 'Gorno-Altay') return 'rio-amarelo'; // montanhas do Altai
    if (r === 'Volga' || r === 'Central' || r === 'Northwestern') return 'volga';
    if (r === 'Urals') return 'ob-ienissei';
    if (r === 'Siberian') return ['Buryat', 'Chita', "Zabaykal'ye", 'Zabaykalsky'].includes(n) ? 'lena-amur' : 'ob-ienissei';
    if (r === 'Far Eastern') return 'lena-amur';
    return lon < RU_VOLGA_MAX ? 'volga' : 'ob-ienissei';
  }
  if (c === 'CHN') {
    if (n === 'Paracel Islands') return null;
    return CN_WEST.has(n) ? 'tibete-tarim' : CN_SOUTH.has(n) ? 'rio-azul' : 'rio-amarelo';
  }
  if (c === 'HKG' || c === 'MAC') return 'rio-azul';
  if (c === 'MNG') return 'rio-amarelo';
  if (c === 'AFG' && n === 'Badakhshan') return 'estepes'; // Pamir
  if (c === 'IND') return IN_DECA.has(n) ? 'deca' : 'ganges';
  if (c === 'IDN') return lon > 124 ? 'filipinas-papua' : 'sonda';
  if (c === 'AUS') return AU_WEST.has(n) ? 'outback' : 'coral';
  if (c === 'NLD' && lon < -50) return 'orinoco';
  return BY[c] || null;
}

// ------------------------------------------------------------- projeção
// Natural Earth (T. Patterson, 2008; polinômio de Šavrič et al., 2011), esticada um pouco
// na vertical, com o corte no estreito de Bering (meridiano central 11°E). As Américas
// são trazidas SHIFT km para leste (Atlântico mais estreito).
const C0 = 11, SHIFT = 950, ISL = 700, YS = 1.2;
function project([lon, lat], off = 0) {
  const l = ((lon + off - C0) * Math.PI) / 180, f = (lat * Math.PI) / 180, f2 = f * f, f4 = f2 * f2;
  const x = l * (0.8707 - 0.131979 * f2 + f4 * (-0.013791 + f4 * (0.003971 * f2 - 0.001529 * f4)));
  const y = f * (1.007226 + f2 * (0.015085 + f4 * (-0.044475 + 0.028874 * f2 - 0.005916 * f4)));
  return [6371 * x, -6371 * y * YS];
}
const AMERICAS = set('pacifico|artico|pradarias|grandes-lagos|golfo-apalaches|mesoamerica|orinoco|amazonia|andes|planalto-brasileiro|cone-sul');

const parts = [], miss = new Set();
for (const f of await G.loadAdmin1()) {
  const p = f.properties || {};
  for (const poly of G.polysOf(f.geometry)) {
    const [lon, lat] = G.ringMean(poly[0]);
    const terr = assign(p, lon, lat);
    if (!terr) { miss.add(p.adm0_a3); continue; }
    if (lat > 80.5 && terr !== 'artico') continue;
    if (lat > 77.5 && terr === 'artico' && p.adm0_a3 === 'CAN') continue;
    if (lat > 73 && ['nordicos'].includes(terr)) continue; // Svalbard, Jan Mayen
    if (terr === 'volga' && lat > 77) continue;
    if (lon < -169 && lat < 60) continue; // Aleutas distantes
    if (p.adm0_a3 === 'USA' && lon > 100) continue;
    if (['ESP', 'PRT'].includes(p.adm0_a3) && (lon < -11 || lat < 36 && lon < -2)) continue; // ilhas atlânticas, Ceuta e Melilla
    if (p.adm0_a3 === 'ZAF' && lat < -40) continue;
    if (p.adm0_a3 === 'NZL' && (lat < -48 || lat > -33 || lon < 160)) continue;
    if (p.adm0_a3 === 'AUS' && lat < -45) continue;
    if (p.adm0_a3 === 'ECU' && lon < -85) continue;
    if (p.adm0_a3 === 'CHL' && lon < -78) continue;
    if (p.adm0_a3 === 'IND' && lon > 91 && lat < 15) continue;
    if (['MUS', 'REU', 'CPV', 'STP', 'COM'].includes(p.adm0_a3)) continue;
    if (p.adm0_a3 === 'USA' && lon < -168) continue; // São Lourenço e ilhotas do Bering
    const off = lon < -169 ? 360 : 0, dx = AMERICAS.has(terr) ? SHIFT : p.adm0_a3 === 'ISL' ? ISL : 0;
    parts.push({ terr, rings: poly.map((r) => r.map((q) => { const v = project(q, off); return [v[0] + dx, v[1]]; })) });
  }
}
if (process.env.DEBUG) console.log('fora:', [...miss].join(' '));
const ids = TERRITORIES.length ? TERRITORIES.map((t) => t.id) : [...new Set(parts.map((p) => p.terr))];
for (const p of parts) if (!ids.includes(p.terr)) throw new Error('território desconhecido ' + p.terr);
const topo = G.mergedTopology(ids, parts, { weight: 120, minArea: 1800 });

// Redistribuição suave das áreas (a Europa cresce, os gigantes do norte encolhem).
const BOOST = { 'galia-iberia': 1.15, 'reno-canal': 1.2, 'alpes-balcas': 1.15, artico: 0.9, 'lena-amur': 0.75, 'ob-ienissei': 0.8, 'arco-leste': 1.15, sonda: 0.9 };
// guarda a posição de cada vértice antes da deformação, para posicionar as ligações
const before = topo.arcs.map((a) => a.map((q) => [...q]));
const k = G.cartogram(topo, (a, t) => a ** 0.55 * (BOOST[t] || 1), Number(process.env.IT || 10));
const track = new Map(ids.map((t) => {
  const out = [], walk = (a) => { if (typeof a === 'number') { const i = a < 0 ? ~a : a; topo.arcs[i].forEach((v, j) => out.push([before[i][j], [v[0], v[1]]])); } else a.forEach(walk); };
  walk(topo.objects[t].arcs);
  return [t, out];
}));
const { W, H, toView } = G.fit(topo, { width: 2000, pad: 26 });
const { polys } = G.simplifyToBudget(topo, ids, 118000);

const LABEL = {};
const shapes = {};
for (const t of ids) shapes[t] = { d: G.polysToPath(polys[t]), label: G.labelIn(polys[t], LABEL[t]) };
const borders = G.sharedBorders(topo);
if (process.env.DEBUG) {
  console.log(Object.entries(k).map(([t, v]) => `${t} ${v.toFixed(2)}`).join(', '));
  const adj = {};
  for (const [p, l] of borders) { const [a, b] = p.split('|'); (adj[a] ??= []).push(`${b}:${l.toFixed(0)}`); (adj[b] ??= []).push(`${a}:${l.toFixed(0)}`); }
  for (const t of ids) console.log(t.padEnd(20), (adj[t] || []).join(' '));
  console.log(ids.length);
}
// Referência (lon, lat) em cada lado e curvatura; a linha une as costas mais próximas dali.
const LINKS = {
  'artico|nordicos': [[-24, 70], [-22, 66, ISL], 0.2],
  'artico|grandes-lagos': [[-65, 62], [-65, 60], 0.3],
  'galia-iberia|magrebe': [[-5.6, 36], [-5.5, 35.9], 0.4],
  'alpes-balcas|magrebe': [[12.5, 37.8], [11, 37], 0.3],
  'arabia|planalto-persa': [[56.3, 26.3], [57, 27], 0.3],
  'arabia|grande-vale': [[43.4, 12.7], [43.2, 11.9], 0.3],
  'planalto-brasileiro|congo': [[-35, -8.5], [13.2, -8.8], 0.12],
  'grande-vale|deca': [[51.2, 10.5], [73, 18], -0.15],
  'lena-amur|arco-leste': [[142.2, 46], [141.8, 45.4], -0.3],
  'rio-azul|arco-leste': [[119.5, 25.5], [121, 25], -0.3],
  'arco-leste|filipinas-papua': [[120.8, 22], [121, 18.6], -0.2],
  'sonda|outback': [[126.5, -8.6], [131, -11.5], -0.25],
  'filipinas-papua|coral': [[142.5, -9.2], [142.5, -10.8], -0.3],
};
// O cartograma deslocou as costas: leva a referência geográfica junto, pelo ponto de
// costa mais próximo dela antes da deformação.
const hintPt = (t, ll) => {
  const q = project(ll); q[0] += ll[2] || 0; if (AMERICAS.has(t)) q[0] += SHIFT;
  let best = null, bd = Infinity;
  for (const [v0, v1] of track.get(t)) { const d = Math.hypot(v0[0] - q[0], v0[1] - q[1]); if (d < bd) { bd = d; best = v1; } }
  return toView(best);
};
const ringNear = (t, h) => polys[t].reduce((b, p) => { const d = Math.min(...p[0].map((v) => Math.hypot(v[0] - h[0], v[1] - h[1]))); return d < b.d ? { d, r: p[0] } : b; }, { d: Infinity }).r;
const links = SEA_LINKS.map(([a, b]) => {
  if (a === 'pacifico' && b === 'lena-amur') {
    // Bering: dois meios arcos, cada um saindo pela sua borda do mapa
    const L = hintPt(a, [-168, 65.6]), R = hintPt(b, [190.2, 66.1]);
    const y = G.r1((L[1] + R[1]) / 2);
    return { a, b, d: `M${G.r1(L[0])} ${G.r1(L[1])}Q${G.r1(L[0] / 2)} ${y} 0 ${y}M${G.r1(R[0])} ${G.r1(R[1])}Q${G.r1((R[0] + W) / 2)} ${y} ${W} ${y}` };
  }
  const h = LINKS[`${a}|${b}`];
  if (!h) throw new Error(`sem referência para ${a}-${b}`);
  const ha = hintPt(a, h[0]), hb = hintPt(b, h[1]);
  return G.seaLink(a, b, ringNear(a, ha), ringNear(b, hb), ha, hb, { reach: 14, bendK: h[2], minBend: 13 });
});
// Retícula leve: contornos paralelos ao equador e meridianos da projeção original.
let graticule = '';
{
  const cx = (x) => Math.round(x);
  for (let lat = -40; lat <= 60; lat += 20) { const y = toView(project([C0, lat]))[1]; graticule += `M0 ${cx(y)}H${W}`; }
}
G.writeGeo('mundo', { header: `Fonte: Natural Earth 1:10m admin-1 (domínio público, naturalearthdata.com).
    Projeção: Natural Earth (Patterson) com meridiano central ${C0}°E, esticada x${YS} na vertical.
    ESQUEMÁTICO: áreas redistribuídas por um cartograma contínuo suave, sem romper fronteiras
    (Europa e arcos de ilhas ampliados, extremo norte reduzido); fatores de x${Math.min(...Object.values(k)).toFixed(1)} a x${Math.max(...Object.values(k)).toFixed(1)}.
    As Américas foram aproximadas ${SHIFT} km da África e da Europa (e a Islândia, ${ISL} km da Noruega). Tamanhos e distâncias NÃO são reais.
    Antártida, Havaí, Svalbard e ilhas oceânicas pequenas omitidas.
    Agrupamentos são físicos, para jogo; não expressam posição sobre fronteiras políticas.`, W, H, order: ids, shapes, graticule: '', links });
