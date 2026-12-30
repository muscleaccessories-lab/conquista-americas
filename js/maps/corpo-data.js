// Mapa "Corpo Humano": figura de frente, em posição anatômica simplificada, com 28 territórios em 6 regiões.
// Lado anatômico: "direito" é o direito do paciente, portanto fica à ESQUERDA da tela (fígado à esquerda da tela).
// Esquemático: posições e contatos são defensáveis, tamanhos não. Os rins são retroperitoneais e
// aparecem aqui acima das flexuras do cólon, para caberem num só plano.

export const REGIONS = [
  { id: 'cabeca', name: 'Cabeça e Pescoço', bonus: 3, tint: '#ddd3ea' },
  { id: 'torax', name: 'Tórax', bonus: 5, tint: '#efc9c9' },
  { id: 'abdome', name: 'Abdome', bonus: 6, tint: '#f1dfbd' },
  { id: 'urinario', name: 'Rins e Pelve', bonus: 4, tint: '#dfe3b4' },
  { id: 'superiores', name: 'Membros Superiores', bonus: 3, tint: '#cddded' },
  { id: 'inferiores', name: 'Membros Inferiores', bonus: 3, tint: '#c2e0e0' },
];

export const TERRITORIES = [
  // Cabeça e Pescoço
  { id: 'cerebro-direito', name: 'Hemisfério Direito', region: 'cabeca', adj: ['cerebro-esquerdo', 'orbitas'] },
  { id: 'cerebro-esquerdo', name: 'Hemisfério Esquerdo', region: 'cabeca', adj: ['cerebro-direito', 'orbitas'] },
  { id: 'orbitas', name: 'Órbitas', region: 'cabeca', adj: ['cerebro-direito', 'cerebro-esquerdo', 'face'] },
  { id: 'face', name: 'Nariz e Boca', region: 'cabeca', adj: ['orbitas', 'pescoco'] },
  { id: 'pescoco', name: 'Pescoço', region: 'cabeca', adj: ['face', 'grandes-vasos', 'pulmao-direito', 'pulmao-esquerdo', 'braco-direito', 'braco-esquerdo', 'antebraco-direito', 'antebraco-esquerdo'] },
  // Tórax
  { id: 'grandes-vasos', name: 'Aorta e Grandes Vasos', region: 'torax', adj: ['pescoco', 'pulmao-direito', 'pulmao-esquerdo', 'coracao'] },
  { id: 'coracao', name: 'Coração', region: 'torax', adj: ['grandes-vasos', 'pulmao-direito', 'pulmao-esquerdo', 'diafragma'] },
  { id: 'pulmao-direito', name: 'Pulmão Direito', region: 'torax', adj: ['pescoco', 'grandes-vasos', 'coracao', 'diafragma', 'braco-direito'] },
  { id: 'pulmao-esquerdo', name: 'Pulmão Esquerdo', region: 'torax', adj: ['pescoco', 'grandes-vasos', 'coracao', 'diafragma', 'braco-esquerdo'] },
  { id: 'diafragma', name: 'Diafragma', region: 'torax', adj: ['coracao', 'pulmao-direito', 'pulmao-esquerdo', 'figado', 'estomago', 'baco'] },
  // Abdome
  { id: 'figado', name: 'Fígado', region: 'abdome', adj: ['diafragma', 'estomago', 'pancreas', 'rim-direito'] },
  { id: 'estomago', name: 'Estômago', region: 'abdome', adj: ['diafragma', 'figado', 'baco', 'pancreas'] },
  { id: 'baco', name: 'Baço', region: 'abdome', adj: ['diafragma', 'estomago', 'pancreas', 'rim-esquerdo'] },
  { id: 'pancreas', name: 'Pâncreas', region: 'abdome', adj: ['figado', 'estomago', 'baco', 'rim-direito', 'rim-esquerdo', 'intestino-grosso'] },
  { id: 'intestino-delgado', name: 'Intestino Delgado', region: 'abdome', adj: ['intestino-grosso', 'bexiga', 'pelve'] },
  { id: 'intestino-grosso', name: 'Intestino Grosso', region: 'abdome', adj: ['pancreas', 'rim-direito', 'rim-esquerdo', 'intestino-delgado', 'bexiga', 'pelve'] },
  // Rins e Pelve
  { id: 'rim-direito', name: 'Rim Direito', region: 'urinario', adj: ['figado', 'pancreas', 'intestino-grosso'] },
  { id: 'rim-esquerdo', name: 'Rim Esquerdo', region: 'urinario', adj: ['baco', 'pancreas', 'intestino-grosso'] },
  { id: 'bexiga', name: 'Bexiga', region: 'urinario', adj: ['intestino-delgado', 'intestino-grosso', 'pelve'] },
  { id: 'pelve', name: 'Pelve', region: 'urinario', adj: ['bexiga', 'intestino-grosso', 'intestino-delgado', 'coxa-direita', 'coxa-esquerda', 'perna-direita', 'perna-esquerda'] },
  // Membros Superiores
  { id: 'braco-direito', name: 'Braço Direito', region: 'superiores', adj: ['pescoco', 'pulmao-direito', 'antebraco-direito'] },
  { id: 'braco-esquerdo', name: 'Braço Esquerdo', region: 'superiores', adj: ['pescoco', 'pulmao-esquerdo', 'antebraco-esquerdo'] },
  { id: 'antebraco-direito', name: 'Antebraço e Mão Direita', region: 'superiores', adj: ['braco-direito', 'pescoco'] },
  { id: 'antebraco-esquerdo', name: 'Antebraço e Mão Esquerda', region: 'superiores', adj: ['braco-esquerdo', 'pescoco'] },
  // Membros Inferiores
  { id: 'coxa-direita', name: 'Coxa Direita', region: 'inferiores', adj: ['pelve', 'perna-direita'] },
  { id: 'coxa-esquerda', name: 'Coxa Esquerda', region: 'inferiores', adj: ['pelve', 'perna-esquerda'] },
  { id: 'perna-direita', name: 'Perna e Pé Direitos', region: 'inferiores', adj: ['coxa-direita', 'pelve'] },
  { id: 'perna-esquerda', name: 'Perna e Pé Esquerdos', region: 'inferiores', adj: ['coxa-esquerda', 'pelve'] },
];

// Ligações por nervo (desenhadas pontilhadas, fora do corpo):
// plexo braquial (C5-T1) do pescoço ao antebraço; nervo isquiático (L4-S3) da pelve à perna.
export const SEA_LINKS = [
  ['pescoco', 'antebraco-direito'],
  ['pescoco', 'antebraco-esquerdo'],
  ['pelve', 'perna-direita'],
  ['pelve', 'perna-esquerda'],
];

export const MISSIONS = [
  { id: 'r1', type: 'regions', regions: ['cabeca', 'torax'], extra: 1 },
  { id: 'r2', type: 'regions', regions: ['abdome', 'urinario'], extra: 1 },
  { id: 'r3', type: 'regions', regions: ['torax', 'superiores', 'inferiores'], extra: 0 },
  { id: 'r4', type: 'regions', regions: ['cabeca', 'superiores', 'urinario'], extra: 0 },
  { id: 'r5', type: 'regions', regions: ['abdome', 'inferiores', 'superiores'], extra: 0 },
  { id: 'r6', type: 'regions', regions: ['cabeca', 'inferiores', 'urinario'], extra: 0 },
];
