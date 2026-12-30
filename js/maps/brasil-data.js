// Mapa "Brasil": as 27 unidades da federação nas 5 regiões do IBGE, com a vizinhança terrestre real.
// Só há fronteiras por terra; por isso SEA_LINKS é vazio.

export const REGIONS = [
  { id: 'norte', name: 'Norte', bonus: 5, tint: '#cfe3cf' },
  { id: 'nordeste', name: 'Nordeste', bonus: 5, tint: '#f1dfbd' },
  { id: 'centro-oeste', name: 'Centro-Oeste', bonus: 4, tint: '#ddd3ea' },
  { id: 'sudeste', name: 'Sudeste', bonus: 3, tint: '#cddded' },
  { id: 'sul', name: 'Sul', bonus: 2, tint: '#efd0cb' },
];

export const TERRITORIES = [
  // Norte
  { id: 'ac', name: 'Acre', region: 'norte', adj: ['am', 'ro'] },
  { id: 'am', name: 'Amazonas', region: 'norte', adj: ['ac', 'ro', 'rr', 'pa', 'mt'] },
  { id: 'rr', name: 'Roraima', region: 'norte', adj: ['am', 'pa'] },
  { id: 'ro', name: 'Rondônia', region: 'norte', adj: ['ac', 'am', 'mt'] },
  { id: 'pa', name: 'Pará', region: 'norte', adj: ['am', 'rr', 'ap', 'ma', 'to', 'mt'] },
  { id: 'ap', name: 'Amapá', region: 'norte', adj: ['pa'] },
  { id: 'to', name: 'Tocantins', region: 'norte', adj: ['pa', 'ma', 'pi', 'ba', 'go', 'mt'] },
  // Nordeste
  { id: 'ma', name: 'Maranhão', region: 'nordeste', adj: ['pa', 'to', 'pi'] },
  { id: 'pi', name: 'Piauí', region: 'nordeste', adj: ['ma', 'to', 'ba', 'pe', 'ce'] },
  { id: 'ce', name: 'Ceará', region: 'nordeste', adj: ['pi', 'pe', 'pb', 'rn'] },
  { id: 'rn', name: 'Rio Grande do Norte', region: 'nordeste', adj: ['ce', 'pb'] },
  { id: 'pb', name: 'Paraíba', region: 'nordeste', adj: ['rn', 'ce', 'pe'] },
  { id: 'pe', name: 'Pernambuco', region: 'nordeste', adj: ['pb', 'ce', 'pi', 'ba', 'al'] },
  { id: 'al', name: 'Alagoas', region: 'nordeste', adj: ['pe', 'ba', 'se'] },
  { id: 'se', name: 'Sergipe', region: 'nordeste', adj: ['al', 'ba'] },
  { id: 'ba', name: 'Bahia', region: 'nordeste', adj: ['se', 'al', 'pe', 'pi', 'to', 'go', 'mg', 'es'] },
  // Centro-Oeste
  { id: 'mt', name: 'Mato Grosso', region: 'centro-oeste', adj: ['am', 'pa', 'ro', 'to', 'go', 'ms'] },
  { id: 'ms', name: 'Mato Grosso do Sul', region: 'centro-oeste', adj: ['mt', 'go', 'mg', 'sp', 'pr'] },
  { id: 'go', name: 'Goiás', region: 'centro-oeste', adj: ['mt', 'ms', 'to', 'ba', 'mg', 'df'] },
  { id: 'df', name: 'Distrito Federal', region: 'centro-oeste', adj: ['go', 'mg'] },
  // Sudeste
  { id: 'mg', name: 'Minas Gerais', region: 'sudeste', adj: ['ba', 'es', 'rj', 'sp', 'ms', 'go', 'df'] },
  { id: 'es', name: 'Espírito Santo', region: 'sudeste', adj: ['ba', 'mg', 'rj'] },
  { id: 'rj', name: 'Rio de Janeiro', region: 'sudeste', adj: ['es', 'mg', 'sp'] },
  { id: 'sp', name: 'São Paulo', region: 'sudeste', adj: ['mg', 'rj', 'ms', 'pr'] },
  // Sul
  { id: 'pr', name: 'Paraná', region: 'sul', adj: ['sp', 'ms', 'sc'] },
  { id: 'sc', name: 'Santa Catarina', region: 'sul', adj: ['pr', 'rs'] },
  { id: 'rs', name: 'Rio Grande do Sul', region: 'sul', adj: ['sc'] },
];

export const SEA_LINKS = [];

export const MISSIONS = [
  { id: 'r1', type: 'regions', regions: ['nordeste', 'sul'], extra: 0 },
  { id: 'r2', type: 'regions', regions: ['norte', 'centro-oeste'], extra: 0 },
  { id: 'r3', type: 'regions', regions: ['norte', 'sudeste'], extra: 0 },
  { id: 'r4', type: 'regions', regions: ['nordeste', 'sudeste'], extra: 0 },
  { id: 'r5', type: 'regions', regions: ['centro-oeste', 'sudeste'], extra: 1 },
];
