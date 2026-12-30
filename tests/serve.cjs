// Servidor estático mínimo usado pelos testes de tela.
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };

exports.ROOT = ROOT;
exports.serve = () => new Promise((resolve) => {
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const f = path.join(ROOT, u === '/' ? 'index.html' : u);
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('404'); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
    // VIDRO=1 e TEMA=dark rodam qualquer teste de tela com o visual de vidro e no modo escuro.
    if ((process.env.VIDRO || process.env.TEMA) && f.endsWith('.html')) {
      const tema = process.env.TEMA ? `<script>localStorage.setItem('conquista.tema', '${process.env.TEMA}')</script>` : '';
      const vidro = process.env.VIDRO ? '<script>document.documentElement.classList.add("vidro")</script><link rel="stylesheet" href="/css/vidro.css">' : '';
      res.end(fs.readFileSync(f, 'utf8').replace('<head>', `<head>${tema}`).replace('</head>', `${vidro}</head>`));
      return;
    }
    fs.createReadStream(f).pipe(res);
  }).listen(0, '127.0.0.1', () => resolve({ srv, base: `http://127.0.0.1:${srv.address().port}` }));
});
