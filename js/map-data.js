// Conquista das Américas — dados do tabuleiro (territórios, regiões, vizinhanças).
// Mapa original: divisão própria das Américas em 29 territórios e 5 regiões.

export const REGIONS = [
  { id: 'norte', name: 'América do Norte', bonus: 5, tint: '#dfe7f0' },
  { id: 'central', name: 'América Central e Caribe', bonus: 3, tint: '#efe6d8' },
  { id: 'andino', name: 'Norte Andino', bonus: 3, tint: '#e3ecdf' },
  { id: 'brasil', name: 'Brasil', bonus: 3, tint: '#e9e2ee' },
  { id: 'cone', name: 'Cone Sul', bonus: 4, tint: '#f0e1df' },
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
  ['eua-leste', 'cuba-antilhas'],
  ['mexico-sul', 'cuba-antilhas'],
  ['cuba-antilhas', 'pequenas-antilhas'],
  ['pequenas-antilhas', 'venezuela'],
];

export const PLAYER_COLORS = [
  { id: 'vermelho', name: 'Vermelho', hex: '#d64933' },
  { id: 'azul', name: 'Azul', hex: '#2f6fb3' },
  { id: 'verde', name: 'Verde', hex: '#2e9e6a' },
  { id: 'amarelo', name: 'Amarelo', hex: '#e0a21b' },
  { id: 'roxo', name: 'Roxo', hex: '#7a5cc2' },
  { id: 'grafite', name: 'Grafite', hex: '#3b3f46' },
];

export const SETUP_ARMIES = { 2: 14, 3: 12, 4: 10, 5: 8, 6: 6 };
// Compensação da vantagem de jogar primeiro (revisão de dados): no posicionamento
// inicial, o jogador na posição i (0 = primeiro) recebe i * SETUP_POSITION_BONUS[n] a mais.
export const SETUP_POSITION_BONUS = { 2: 4, 3: 1, 4: 1, 5: 0, 6: 0 };
export const CARD_SYMBOLS = ['sol', 'montanha', 'onda'];
export const TRADE_VALUES = [4, 6, 8, 10, 12, 15];

export const TERRITORY_BY_ID = Object.fromEntries(TERRITORIES.map((t) => [t.id, t]));
export const REGION_BY_ID = Object.fromEntries(REGIONS.map((r) => [r.id, r]));
