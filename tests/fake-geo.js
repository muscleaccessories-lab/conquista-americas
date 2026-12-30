// Geometria FALSA só para testar js/map.js antes de js/map-geo.js existir.
// Mesmo formato da SPEC: VIEWBOX, SHAPES {id:{d,label}}, DECOR {sea, graticule, links}.
// Retângulos dispostos grosseiramente como as Américas (não é mapa real).

const R = {
  alasca: [60, 120, 160, 140],
  'noroeste-canada': [220, 80, 220, 180],
  groenlandia: [540, 20, 170, 160],
  'oeste-canada': [220, 260, 160, 150],
  'leste-canada': [380, 260, 210, 150],
  'eua-oeste': [200, 410, 140, 150],
  'eua-centro': [340, 410, 130, 150],
  'eua-leste': [470, 410, 130, 150],
  'mexico-norte': [230, 560, 160, 110],
  'mexico-sul': [300, 670, 130, 80],
  'america-central': [390, 750, 80, 90],
  'cuba-antilhas': [500, 640, 110, 34],
  'pequenas-antilhas': [650, 700, 22, 70],
  colombia: [450, 840, 110, 110],
  venezuela: [560, 820, 110, 90],
  guianas: [670, 830, 90, 80],
  equador: [390, 950, 80, 70],
  peru: [430, 1020, 120, 150],
  'br-norte': [560, 910, 200, 150],
  'br-nordeste': [760, 940, 110, 140],
  'br-centro-oeste': [560, 1060, 170, 140],
  'br-sudeste': [730, 1080, 110, 120],
  'br-sul': [650, 1200, 120, 90],
  bolivia: [450, 1170, 110, 110],
  paraguai: [560, 1200, 90, 90],
  chile: [400, 1280, 50, 400],
  'argentina-norte': [450, 1290, 190, 140],
  uruguai: [640, 1300, 80, 70],
  patagonia: [450, 1430, 150, 250],
};

export const VIEWBOX = '0 0 1000 1720';

export const SHAPES = Object.fromEntries(
  Object.entries(R).map(([id, [x, y, w, h]]) => [
    id,
    { d: `M${x} ${y}h${w}v${h}h${-w}Z`, label: { x: x + w / 2, y: y + h / 2 } },
  ]),
);

let g = '';
for (let x = 100; x < 1000; x += 100) g += `M${x} 0V1720`;
for (let y = 100; y < 1720; y += 100) g += `M0 ${y}H1000`;

const pairs = [
  ['groenlandia', 'noroeste-canada'],
  ['groenlandia', 'leste-canada'],
  ['eua-leste', 'cuba-antilhas'],
  ['mexico-sul', 'cuba-antilhas'],
  ['cuba-antilhas', 'pequenas-antilhas'],
  ['pequenas-antilhas', 'venezuela'],
];

export const DECOR = {
  sea: '',
  graticule: g,
  links: pairs.map(([a, b]) => {
    const A = SHAPES[a].label;
    const B = SHAPES[b].label;
    return { a, b, d: `M${A.x} ${A.y}L${B.x} ${B.y}` };
  }),
};
