// Permite rodar `node --test tests/` (o Node 22 não expande diretórios):
// carrega todos os tests/*.test.mjs desta pasta.
const { readdirSync } = require('node:fs');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');

for (const f of readdirSync(__dirname).filter((n) => n.endsWith('.test.mjs')).sort()) {
  import(pathToFileURL(join(__dirname, f)).href);
}
