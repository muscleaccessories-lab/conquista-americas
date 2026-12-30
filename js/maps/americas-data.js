// Conquista das Américas — dados do tabuleiro (territórios, regiões, vizinhanças).
// Mapa original: divisão própria das Américas em 29 territórios e 5 regiões.

export const REGIONS = [
  { id: 'norte', name: 'América do Norte', bonus: 5, tint: '#cddded' },
  { id: 'central', name: 'América Central e Caribe', bonus: 3, tint: '#f1dfbd' },
  { id: 'andino', name: 'Norte Andino', bonus: 3, tint: '#cfe3cf' },
  { id: 'brasil', name: 'Brasil', bonus: 3, tint: '#ddd3ea' },
  { id: 'cone', name: 'Cone Sul', bonus: 4, tint: '#efd0cb' },
];

export const TERRITORIES = [
  // América do Norte
  { id: 'alasca', name: 'Alasca', region: 'norte', adj: ['noroeste-canada', 'oeste-canada'] },
  { id: 'noroeste-canada', name: 'Noroeste do Canadá', region: 'norte', adj: ['alasca', 'oeste-canada', 'leste-canada', 'groenlandia'] },
  { id: 'groenlandia', name: 'Groenlândia', region: 'norte', adj: ['noroeste-canada', 'leste-canada'] },
  { id: 'oeste-canada', name: 'Oeste do Canadá', region: 'norte', adj: ['alasca', 'noroeste-canada', 'leste-canada', 'eua-oeste', 'eua-centro'] },
  { id: 'leste-canada', name: 'Leste do Canadá', region: 'norte', adj: ['noroeste-canada', 'groenlandia', 'oeste-canada', 'eua-centro', 'eua-leste'] },
  { id: 'eua-oeste', name: 'Oeste dos EUA', region: 'norte', adj: ['oeste-canada', 'eua-centro', 'mexico-norte'] },
  { id: 'eua-centro', name: 'Centro dos EUA', region: 'norte', adj: ['oeste-canada', 'leste-canada', 'eua-oeste', 'eua-leste', 'mexico-norte'] },
  { id: 'eua-leste', name: 'Leste dos EUA', region: 'norte', adj: ['leste-canada', 'eua-centro', 'cuba-antilhas'] },
  // América Central e Caribe
  { id: 'mexico-norte', name: 'Norte do México', region: 'central', adj: ['eua-oeste', 'eua-centro', 'mexico-sul'] },
  { id: 'mexico-sul', name: 'Sul do México', region: 'central', adj: ['mexico-norte', 'america-central', 'cuba-antilhas'] },
  { id: 'america-central', name: 'América Central', region: 'central', adj: ['mexico-sul', 'colombia'] },
  { id: 'cuba-antilhas', name: 'Grandes Antilhas', region: 'central', adj: ['eua-leste', 'mexico-sul', 'pequenas-antilhas'] },
  { id: 'pequenas-antilhas', name: 'Pequenas Antilhas', region: 'central', adj: ['cuba-antilhas', 'venezuela'] },
  // Norte Andino
  { id: 'colombia', name: 'Colômbia', region: 'andino', adj: ['america-central', 'venezuela', 'equador', 'peru', 'br-norte'] },
  { id: 'venezuela', name: 'Venezuela', region: 'andino', adj: ['colombia', 'guianas', 'br-norte', 'pequenas-antilhas'] },
  { id: 'guianas', name: 'Guianas', region: 'andino', adj: ['venezuela', 'br-norte'] },
  { id: 'equador', name: 'Equador', region: 'andino', adj: ['colombia', 'peru'] },
  { id: 'peru', name: 'Peru', region: 'andino', adj: ['colombia', 'equador', 'br-norte', 'bolivia', 'chile'] },
  // Brasil
  { id: 'br-norte', name: 'Norte', region: 'brasil', adj: ['colombia', 'venezuela', 'guianas', 'peru', 'bolivia', 'br-nordeste', 'br-centro-oeste'] },
  { id: 'br-nordeste', name: 'Nordeste', region: 'brasil', adj: ['br-norte', 'br-centro-oeste', 'br-sudeste'] },
  { id: 'br-centro-oeste', name: 'Centro-Oeste', region: 'brasil', adj: ['br-norte', 'br-nordeste', 'br-sudeste', 'br-sul', 'bolivia', 'paraguai'] },
  { id: 'br-sudeste', name: 'Sudeste', region: 'brasil', adj: ['br-nordeste', 'br-centro-oeste', 'br-sul'] },
  { id: 'br-sul', name: 'Sul', region: 'brasil', adj: ['br-centro-oeste', 'br-sudeste', 'paraguai', 'argentina-norte', 'uruguai'] },
  // Cone Sul
  { id: 'bolivia', name: 'Bolívia', region: 'cone', adj: ['peru', 'br-norte', 'br-centro-oeste', 'paraguai', 'argentina-norte', 'chile'] },
  { id: 'paraguai', name: 'Paraguai', region: 'cone', adj: ['bolivia', 'br-centro-oeste', 'br-sul', 'argentina-norte'] },
  { id: 'chile', name: 'Chile', region: 'cone', adj: ['peru', 'bolivia', 'argentina-norte', 'patagonia'] },
  { id: 'argentina-norte', name: 'Norte da Argentina', region: 'cone', adj: ['bolivia', 'paraguai', 'br-sul', 'uruguai', 'chile', 'patagonia'] },
  { id: 'patagonia', name: 'Patagônia', region: 'cone', adj: ['chile', 'argentina-norte'] },
  { id: 'uruguai', name: 'Uruguai', region: 'cone', adj: ['br-sul', 'argentina-norte'] },
];

// Ligações que atravessam o mar (desenhadas pontilhadas).
export const SEA_LINKS = [
  ['groenlandia', 'noroeste-canada'],
  ['groenlandia', 'leste-canada'],
  ['noroeste-canada', 'leste-canada'],
  ['eua-leste', 'cuba-antilhas'],
  ['mexico-sul', 'cuba-antilhas'],
  ['cuba-antilhas', 'pequenas-antilhas'],
  ['pequenas-antilhas', 'venezuela'],
];

// Objetivos de região deste mapa (os de contagem e eliminação são gerados pelo engine).
export const MISSIONS = [
  { id: 'r1', type: 'regions', regions: ['norte', 'brasil'], extra: 0 },
  { id: 'r2', type: 'regions', regions: ['central', 'andino', 'cone'], extra: 0 },
  { id: 'r3', type: 'regions', regions: ['brasil', 'cone'], extra: 1 },
  { id: 'r4', type: 'regions', regions: ['norte', 'andino'], extra: 0 },
  { id: 'r5', type: 'regions', regions: ['norte', 'cone'], extra: 0 },
];
