// Mede se o desenho do mapa está no centro da tela. Uso: node tests/ui-centro.cjs [aparelho]   (VIDRO=1 no visual de vidro)
const { chromium, devices } = require('playwright');
const path = require('path');
const { serve } = require('./serve.cjs');
const SHOTS = path.join(__dirname, 'ui-shots');
const D = {
  iphone: devices['iPhone 13'],
  'iphone-deitado': devices['iPhone 13 landscape'],
  ipad: { ...devices['iPad (gen 7)'] },
  'ipad-deitado': devices['iPad (gen 7) landscape'],
  'ipad-pro-deitado': { ...devices['iPad Pro 11 landscape'] },
  'ipad-antigo-deitado': { ...devices['iPad (gen 7) landscape'], viewport: { width: 1024, height: 768 } },
  'pc-baixo': { viewport: { width: 1366, height: 650 } },
  pc: { viewport: { width: 1366, height: 768 } },
  'pc-largo': { viewport: { width: 1920, height: 1080 } },
};
(async () => {
  const { base } = await serve();
  const b = await chromium.launch();
  let bad = 0;
  const only = process.argv[2];
  for (const [tag, dev] of Object.entries(D)) {
    if (only && tag !== only) continue;
    await Promise.all(['americas', 'mundo', 'brasil', 'corpo'].map(async (map) => {
      const c = await b.newContext({ ...dev, deviceScaleFactor: 1 });
      const p = await c.newPage();
      await p.goto(`${base}/index.html`);
      await p.fill('#home-name', 'Marina');
      await p.click('#btn-bots');
      await p.click(`[data-map="${map}"]`);
      await p.click('#btn-local-start');
      await p.waitForSelector('.panel-place', { timeout: 90000 });
      await p.waitForTimeout(1500);
      const m = await p.evaluate(() => {
        const bs = [...document.querySelectorAll('.cm-terr')].map((e) => e.getBoundingClientRect());
        const l = Math.min(...bs.map((r) => r.left)), r = Math.max(...bs.map((r) => r.right)), t = Math.min(...bs.map((q) => q.top)), bt = Math.max(...bs.map((q) => q.bottom));
        const P = document.getElementById('panel').getBoundingClientRect();
        const under = [...document.querySelectorAll('.cm-badge-ring')].filter((e) => { const q = e.getBoundingClientRect(); return q.right > P.left && q.left < P.right && q.bottom > P.top && q.top < P.bottom; }).length;
        const wide = document.getElementById('panel');
        return { sobra: wide.scrollWidth - wide.clientWidth, off: Math.round((l + r) / 2 - innerWidth / 2), l: Math.round(l), r: Math.round(r), h: Math.round(bt - t), vw: innerWidth, vh: innerHeight, panel: [P.left, P.top, P.right].map(Math.round), under };
      });
      // iPhone deitado: os mapas largos podem fugir um pouco do meio para não ficarem miúdos
      const ok = Math.abs(m.off) <= m.vw * (tag === 'iphone-deitado' ? 0.12 : 0.03) && !m.under && m.sobra <= 0;
      if (!ok) bad++;
      console.log(ok ? 'ok    ' : 'FALHOU', tag, map, JSON.stringify(m));
      await p.screenshot({ path: path.join(SHOTS, `centro-${tag}-${map}.png`) });
      await c.close();
    }));
  }
  console.log(bad ? `${bad} fora do centro` : 'tudo no centro');
  process.exit(bad ? 1 : 0);
})();
