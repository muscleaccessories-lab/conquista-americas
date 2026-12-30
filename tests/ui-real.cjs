// Integração: index.html com regras, rede local, mapa e efeitos reais, modo "Contra o computador",
// em todos os mapas e em iPhone, iPad e PC. Toca de verdade no desenho do mapa.
// Uso: node tests/ui-real.cjs [mapa] [aparelho]   (screenshots em tests/ui-shots/real-*.png)
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const { serve } = require('./serve.cjs');

const SHOTS = path.join(__dirname, 'ui-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const [onlyMap, onlyDev] = process.argv.slice(2);
const DEVICES = {
  iphone: devices['iPhone 13'],
  ipad: { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true },
  pc: { viewport: { width: 1366, height: 768 } },
  'iphone-deitado': devices['iPhone 13 landscape'],
  'ipad-deitado': devices['iPad (gen 7) landscape'],
};
const errors = [];
let fails = 0;
const check = (cond, msg) => { console.log(`  ${cond ? 'ok    ' : 'FALHOU'} ${msg}`); if (!cond) fails++; };

async function play(browser, base, mapId, tag, dev) {
  console.log(`\n== ${mapId} · ${tag}`);
  const ctx = await browser.newContext({ ...dev, deviceScaleFactor: 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|unpkg\.com/, (r) => r.abort());
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${mapId} ${tag} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`${mapId} ${tag} console: ${m.text()}`); });
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, `real-${mapId}-${tag}-${n}.png`) });
  const state = () => page.evaluate(() => window.__conquista.state);
  const myTurn = (phase) => page.waitForFunction((ph) => {
    const s = window.__conquista.state;
    return s && s.players[s.turn.idx].id === 'p1' && s.turn.phase === ph;
  }, phase, { timeout: 90000 });
  // Toque/clique real no selo; se estiver sob o painel, o mapa é trazido para a vista antes.
  const tap = async (id) => {
    const box = await page.locator(`.cm-badge[data-terr="${id}"] .cm-badge-ring`).boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    const hit = await page.evaluate(([px, py]) => !!document.elementFromPoint(px, py)?.closest('.map'), [x, y]);
    if (dev.hasTouch) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y);
    return hit;
  };
  try {
    await page.goto(`${base}/index.html`);
    await page.waitForSelector('.screen-home', { timeout: 10000 });
    await page.fill('#home-name', 'Marina');
    await page.click('#btn-bots');
    await page.click(`[data-map="${mapId}"]`);
    await page.click('#btn-local-start');
    await page.waitForSelector('.screen-game', { timeout: 10000 });
    // Vigia as setas de ataque (minhas e dos bots): têm de sair do centro de um selo.
    await page.evaluate(() => {
      window.__arrows = [];
      const host = document.getElementById('map');
      new MutationObserver((ms) => {
        for (const el of ms.flatMap((m) => [...m.addedNodes]).filter((n) => n.className === 'fx-arrow')) {
          setTimeout(() => {
            const h = host.getBoundingClientRect();
            const [x, y] = [parseFloat(el.style.left) + h.x, parseFloat(el.style.top) + h.y];
            window.__arrows.push(Math.min(...[...document.querySelectorAll('.cm-badge-ring')].map((r) => {
              const q = r.getBoundingClientRect();
              return Math.hypot(q.x + q.width / 2 - x, q.y + q.height / 2 - y);
            })));
          }, 250);
        }
      }).observe(document.querySelector('.fx-layer'), { childList: true });
    });
    await myTurn('reinforce');
    await page.waitForSelector('.panel-place');
    await page.waitForTimeout(1700);
    await shot('01-reforco');
    const frame = () => page.getAttribute('.cm-map', 'viewBox');
    const frame0 = await frame();
    // Todo selo fica à vista, fora do painel e da barra, sem precisar arrastar.
    const hidden = await page.evaluate(() => {
      const top = document.querySelector('.hud-top').getBoundingClientRect().bottom;
      const p = document.getElementById('panel').getBoundingClientRect();
      return [...document.querySelectorAll('.cm-badge')].filter((b) => {
        const r = b.querySelector('.cm-badge-ring').getBoundingClientRect();
        const x = r.x + r.width / 2; const y = r.y + r.height / 2;
        return x < 0 || x > innerWidth || y < top || y > innerHeight || (x > p.left && x < p.right && y > p.top && y < p.bottom);
      }).map((b) => b.dataset.terr);
    });
    check(!hidden.length, `mapa inteiro à vista ${hidden.join(', ')}`);
    // território meu com mais inimigos ao lado
    const pick = await page.evaluate(async () => {
      const { getMap } = await import('/js/maps/index.js');
      const s = window.__conquista.state;
      return getMap(s.mapId).data.TERRITORIES.filter((t) => s.owner[t.id] === 'p1')
        .map((t) => ({ from: t.id, foes: t.adj.filter((n) => s.owner[n] !== 'p1') })).sort((a, b) => b.foes.length - a.foes.length)[0];
    });
    const before = (await state()).turn.toPlace;
    const first = await page.locator(`.cm-badge[data-terr="${pick.from}"] .cm-badge-ring`).boundingBox();
    await tap(pick.from);
    await page.waitForTimeout(400);
    check((await state()).turn.toPlace === before, 'tocar no mapa não coloca sozinho');
    await shot('01b-escolha');
    // o mapa não sai do lugar: tocar de novo no mesmo ponto soma mais um
    const at0 = await page.locator(`.cm-badge[data-terr="${pick.from}"] .cm-badge-ring`).boundingBox();
    if (dev.hasTouch) await page.touchscreen.tap(at0.x + at0.width / 2, at0.y + at0.height / 2); else await page.mouse.click(at0.x + at0.width / 2, at0.y + at0.height / 2);
    await page.waitForTimeout(250);
    const at1 = await page.locator(`.cm-badge[data-terr="${pick.from}"] .cm-badge-ring`).boundingBox();
    check((await page.textContent('#place-count')) === '2' && Math.hypot(at0.x - at1.x, at0.y - at1.y) < 1.5 && Math.hypot(at0.x - first.x, at0.y - first.y) < 1.5, 'mapa parado entre os toques; o segundo soma 1');
    await page.click('#btn-place-less');
    await page.click('#btn-place');
    await page.waitForTimeout(400);
    check((await state()).turn.toPlace === before - 1, `toque real no mapa soma 1 em ${pick.from}`);
    await shot('02-apos-toque');
    // o sorteio pode dar uma região inteira: esse bônus só entra nela
    const placeRegional = async () => {
      for (;;) {
        const t = await page.evaluate(async () => {
          const { getMap } = await import('/js/maps/index.js');
          const x = window.__conquista.state;
          if (x.players[x.turn.idx].id !== 'p1' || x.turn.phase !== 'reinforce') return null;
          const r = Object.keys(x.turn.regional)[0];
          return r && x.turn.toPlace > x.turn.regional[r] - 1 ? getMap(x.mapId).data.TERRITORIES.find((q) => q.region === r).id : null;
        });
        if (!t || (await state()).turn.free > 0) return;
        await tap(t);
        if (await page.locator('#btn-all:not([disabled])').count()) await page.click('#btn-all');
        await page.click('#btn-place');
        await page.waitForTimeout(400);
        if (await page.locator('.sheet-pass').count()) { await page.waitForTimeout(450); await page.click('#btn-confirm'); return; }
      }
    };
    // regiões: todas as plaquinhas à vista, dentro da tela, sem cobrir selo nem outra plaquinha
    const labels = await page.evaluate(() => {
      const box = (e) => e.getBoundingClientRect();
      const L = [...document.querySelectorAll('.cm-region-label')].map((g) => ({ id: g.dataset.region, b: box(g) }));
      const B = [...document.querySelectorAll('.cm-badge-ring')].map(box);
      const p = box(document.getElementById('panel')); const top = box(document.querySelector('.hud-top')).bottom;
      const hit = (a, b, m) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > m && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > m;
      return L.filter(({ id, b }) => !b.width || b.left < 0 || b.right > innerWidth || b.top < top - 1 || hit(b, p, 0) || B.some((x) => hit(b, x, 4)) || L.some((o) => o.id !== id && hit(b, o.b, 0))).map((x) => x.id);
    });
    check(!labels.length, `plaquinhas das regiões legíveis ${labels.join(', ')}`);
    const lb = await page.locator('.cm-region-label').first().boundingBox();
    if (dev.hasTouch) await page.touchscreen.tap(lb.x + 9, lb.y + lb.height / 2); else await page.mouse.click(lb.x + 9, lb.y + lb.height / 2);
    await page.waitForTimeout(300);
    check(await page.locator('.cm-map.has-region').count() === 1 && await page.locator('.toast').count() > 0, 'toque na plaquinha destaca a região');
    await shot('02b-regiao');
    await page.click('#btn-menu');
    await page.click('#menu-regions');
    await page.waitForTimeout(350);
    await shot('02c-lista-regioes');
    await page.keyboard.press('Escape');
    await tap(pick.from);
    await page.click('#btn-all');
    await page.click('#btn-place');
    await page.waitForTimeout(500);
    if (await page.locator('.sheet-pass').count()) {
      await shot('02d-passar-a-vez');
      await page.click('#btn-confirm');
    } else await placeRegional();
    await myTurn('reinforce'); // rodada 2
    await page.waitForTimeout(1700);
    if (await page.locator('#recap-close').isVisible().catch(() => false)) await page.click('#recap-close'); // o resumo cobre parte do mapa
    if ((await state()).owner[pick.from] === 'p1') {
      await tap(pick.from);
      await page.waitForSelector('#btn-place:not([disabled])');
      if (await page.locator('#btn-all:not([disabled])').count()) await page.click('#btn-all');
      await page.click('#btn-place');
      await page.waitForTimeout(400);
      await placeRegional();
    }
    await page.waitForTimeout(400);
    let s = await state();
    const to = pick.foes.find((t) => s.owner[t] !== 'p1');
    if (s.turn.phase === 'attack' && s.owner[pick.from] === 'p1' && to) {
      check(await tap(pick.from), 'origem do ataque visível');
      await page.waitForTimeout(550);
      check(await tap(to), 'alvo visível');
      await page.waitForSelector('#btn-attack');
      await shot('03-ataque');
      await page.click('#btn-attack');
      await page.waitForSelector('#roll[data-state="rolling"]');
      await page.waitForTimeout(300);
      await shot('04-dados-rolando');
      await page.waitForSelector('#roll[data-state="done"]');
      await page.waitForTimeout(150);
      await shot('05-impacto');
      await page.waitForTimeout(700);
      const { lastRoll } = (await state()).turn; // o estado novo só aparece quando a animação acaba
      check(lastRoll && lastRoll.a.length >= 1 && lastRoll.a.length <= 3 && lastRoll.d.length <= 3, 'rolagem feita');
      await shot('06-resultado');
      const wide = await page.evaluate(() => innerWidth > innerHeight);
      const [w0, w1] = [frame0, await frame()].map((v) => Number(v.split(' ')[2]));
      if (wide) check(Math.abs(w1 / w0 - 1) < 0.03, `mapa do mesmo tamanho depois dos dados (${(w0 / w1 * 100).toFixed(0)}%)`);
    } else console.log('  (o ataque não coube nesta partida: a origem foi perdida)');
    const arrows = await page.evaluate(() => window.__arrows);
    check(arrows.every((d) => d < 4), `setas saem do selo certo (${arrows.length} vistas)`);
    await page.click('#btn-mission');
    await page.waitForSelector('#mission-text');
    await page.keyboard.press('Escape');
    await page.click('#btn-log');
    await page.waitForSelector('.sheet-log');
    await page.waitForTimeout(300);
    await shot('07-historico');
    await page.keyboard.press('Escape');
  } catch (e) {
    check(false, e.message.split('\n')[0]);
    await shot('falha').catch(() => {});
  }
  await ctx.close();
}

(async () => {
  const { srv, base } = await serve();
  const browser = await chromium.launch();
  for (const mapId of ['americas', 'mundo', 'brasil', 'corpo']) {
    if (onlyMap && onlyMap !== mapId) continue;
    await Promise.all(Object.entries(DEVICES).filter(([t]) => !onlyDev || onlyDev === t).map(([tag, dev]) => play(browser, base, mapId, tag, dev)));
  }
  await browser.close();
  srv.close();
  errors.forEach((e) => console.log('  ', e));
  console.log(!fails && !errors.length ? '\nintegração ok' : `\nintegração com ${fails} falha(s) e ${errors.length} erro(s)`);
  process.exit(!fails && !errors.length ? 0 : 1);
})();
