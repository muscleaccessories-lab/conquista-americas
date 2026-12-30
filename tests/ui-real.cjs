// Integração: index.html com engine/net/map reais, modo "Contra o computador".
// Uso: node tests/ui-real.cjs   (screenshots em tests/ui-shots/real-*.png)
const { chromium, devices } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(__dirname, 'ui-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const errors = [];

(async () => {
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const f = path.join(ROOT, u === '/' ? 'index.html' : u);
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  }).listen(0, '127.0.0.1');
  await new Promise((r) => srv.on('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  let ok = true;
  for (const [tag, dev] of [['iphone', devices['iPhone 13']], ['ipad', { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true }]]) {
    const ctx = await browser.newContext({ ...dev, deviceScaleFactor: 1 });
    await ctx.route(/fonts\.(googleapis|gstatic)\.com|unpkg\.com/, (r) => r.abort());
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${tag} pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`${tag} console: ${m.text()}`); });
    try {
      await page.goto(`${base}/index.html`);
      await page.waitForSelector('.screen-home', { timeout: 10000 });
      await page.fill('#home-name', 'Marina');
      await page.click('#btn-bots');
      await page.click('#btn-local-start');
      await page.waitForSelector('.panel-place', { timeout: 10000 });
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(SHOTS, `real-${tag}-01-distribuicao.png`) });
      // toca, pelo touchscreen, no selo de um território meu
      const s = await page.evaluate(() => window.__conquista.state);
      const me = s.players.find((p) => !p.isBot).id;
      const mine = Object.keys(s.owner).filter((t) => s.owner[t] === me);
      let tapped = null;
      for (const t of mine) {
        const box = await page.locator(`.cm-badge[data-terr="${t}"]`).first().boundingBox().catch(() => null);
        if (!box) continue;
        const cx = box.x + box.width / 2; const cy = box.y + box.height / 2;
        const panelTop = await page.evaluate(() => document.getElementById('panel').getBoundingClientRect().top);
        if (cy < 110 || cy > panelTop - 10) continue;
        const before = (await page.evaluate(() => window.__conquista.state.turn.toPlace));
        await page.touchscreen.tap(cx, cy);
        await page.waitForTimeout(400);
        const after = await page.evaluate(() => window.__conquista.state.turn.toPlace);
        tapped = { t, before, after };
        break;
      }
      console.log(tag, 'toque real no mapa:', JSON.stringify(tapped));
      if (!tapped || tapped.after !== tapped.before - 1) { ok = false; console.log('  FALHOU: toque não somou 1'); }
      await page.screenshot({ path: path.join(SHOTS, `real-${tag}-02-apos-toque.png`) });
      if (await page.locator('#btn-all').count()) await page.click('#btn-all');
      // espera a vez de reforço (bots jogam ~700 ms por ação)
      await page.waitForFunction(() => { const s = window.__conquista.state; return s && s.turn.phase === 'reinforce' && !s.players[s.turn.idx].isBot; }, null, { timeout: 60000 });
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(SHOTS, `real-${tag}-03-reforco.png`) });
      await page.click('#btn-mission');
      await page.waitForSelector('#mission-text');
      await page.waitForTimeout(350);
      await page.screenshot({ path: path.join(SHOTS, `real-${tag}-04-objetivo.png`) });
      await page.keyboard.press('Escape');
      await page.click('#btn-log');
      await page.waitForSelector('.sheet-log');
      await page.waitForTimeout(350);
      await page.screenshot({ path: path.join(SHOTS, `real-${tag}-05-historico.png`) });
      await page.keyboard.press('Escape');
    } catch (e) {
      ok = false;
      console.log(tag, 'ERRO:', e.message.split('\n')[0]);
      await page.screenshot({ path: path.join(SHOTS, `real-${tag}-falha.png`) }).catch(() => {});
    }
    await ctx.close();
  }
  await browser.close();
  srv.close();
  errors.forEach((e) => console.log('  ', e));
  console.log(ok && !errors.length ? 'integração ok' : 'integração com falhas');
  process.exit(ok && !errors.length ? 0 : 1);
})();
