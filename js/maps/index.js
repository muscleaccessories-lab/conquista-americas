// Mapas disponíveis. Para acrescentar um: <id>-data.js, <id>-geo.js e uma linha aqui.
import * as americas from './americas-data.js';
import * as mundo from './mundo-data.js';
import * as brasil from './brasil-data.js';
import * as corpo from './corpo-data.js';

const mk = (id, name, desc, data, loadGeo) => ({
  id, name, desc, data, loadGeo,
  terr: Object.fromEntries(data.TERRITORIES.map((t) => [t.id, t])),
  region: Object.fromEntries(data.REGIONS.map((r) => [r.id, r])),
});

export const MAPS = [
  mk('americas', 'Américas', 'Do Alasca à Patagônia', americas, () => import('./americas-geo.js')),
  mk('mundo', 'Mundo', 'Bacias, planaltos e mares em sete regiões', mundo, () => import('./mundo-geo.js')),
  mk('brasil', 'Brasil', 'Os 26 estados e o Distrito Federal', brasil, () => import('./brasil-geo.js')),
  mk('corpo', 'Corpo Humano', 'Dos hemisférios cerebrais aos pés', corpo, () => import('./corpo-geo.js')),
];
export const getMap = (id) => MAPS.find((m) => m.id === id) || MAPS[0];
