// Teste visual/interativo do mapa com Playwright (Chromium, emulação de iPhone 13 e iPad).
// Uso: node tests/map-demo.mjs [pasta-de-screenshots]
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require('/opt/node-tools/node_modules/playwright'); }
const { chromium, devices } = pw;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = process.argv[2] || '/tmp/map-shots';
fs.mkdirSync(outDir, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/tests/map-demo.html`;

let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) fails++; };

const browser = await chromium.launch();

async function open(device, name, query = '') {
  const ctx = await browser.newContext({ ...device, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(base + query);
  await page.waitForSelector('.cm-badge');
  await page.waitForTimeout(150);
  const cdp = await ctx.newCDPSession(page);
  return { ctx, page, errors, cdp, name };
}

const center = (page, id) => page.evaluate((id) => {
  const r = document.querySelector(`.cm-badge[data-terr="${id}"] .cm-badge-ring`).getBoundingClientRect();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width };
}, id);
const zoom = (page) => page.evaluate(() => window.__map.zoom);
const lastTap = (page) => page.evaluate(() => window.__taps[window.__taps.length - 1]);
const tapCount = (page) => page.evaluate(() => window.__taps.length);

async function touch(cdp, type, pts) {
  await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i })) });
}
async function pinch(cdp, cx, cy, d0, d1, steps = 8) {
  const pts = (d) => [{ x: cx - d / 2, y: cy }, { x: cx + d / 2, y: cy }];
  await touch(cdp, 'touchStart', pts(d0));
  for (let i = 1; i <= steps; i++) await touch(cdp, 'touchMove', pts(d0 + ((d1 - d0) * i) / steps));
  await touch(cdp, 'touchEnd', []);
}
async function drag(cdp, x0, y0, x1, y1, steps = 8) {
  await touch(cdp, 'touchStart', [{ x: x0, y: y0 }]);
  for (let i = 1; i <= steps; i++) await touch(cdp, 'touchMove', [{ x: x0 + ((x1 - x0) * i) / steps, y: y0 + ((y1 - y0) * i) / steps }]);
  await touch(cdp, 'touchEnd', []);
}

// ---------- iPhone ----------
{
  const s = await open(devices['iPhone 13'], 'iphone');
  const { page, cdp } = s;
  await page.screenshot({ path: `${outDir}/iphone-1-inicial.png` });

  const b = await center(page, 'eua-centro');
  ok(b.w >= 26 && b.w <= 36, `selo com ~28px na tela em 1x (${b.w.toFixed(1)}px)`);
  const fs1 = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.cm-badge-num')).fontSize) * document.querySelector('.cm-badge-num').getScreenCTM().a);
  ok(fs1 >= 13, `número do selo >= 13px na tela (${fs1.toFixed(1)}px)`);

  // toques nos selos (incluindo ilhas pequenas)
  for (const id of ['eua-centro', 'cuba-antilhas', 'pequenas-antilhas', 'uruguai', 'chile', 'br-norte']) {
    const c = await center(page, id);
    await page.touchscreen.tap(c.x, c.y);
    await page.waitForTimeout(30);
    ok((await lastTap(page)) === id, `toque no selo de ${id}`);
  }
  // toque perto do selo mas fora do círculo (área de 44px)
  {
    const c = await center(page, 'pequenas-antilhas');
    await page.touchscreen.tap(c.x + 17, c.y + 8);
    await page.waitForTimeout(30);
    ok((await lastTap(page)) === 'pequenas-antilhas', 'toque a ~19px do selo ainda acerta (área de toque 44px)');
  }
  // toque no polígono longe do selo
  {
    const r = await page.evaluate(() => {
      const rings = [...document.querySelectorAll('.cm-badge-ring')].map((b) => { const q = b.getBoundingClientRect(); return [q.x + q.width / 2, q.y + q.height / 2]; });
      for (const id of ['br-norte', 'eua-oeste', 'oeste-canada', 'argentina-norte']) {
        const b = document.querySelector(`.cm-terr[data-terr="${id}"]`).getBoundingClientRect();
        for (let y = b.y + 2; y < b.bottom; y += 4) for (let x = b.x + 2; x < b.right; x += 4) {
          const e = document.elementFromPoint(x, y);
          if (e && e.getAttribute('data-terr') === id && rings.every(([cx, cy]) => Math.hypot(cx - x, cy - y) > 26)) return { id, x, y };
        }
      }
    });
    await page.touchscreen.tap(r.x, r.y);
    await page.waitForTimeout(30);
    ok((await lastTap(page)) === r.id, `toque no polígono fora do selo (${r.id})`);
  }
  // seleção + alvos
  {
    const mineId = await page.evaluate(() => { const st = window.__state; return Object.keys(st.owner).find((id) => st.owner[id] === 'p1' && ['br-norte', 'peru', 'colombia', 'bolivia', 'br-centro-oeste', 'argentina-norte', 'eua-centro', 'oeste-canada'].includes(id)) || Object.keys(st.owner).find((id) => st.owner[id] === 'p1'); });
    const c = await center(page, mineId);
    await page.touchscreen.tap(c.x, c.y);
    await page.waitForTimeout(250);
    const st = await page.evaluate(() => ({ sel: document.querySelectorAll('.cm-outline.is-selected').length, tg: document.querySelectorAll('.cm-outline.is-target').length, dim: document.querySelectorAll('.cm-dim.is-dim').length }));
    ok(st.sel === 1 && st.tg > 0 && st.dim > 0, `seleção: 1 selecionado, ${st.tg} alvos, ${st.dim} escurecidos`);
    await page.screenshot({ path: `${outDir}/iphone-2-selecao.png` });
    // ataque com a batalha animada
    const tgt = await page.evaluate(() => document.querySelector('.cm-outline.is-target') && [...document.querySelectorAll('.cm-outline.is-target')].length);
    const tid = await page.evaluate(() => { const st = window.__state; const all = [...document.querySelectorAll('.cm-badge.is-target')]; return all[0].dataset.terr; });
    const tc = await center(page, tid);
    await page.touchscreen.tap(tc.x, tc.y);
    await page.waitForTimeout(120);
    await page.screenshot({ path: `${outDir}/iphone-3-ataque.png` });
    ok(tgt > 0, 'tocou num alvo');
  }
  // batalha: duração e limpeza das peças
  {
    const roll = { type: 'roll', from: 'peru', to: 'bolivia', a: [6], d: [3], lossA: 0, lossD: 1 };
    const ms = await page.evaluate(async (r) => { const t = performance.now(); await window.__battle([r, { type: 'conquer', terr: 'bolivia', by: 'p1' }], 'p2'); return performance.now() - t; }, roll);
    ok(ms > 600 && ms < 1300, `batalha com conquista resolve em até 1,3 s (${ms.toFixed(0)}ms)`);
    const skip = await page.evaluate(async (r) => { const t = performance.now(); const p = window.__battle([r], 'p2'); setTimeout(() => window.__fx.skip(), 60); await p; return performance.now() - t; }, roll);
    ok(skip < 250, `pular termina na hora (${skip.toFixed(0)}ms)`);
    await page.waitForTimeout(1000);
    const left = await page.evaluate(() => document.querySelector('.fx-layer').childElementCount + document.querySelectorAll('.cm-wave').length);
    ok(left === 0, `nenhuma peça de efeito sobra no mapa (${left})`);
  }
  // arraste não dispara toque
  {
    const n0 = await tapCount(page);
    await pinch(cdp, 195, 380, 80, 220);
    const z = await zoom(page);
    ok(z > 2 && z < 3.2, `pinça amplia (${z.toFixed(2)}x)`);
    ok((await tapCount(page)) === n0, 'pinça não dispara toque');
    const tr0 = await page.evaluate(() => document.querySelector('.cm-view').getAttribute('transform'));
    await drag(cdp, 200, 400, 120, 300);
    const tr1 = await page.evaluate(() => document.querySelector('.cm-view').getAttribute('transform'));
    ok(tr0 !== tr1, 'arraste move o mapa');
    ok((await tapCount(page)) === n0, 'arraste não dispara toque');
    await page.screenshot({ path: `${outDir}/iphone-4-zoom.png` });
    // toque com zoom: selo continua do mesmo tamanho e acerta
    const c = await page.evaluate(() => { const vw = innerWidth, vh = innerHeight; for (const b of document.querySelectorAll('.cm-badge')) { const r = b.querySelector('.cm-badge-ring').getBoundingClientRect(); const x = r.x + r.width / 2, y = r.y + r.height / 2; if (x > 40 && x < vw - 40 && y > 60 && y < vh - 160) return { id: b.dataset.terr, x, y, w: r.width }; } });
    ok(c && Math.abs(c.w - b.w) < 1.5, `selo mantém tamanho com zoom (${c && c.w.toFixed(1)}px)`);
    await page.touchscreen.tap(c.x, c.y);
    await page.waitForTimeout(30);
    ok((await lastTap(page)) === c.id, `toque com zoom acerta ${c.id}`);
    // limite máximo
    for (let i = 0; i < 4; i++) await pinch(cdp, 195, 380, 60, 360);
    const maxZ = await page.evaluate(() => window.__map.maxZoom);
    ok(maxZ >= 4 && maxZ <= 9 && Math.abs((await zoom(page)) - maxZ) < 1e-6, `zoom limitado a ${maxZ.toFixed(1)}x (${(await zoom(page)).toFixed(2)})`);
    // pan extremo não perde o mapa
    for (let i = 0; i < 6; i++) await drag(cdp, 50, 100, 380, 700, 4);
    const vis = await page.evaluate(() => { const r = document.querySelector('.cm-view').getBoundingClientRect(); return { x: r.x, y: r.y }; });
    ok(vis.x <= 0.5 && vis.y <= 0.5, `pan limitado na borda (conteúdo em ${vis.x.toFixed(1)},${vis.y.toFixed(1)})`);
    // pinça para fora: mínimo 1x
    for (let i = 0; i < 4; i++) await pinch(cdp, 195, 380, 360, 40);
    ok(Math.abs((await zoom(page)) - 1) < 1e-6, `zoom mínimo 1x (${(await zoom(page)).toFixed(2)})`);
  }
  // duplo toque no mar
  {
    const sea = await page.evaluate(() => {
      for (let y = 120; y < innerHeight - 200; y += 15) for (let x = 20; x < innerWidth - 20; x += 15) {
        const e = document.elementFromPoint(x, y); if (e && !e.closest('[data-terr]')) {
          let near = false; for (const b of document.querySelectorAll('.cm-badge-ring')) { const r = b.getBoundingClientRect(); if (Math.hypot(r.x + r.width / 2 - x, r.y + r.height / 2 - y) < 30) near = true; }
          if (!near) return { x, y };
        }
      }
    });
    await page.touchscreen.tap(sea.x, sea.y);
    await page.waitForTimeout(80);
    await page.touchscreen.tap(sea.x, sea.y);
    await page.waitForTimeout(400);
    const z1 = await zoom(page);
    ok(z1 > 2.4, `duplo toque no mar amplia (${z1.toFixed(2)}x)`);
    await page.touchscreen.tap(sea.x, sea.y);
    await page.waitForTimeout(80);
    await page.touchscreen.tap(sea.x, sea.y);
    await page.waitForTimeout(400);
    // ponto pode ter virado terra depois do zoom; usa resetView como fallback
    await page.evaluate(() => window.__map.resetView());
    await page.waitForTimeout(350);
    ok(Math.abs((await zoom(page)) - 1) < 1e-3, 'resetView volta a 1x');
  }
  // focus
  {
    await page.evaluate(() => window.__map.focus('pequenas-antilhas'));
    await page.waitForTimeout(400);
    const c = await center(page, 'pequenas-antilhas');
    const vp = page.viewportSize();
    const h = await page.evaluate(() => document.getElementById('map').getBoundingClientRect().height);
    ok(Math.abs(c.x - vp.width / 2) < 3 && Math.abs(c.y - h / 2) < 3 && (await zoom(page)) >= 2, `focus centraliza (${c.x.toFixed(0)},${c.y.toFixed(0)}) zoom ${(await zoom(page)).toFixed(1)}`);
    await page.screenshot({ path: `${outDir}/iphone-5-focus-caribe.png` });
    await page.evaluate(() => window.__map.resetView());
    await page.waitForTimeout(350);
  }
  // re-render não recria DOM
  {
    const same = await page.evaluate(() => { const a = document.querySelector('.cm-terr'); window.__map.render(window.__state, { selected: 'peru', targets: ['bolivia'], myId: 'p2' }); return a === document.querySelector('.cm-terr') && document.querySelectorAll('.cm-terr').length; });
    ok(same === 29, `re-render mantém os 29 nós (${same})`);
    const t = await page.evaluate(() => { const t0 = performance.now(); for (let i = 0; i < 200; i++) window.__map.render(window.__state, { selected: i % 2 ? 'peru' : null, targets: ['bolivia', 'chile'], myId: 'p1' }); return (performance.now() - t0) / 200; });
    ok(t < 2, `render médio ${t.toFixed(3)}ms`);
    const hexColor = await page.evaluate(() => document.querySelector('.cm-terr[data-terr="' + Object.keys(window.__state.owner).find((k) => window.__state.owner[k] === 'p3') + '"]').getAttribute('fill'));
    ok(hexColor === '#2e9e6a', `cor em hex aceita (${hexColor})`);
    const idColor = await page.evaluate(() => document.querySelector('.cm-terr[data-terr="' + Object.keys(window.__state.owner).find((k) => window.__state.owner[k] === 'p2') + '"]').getAttribute('fill'));
    ok(idColor === '#2f6fb3', `cor por id aceita (${idColor})`);
    const neutral = await page.evaluate(() => { window.__map.render({ players: [], owner: {}, armies: {} }, {}); return document.querySelector('.cm-terr[data-terr="alasca"]').getAttribute('fill'); });
    const tint = await page.evaluate(async () => (await import('../js/maps/index.js')).getMap('americas').region.norte.tint);
    ok(neutral === tint, `sem dono usa o tom da região (${neutral})`);
    await page.evaluate(() => window.__map.render(window.__state, { myId: 'p1' }));
  }
  ok(s.errors.length === 0, `sem erros no console ${s.errors.join(' | ')}`);
  await s.ctx.close();
}

// ---------- reduced motion ----------
{
  const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto(base);
  await page.waitForSelector('.cm-badge');
  const ms = await page.evaluate(async () => { const t = performance.now(); await window.__battle([{ type: 'roll', from: 'peru', to: 'bolivia', a: [6], d: [6], lossA: 1, lossD: 0 }], 'p2'); return performance.now() - t; });
  ok(ms < 30, `reduced-motion: batalha instantânea (${ms.toFixed(1)}ms)`);
  await ctx.close();
}

// ---------- iPad ----------
for (const [name, vp] of [['ipad-retrato', { width: 820, height: 1180 }], ['ipad-paisagem', { width: 1180, height: 820 }], ['iphone-paisagem', { width: 844, height: 390 }]]) {
  const dev = name.startsWith('ipad') ? (devices['iPad (gen 7)'] || {}) : devices['iPhone 13'];
  const s = await open({ ...dev, viewport: vp, screen: vp, hasTouch: true, isMobile: true }, name);
  const { page } = s;
  for (const id of ['groenlandia', 'cuba-antilhas', 'pequenas-antilhas', 'patagonia']) {
    const c = await center(page, id);
    await page.touchscreen.tap(c.x, c.y);
    await page.waitForTimeout(30);
    ok((await lastTap(page)) === id, `${name}: toque em ${id}`);
  }
  await page.screenshot({ path: `${outDir}/${name}.png` });
  ok(s.errors.length === 0, `${name}: sem erros ${s.errors.join(' | ')}`);
  await s.ctx.close();
}

// ---------- todos os mapas: todo selo pode ser tocado (ampliando quando o mapa é apertado) ----------
for (const id of ['americas', 'mundo', 'brasil', 'corpo']) for (const [name, dev] of [['iphone', devices['iPhone 13']], ['pc', { viewport: { width: 1366, height: 768 } }]]) {
  const s = await open(dev, name, `?map=${id}`);
  const { page } = s;
  const ids = await page.evaluate(() => Object.keys(window.__state.owner));
  const miss = [];
  for (const t of ids) {
    await page.evaluate((x) => { window.__map.resetView(); window.__map.focus(x); }, t);
    await page.waitForTimeout(330);
    const c = await center(page, t);
    if (dev.hasTouch) await page.touchscreen.tap(c.x, c.y); else await page.mouse.click(c.x, c.y);
    await page.waitForTimeout(20);
    if ((await lastTap(page)) !== t) miss.push(t);
  }
  ok(!miss.length, `${id} (${name}): ${ids.length} territórios tocáveis ${miss.join(', ')}`);
  ok(s.errors.length === 0, `${id} (${name}): sem erros ${s.errors.join(' | ')}`);
  await s.ctx.close();
}

await browser.close();
server.close();
console.log(fails ? `\n${fails} falha(s)` : '\ntudo ok');
process.exit(fails ? 1 : 0);
