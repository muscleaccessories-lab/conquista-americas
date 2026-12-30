// Teste de ponta a ponta da UI com módulos falsos (tests/ui-stubs) e, com REAL=1, com os reais.
// Uso: node tests/ui-e2e.cjs        (screenshots em tests/ui-shots/)
const { chromium, devices } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(__dirname, 'ui-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json' };

function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      const f = path.join(ROOT, u === '/' ? 'index.html' : u);
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('404'); return; }
      res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
      fs.createReadStream(f).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

const errors = [];
let lastPage = null;
const checks = [];
function check(cond, msg) { checks.push([!!cond, msg]); if (!cond) console.log('  FALHOU:', msg); }

const SAFE = ':root{--sat:47px !important;--sab:34px !important}';

async function newPage(browser, base, ctxOpts, { safe = false } = {}) {
  const ctx = await browser.newContext({ ...ctxOpts, deviceScaleFactor: 1 });
  // bloqueia fontes externas para o teste não depender de rede
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|unpkg\.com/, (r) => r.abort());
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_FAILED/.test(m.text())) errors.push(`console: ${m.text()}`); });
  page.__safe = safe;
  lastPage = page;
  return { ctx, page };
}

async function shot(page, name) {
  if (page.__safe) await page.addStyleTag({ content: SAFE }).catch(() => {});
  await page.waitForTimeout(260);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  const problems = await page.evaluate(() => {
    const out = [];
    const vw = innerWidth;
    for (const el of document.querySelectorAll('button, .btn, h1, h2, p, .label, .list-title, .turn-name, .route-name, .player-name-text')) {
      const r = el.getBoundingClientRect();
      if (!r.width || getComputedStyle(el).visibility === 'hidden') continue;
      if (el.closest('.map')) continue;
      if (r.right > vw + 1 || r.left < -1) out.push(`fora da tela: ${el.className || el.tagName} "${el.textContent.trim().slice(0, 30)}"`);
      const cs = getComputedStyle(el);
      if (el.scrollWidth > el.clientWidth + 1 && cs.textOverflow !== 'ellipsis' && cs.overflow !== 'visible') out.push(`texto cortado: ${el.className} "${el.textContent.trim().slice(0, 30)}"`);
    }
    for (const b of document.querySelectorAll('button:not([hidden])')) {
      const r = b.getBoundingClientRect();
      if (r.width && r.height && b.offsetParent && (r.height < 43.5 || r.width < 43.5) && !b.closest('.map')) out.push(`alvo pequeno ${Math.round(r.width)}x${Math.round(r.height)}: ${b.className} "${b.textContent.trim().slice(0, 20)}"`);
    }
    return out;
  });
  for (const p of problems) console.log(`  [${name}] ${p}`);
  check(problems.length === 0, `${name}: sem textos cortados/alvos pequenos`);
}

const st = (page) => page.evaluate(() => window.__app.state);
const sess = (page, code) => page.evaluate(code);
async function waitFor(page, fn, arg, timeout = 15000) {
  try {
    await page.waitForFunction(fn, arg, { timeout });
  } catch (e) {
    const info = await page.evaluate(() => { const s = window.__app.state; return s && { turn: s.turn, cur: s.players[s.turn.idx].id, screen: window.__app.screen, log: s.log.slice(-4) }; }).catch(() => null);
    throw new Error(`espera falhou (${String(fn).slice(0, 90)}): ${JSON.stringify(info)}`);
  }
}
async function tapTerr(page, id) {
  // o toque no mapa é responsabilidade do map.js; aqui só disparamos o clique do stub
  await page.evaluate((t) => document.querySelector(`[data-terr="${t}"]`).dispatchEvent(new MouseEvent('click', { bubbles: true })), id);
}

async function myTurn(page, phase) {
  await waitFor(page, (ph) => {
    const s = window.__app.state; const ss = window.__app.session;
    if (!s) return false;
    const cur = s.players[s.turn.idx];
    const me = ss.me ?? ss.viewer;
    return cur.id === me && (!ph || s.turn.phase === ph);
  }, phase, 30000);
}

async function hostFlow(browser, base, dev, tag) {
  console.log(`\n== ${tag}: anfitrião`);
  const { ctx, page } = await newPage(browser, base, dev, { safe: tag === 'iphone' });
  await page.goto(`${base}/tests/ui-preview.html`);
  await page.waitForSelector('.screen-home');
  await page.evaluate(() => { window.__STUB_DELAY = 120; });
  await shot(page, `${tag}-01-inicio`);

  // nome obrigatório
  await page.click('#btn-create');
  check(await page.locator('#home-name.is-invalid').count() === 1, 'pede nome antes de criar sala');
  await page.fill('#home-name', 'Marina');
  await page.click('#btn-create');
  await page.waitForSelector('.screen-lobby');
  await page.waitForSelector('.lobby-players li:nth-child(2)');
  await shot(page, `${tag}-02-sala-anfitriao`);
  await page.click('#btn-add-bot');
  await page.click('.segmented .seg:nth-child(2)');
  check((await sess(page, () => window.__app.session.lobby.mode)) === 'dominacao', 'host troca modo');
  await page.click('.segmented .seg:nth-child(1)');
  check((await page.locator('.lobby-players li').count()) === 3, 'bot adicionado');
  await shot(page, `${tag}-03-sala-com-bot`);
  check(await page.evaluate(() => localStorage.getItem('conquista.nome')) === 'Marina', 'nome lembrado no localStorage');

  await page.click('#btn-start');
  await page.waitForSelector('.screen-game');
  await myTurn(page, 'setup');
  await shot(page, `${tag}-04-distribuicao`);
  let s = await st(page);
  const mine = Object.keys(s.owner).filter((t) => s.owner[t] === 'p1');
  const before = s.turn.toPlace;
  await tapTerr(page, mine[0]);
  await waitFor(page, (n) => window.__app.state.turn.toPlace === n - 1, before);
  check(true, 'toque soma +1');
  await page.waitForSelector('#last-terr');
  await shot(page, `${tag}-05-distribuicao-ultimo`);
  await page.click('#btn-plus5');
  await waitFor(page, (n) => window.__app.state.turn.toPlace === n - 6 || window.__app.state.turn.phase !== 'setup', before);
  await page.click('#btn-all');

  // espera o reforço da rodada 1
  await myTurn(page, 'reinforce');
  await page.waitForSelector('#reinf-detail');
  await shot(page, `${tag}-06-reforco`);
  s = await st(page);
  const m2 = Object.keys(s.owner).filter((t) => s.owner[t] === 'p1');
  await tapTerr(page, m2[0]);
  await page.waitForSelector('#btn-all');
  await page.click('#btn-all');
  // rodada 1 não tem ataque: o reforço leva direto ao movimento
  await myTurn(page, 'move');
  check((await st(page)).turn.round === 1, 'rodada 1: reforço vai direto ao movimento');
  check(await page.locator('#btn-attack, #btn-end-attack').count() === 0, 'rodada 1 sem botões de ataque');
  await page.click('#btn-end-turn');
  await waitFor(page, () => window.__app.state.players[window.__app.state.turn.idx].id !== 'p1');
  // toque no mar fora da vez: nenhum aviso "null · 0 exércitos"
  await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
  await page.evaluate(() => document.querySelector('.stub-map').dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await page.waitForTimeout(150);
  check(await page.locator('.toast').count() === 0, 'toque no mar não gera aviso');

  // rodada 2: reforço com toques rápidos (mais toques do que exércitos) e depois ataque
  await myTurn(page, 'reinforce');
  s = await st(page);
  check(s.turn.round === 2, 'rodada 2 começa no reforço');
  const m3 = Object.keys(s.owner).filter((t) => s.owner[t] === 'p1');
  await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
  await page.evaluate(({ t, n }) => {
    const el = document.querySelector(`[data-terr="${t}"]`);
    for (let i = 0; i < n; i++) el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  }, { t: m3[0], n: s.turn.toPlace + 4 });
  await myTurn(page, 'attack');
  await page.waitForTimeout(200);
  check(await page.locator('.toast-error').count() === 0, 'toques rápidos no reforço não geram rajada de erros');
  await shot(page, `${tag}-07-ataque-origem`);

  // prepara um ataque garantido para ver ocupação
  const pair = await page.evaluate(() => {
    const ss = window.__app.session;
    let found = null;
    ss.__patch((f) => {
      const mineT = Object.keys(f.owner).filter((t) => f.owner[t] === 'p1');
      for (const t of mineT) {
        const data = window.__TERR || null;
        void data;
      }
    });
    return found;
  });
  void pair;
  const plan = await page.evaluate(async () => {
    const D = await import('../js/map-data.js');
    const ss = window.__app.session;
    const f = ss.__full();
    for (const t of D.TERRITORIES) {
      if (f.owner[t.id] !== 'p1') continue;
      const enemy = t.adj.find((n) => f.owner[n] !== 'p1');
      if (enemy) return { from: t.id, to: enemy };
    }
    return null;
  });
  await page.evaluate(({ from, to }) => window.__app.session.__patch((f) => { f.armies[from] = 9; f.armies[to] = 3; }), plan);
  await tapTerr(page, plan.from);
  await page.waitForSelector('.route');
  await page.evaluate(() => document.querySelector('.stub-map').dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await waitFor(page, () => !window.__app.selection.from);
  check(await page.locator('.toast').count() === 0, 'toque no mar só limpa a seleção');
  await tapTerr(page, plan.from);
  await page.waitForSelector('.route');
  await shot(page, `${tag}-08-ataque-alvos`);
  await tapTerr(page, plan.to);
  await page.waitForSelector('#btn-attack');
  await shot(page, `${tag}-09-ataque-pronto`);
  await page.click('#btn-attack');
  await page.waitForSelector('#roll');
  await shot(page, `${tag}-10-dados`);
  // garante conquista
  await page.evaluate(({ to }) => window.__app.session.__patch((f) => { if (f.owner[to] !== 'p1') f.armies[to] = 1; }), plan);
  const phaseNow = (await st(page)).turn.phase;
  if (phaseNow === 'attack') {
    if (await page.locator('#btn-blitz').count()) await page.click('#btn-blitz');
    else { await tapTerr(page, plan.from); await tapTerr(page, plan.to); await page.click('#btn-blitz'); }
  }
  await waitFor(page, () => window.__app.state.turn.phase === 'occupy');
  await page.waitForSelector('#btn-occupy');
  await shot(page, `${tag}-11-ocupar`);
  await page.click('#btn-occupy');
  await waitFor(page, () => window.__app.state.turn.phase === 'attack');
  await page.click('#btn-end-attack');
  await waitFor(page, () => window.__app.state.turn.phase === 'move');
  await shot(page, `${tag}-12-movimento`);
  s = await st(page);
  const mv = await page.evaluate(async () => {
    const D = await import('../js/map-data.js');
    const f = window.__app.state;
    for (const t of D.TERRITORIES) {
      if (f.owner[t.id] !== 'p1' || f.armies[t.id] < 2) continue;
      const to = t.adj.find((n) => f.owner[n] === 'p1');
      if (to) return { from: t.id, to };
    }
    return null;
  });
  if (mv) {
    await tapTerr(page, mv.from);
    await tapTerr(page, mv.to);
    await page.waitForSelector('#btn-move');
    await shot(page, `${tag}-13-mover-slider`);
    await page.click('#btn-move');
  } else {
    await page.click('#btn-end-turn');
  }
  await waitFor(page, () => window.__app.state.players[window.__app.state.turn.idx].id !== 'p1');
  await page.waitForSelector('.panel-wait');
  await shot(page, `${tag}-14-vez-do-outro`);

  // cartas, objetivo, histórico, menu
  await page.evaluate(() => window.__STUB_DELAY = 100000);
  await page.evaluate(() => window.__app.session.__patch((f) => { f.players[0].cards = ['sol', 'sol', 'onda', 'montanha', 'sol']; }));
  await page.waitForSelector('#btn-cards .badge:text("5")');
  await page.click('#btn-cards');
  await page.waitForSelector('.sheet-cards');
  await page.click('.game-card:nth-child(1)');
  await page.click('.game-card:nth-child(2)');
  await page.click('.game-card:nth-child(5)');
  await shot(page, `${tag}-15-cartas`);
  await page.keyboard.press('Escape');
  await page.click('#btn-mission');
  await page.waitForSelector('#mission-text');
  await shot(page, `${tag}-16-objetivo`);
  await page.keyboard.press('Escape');
  await page.click('#btn-log');
  await page.waitForSelector('.sheet-log');
  await shot(page, `${tag}-17-historico`);
  await page.keyboard.press('Escape');
  await page.click('#btn-menu');
  await page.waitForSelector('.sheet-menu');
  await shot(page, `${tag}-18-menu`);
  await page.keyboard.press('Escape');

  // troca obrigatória na minha vez
  await page.evaluate(() => window.__app.session.__patch((f) => { f.turn.idx = 0; f.turn.phase = 'reinforce'; f.turn.toPlace = 5; f.turn.round = 2; }));
  await page.waitForSelector('#must-trade');
  await page.waitForSelector('.sheet-cards');
  await page.keyboard.press('Escape');
  await shot(page, `${tag}-19-troca-obrigatoria`);
  await page.click('#btn-panel-cards');
  await page.click('.game-card:nth-child(1)');
  await page.click('.game-card:nth-child(2)');
  await page.click('.game-card:nth-child(5)');
  await page.click('#btn-trade');
  await waitFor(page, () => window.__app.state.players[0].cards.length === 2);
  check(true, 'troca de cartas enviada');
  await page.waitForSelector('.calc-item:has-text("da troca")');

  // erro da sessão e status
  await page.evaluate(() => { window.__app.session.__emit('error', 'Esse território não é seu.'); window.__app.session.__emit('status', 'reconectando'); });
  await page.waitForSelector('.toast-error');
  await shot(page, `${tag}-20-erro-reconectando`);
  await page.evaluate(() => window.__app.session.__emit('status', 'online'));

  // fim de jogo
  await page.evaluate(() => window.__app.session.__patch((f) => { f.turn.phase = 'over'; f.winner = 'p1'; }));
  await page.waitForSelector('.screen-over');
  await shot(page, `${tag}-21-fim`);
  await page.click('#btn-again');
  await page.waitForSelector('.screen-game');
  check(true, 'jogar de novo recomeça');
  await ctx.close();
}

async function guestFlow(browser, base, dev, tag) {
  console.log(`\n== ${tag}: convidado`);
  const { ctx, page } = await newPage(browser, base, dev, { safe: tag === 'iphone' });
  await page.goto(`${base}/tests/ui-preview.html#sala-abcde`);
  await page.waitForSelector('#join-code');
  check((await page.inputValue('#join-code')) === 'ABCDE', 'link #sala-CODE preenche o código');
  await shot(page, `${tag}-30-entrar`);
  await page.fill('#join-code', 'ZZZZZ');
  await page.fill('#join-name', 'Caio');
  await page.click('#btn-join-submit');
  await page.waitForSelector('.field-hint.is-error');
  await shot(page, `${tag}-31-entrar-erro`);
  await page.fill('#join-code', 'ABCDE');
  await page.click('#btn-join-submit');
  await page.waitForSelector('.screen-lobby');
  await shot(page, `${tag}-32-sala-convidado`);
  check(await page.locator('#btn-start').count() === 0, 'convidado não vê Começar');
  await page.evaluate(() => window.__app.session.__emit('status', 'offline'));
  await page.waitForSelector('#btn-reconnect-lobby:visible');
  await page.click('#btn-reconnect-lobby');
  await page.waitForSelector('#btn-reconnect-lobby', { state: 'hidden' });
  check((await page.evaluate(() => window.__app.session.__reconnects)) === 1, 'Reconectar na sala de espera');
  await page.evaluate(() => { window.__app.session.__reconnects = 0; });
  await page.evaluate(() => { window.__STUB_DELAY = 60; window.__app.session.__start(); });
  await page.waitForSelector('.screen-game');
  await page.waitForSelector('.panel-wait, .panel-place');
  await shot(page, `${tag}-33-jogo-convidado`);
  // sem conexão por muito tempo: aparece o botão Reconectar no HUD
  check(await page.locator('#btn-reconnect:visible').count() === 0, 'sem botão Reconectar quando conectado');
  await page.evaluate(() => window.__app.session.__emit('status', 'offline'));
  await page.waitForSelector('#btn-reconnect:visible');
  await shot(page, `${tag}-34-sem-conexao`);
  await page.click('#btn-reconnect');
  await page.waitForSelector('#btn-reconnect', { state: 'hidden' });
  check((await page.evaluate(() => window.__app.session.__reconnects)) === 1, 'Reconectar chama session.reconnect()');
  // removido pelo anfitrião / sala fechada: volta ao início com aviso
  await page.evaluate(() => window.__app.session.__emit('kicked', { msg: 'O anfitrião fechou a sala.', reason: 'closed' }));
  await page.waitForSelector('.screen-home');
  await page.waitForSelector('.toast:has-text("O anfitrião fechou a sala.")');
  check(true, 'sala fechada leva o convidado ao início');
  await ctx.close();
}

async function localFlow(browser, base, dev, tag) {
  console.log(`\n== ${tag}: mesmo aparelho`);
  const { ctx, page } = await newPage(browser, base, dev, { safe: tag === 'iphone' });
  await page.goto(`${base}/tests/ui-preview.html`);
  await page.waitForSelector('.screen-home');
  await page.click('#btn-local');
  await page.waitForSelector('.players-edit');
  const inputs = page.locator('.players-edit input');
  await inputs.nth(0).fill('Lia');
  await inputs.nth(1).fill('Rafael');
  await page.click('#btn-add-person');
  await page.locator('.players-edit input').nth(2).fill('Tomás');
  await page.click('.stepper .stepper-btn:last-child');
  await shot(page, `${tag}-40-local-config`);
  await page.click('#btn-local-start');
  await page.waitForSelector('#btn-handoff');
  check(await page.locator('#btn-mission:visible').count() === 0, 'objetivo escondido antes da passagem');
  await shot(page, `${tag}-41-passe-o-aparelho`);
  await page.click('#btn-handoff');
  await page.waitForSelector('.panel-place');
  check(await page.locator('#btn-mission:visible').count() === 1, 'objetivo aparece depois da passagem');
  await shot(page, `${tag}-42-local-vez`);
  // completa a distribuição do primeiro e verifica a passagem seguinte
  const s = await st(page);
  const cur = s.players[s.turn.idx].id;
  const t = Object.keys(s.owner).find((k) => s.owner[k] === cur);
  await tapTerr(page, t);
  await page.click('#btn-all');
  await page.waitForSelector('#btn-handoff');
  check((await page.textContent('.handoff-name')) === 'Rafael', 'passagem para o próximo humano');
  await ctx.close();

  console.log(`\n== ${tag}: contra o computador`);
  const b = await newPage(browser, base, dev, { safe: tag === 'iphone' });
  await b.page.goto(`${base}/tests/ui-preview.html`);
  await b.page.fill('#home-name', 'Marina');
  await b.page.click('#btn-bots');
  await b.page.waitForSelector('.players-edit');
  await shot(b.page, `${tag}-43-bots-config`);
  await b.page.click('#btn-local-start');
  await b.page.waitForSelector('.panel-place');
  check(await b.page.locator('#btn-handoff').count() === 0, 'sem passagem com 1 humano');
  await b.ctx.close();
}

async function landscape(browser, base) {
  console.log('\n== iphone paisagem');
  const dev = { ...devices['iPhone 13 landscape'] };
  const { ctx, page } = await newPage(browser, base, dev, { safe: false });
  await page.goto(`${base}/tests/ui-preview.html`);
  await page.fill('#home-name', 'Marina');
  await page.click('#btn-bots');
  await page.click('#btn-local-start');
  await page.waitForSelector('.panel-place');
  await shot(page, 'paisagem-01-jogo');
  await ctx.close();
}

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const iphone = { ...devices['iPhone 13'] };
  const ipad = { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true, userAgent: devices['iPad (gen 7)'].userAgent };
  try {
    await hostFlow(browser, base, iphone, 'iphone');
    await guestFlow(browser, base, iphone, 'iphone');
    await localFlow(browser, base, iphone, 'iphone');
    await hostFlow(browser, base, ipad, 'ipad');
    await localFlow(browser, base, ipad, 'ipad');
    await landscape(browser, base);
  } catch (e) {
    console.error('ERRO NO FLUXO:', e.message);
    if (lastPage) await lastPage.screenshot({ path: path.join(SHOTS, 'falha.png') }).catch(() => {});
    checks.push([false, e.message.split('\n')[0]]);
  } finally {
    await browser.close();
    srv.close();
  }
  for (const e of errors) console.log('  ', e);
  const failed = checks.filter((c) => !c[0]);
  console.log(`\n${checks.length - failed.length}/${checks.length} verificações ok; ${errors.length} erros de página`);
  process.exit(failed.length || errors.length ? 1 : 0);
})();
