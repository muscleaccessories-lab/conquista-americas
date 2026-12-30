// Teste de ponta a ponta da UI: regras reais, com rede e mapa falsos (tests/ui-stubs).
// Uso: node tests/ui-e2e.cjs        (screenshots em tests/ui-shots/)
//      SO=paisagem,convidado node tests/ui-e2e.cjs   roda só os fluxos com esses nomes
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const { serve } = require('./serve.cjs');

const SHOTS = path.join(__dirname, 'ui-shots');
fs.mkdirSync(SHOTS, { recursive: true });

const errors = [];
let lastPage = null;
const checks = [];
function check(cond, msg) { checks.push([!!cond, msg]); if (!cond) console.log('  FALHOU:', msg); }

const SAFE = ':root{--sat:47px !important;--sab:34px !important}';

async function confirmPass(page) {
  await page.waitForSelector('.sheet-pass');
  await page.waitForTimeout(450); // o botão ignora o toque que vem junto com a abertura
  await page.click('#btn-confirm');
}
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
  await page.click('.segmented .seg:has-text("Domina")');
  check((await sess(page, () => window.__app.session.lobby.mode)) === 'dominacao', 'host troca modo');
  await page.click('.segmented .seg:has-text("Objetivos")');
  check((await page.locator('.lobby-players li').count()) === 3, 'bot adicionado');
  await shot(page, `${tag}-03-sala-com-bot`);
  check(await page.evaluate(() => localStorage.getItem('conquista.nome')) === 'Marina', 'nome lembrado no localStorage');

  // mapa e tempo por turno, escolhidos pelo anfitrião
  check(await page.locator('#map-picker [role="radio"]').count() === 4, 'quatro mapas na sala');
  await page.click('#map-picker [data-map="brasil"]');
  await waitFor(page, () => window.__app.session.lobby.mapId === 'brasil');
  check(await page.locator('#map-picker [data-map="brasil"][aria-checked="true"]').count() === 1, 'mapa escolhido marcado');
  await page.click('#map-picker [data-map="americas"]');
  await page.click('.segmented .seg:has-text("90 s")');
  check((await sess(page, () => window.__app.session.lobby.turnLimit)) === 90, 'anfitrião escolhe o tempo por turno');
  await page.click('#btn-rules');
  await page.waitForSelector('.sheet-rules');
  await shot(page, `${tag}-03b-regras`);
  await page.keyboard.press('Escape');

  await page.click('#btn-start');
  await page.waitForSelector('.screen-game');
  await myTurn(page, 'reinforce');
  check(await page.locator('#clock:visible').count() === 1 && /^1:[23]\d$/.test((await page.textContent('#clock')).trim()), 'relógio do turno à vista');
  check(await page.locator('#score li').count() === 3, 'placar com os três jogadores');
  await shot(page, `${tag}-04-rodada-1`);
  let s = await st(page);
  const mine = Object.keys(s.owner).filter((t) => s.owner[t] === 'p1');
  check(s.turn.round === 1 && s.turn.free === Math.floor(mine.length / 2), 'rodada 1 já é de reforço (metade dos territórios)');
  const before = s.turn.toPlace;
  await tapTerr(page, mine[0]);
  await page.waitForSelector('#last-terr:not([data-empty])');
  await tapTerr(page, mine[0]);
  check((await page.textContent('#place-count')) === '2' && (await st(page)).turn.toPlace === before, 'toque no mapa só escolhe, sem colocar');
  await tapTerr(page, mine[1]);
  check((await page.textContent('#place-count')) === '1', 'outro território recomeça a escolha');
  await page.click('#btn-place-cancel');
  check(await page.locator('#btn-place[disabled]').count() === 1 && (await st(page)).turn.toPlace === before, 'Cancelar desfaz a escolha');
  await tapTerr(page, mine[0]);
  await page.click('#btn-place-more');
  await page.click('#btn-place-less');
  await page.dblclick('#btn-place');
  await waitFor(page, (n) => window.__app.state.turn.toPlace === n - 1, before);
  check((await st(page)).armies[mine[0]] === 2, 'Colocar confirma, uma vez só');
  await tapTerr(page, mine[0]);
  await page.waitForSelector('#last-terr:not([data-empty])');
  await shot(page, `${tag}-05-ultimo-territorio`);
  check(new RegExp(`^Neste turno: ${mine.length} territórios ÷ 2 = ${Math.floor(mine.length / 2)}`).test(await page.textContent('#reinf-calc')), 'conta das tropas à vista');
  if (await page.locator('#btn-all:not([disabled])').count()) await page.click('#btn-all');
  await page.click('#btn-place');
  await page.waitForSelector('.sheet-pass');
  await shot(page, `${tag}-05b-confirmar-passar`);
  await page.click('#btn-cancel');
  check((await st(page)).turn.toPlace > 0 && (await st(page)).players[(await st(page)).turn.idx].id === 'p1', 'rodada 1: Voltar não passa a vez');
  await page.click('#btn-place');
  await confirmPass(page);
  // rodada 1: sem ataque nem movimento, a vez passa sozinha
  await waitFor(page, () => window.__app.state.players[window.__app.state.turn.idx].id !== 'p1');
  check(await page.locator('#btn-attack, #btn-end-attack, #btn-end-turn').count() === 0, 'rodada 1: a vez passa sem ataque nem movimento');
  // toque no mar fora da vez: nenhum aviso "null · 0 exércitos"
  await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
  await page.evaluate(() => document.querySelector('.stub-map').dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await page.waitForTimeout(150);
  check(await page.locator('.toast:has-text("null")').count() === 0, 'toque no mar não gera aviso');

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
  check((await st(page)).turn.toPlace === s.turn.toPlace && (await page.textContent('#place-count')) === String(s.turn.toPlace), 'toques a mais param no que resta, sem colocar nada');
  await page.click('#btn-place');
  await myTurn(page, 'attack');
  await page.waitForTimeout(200);
  check(await page.locator('.toast-error').count() === 0, 'toques rápidos no reforço não geram rajada de erros');
  await shot(page, `${tag}-07-ataque-origem`);

  // prepara um ataque para ver os dados e a ocupação
  const plan = await page.evaluate(async () => {
    const { getMap } = await import('../js/maps/index.js');
    const f = window.__app.session.__full();
    for (const t of getMap(f.mapId).data.TERRITORIES) {
      if (f.owner[t.id] !== 'p1') continue;
      const enemy = t.adj.find((n) => f.owner[n] !== 'p1');
      if (enemy) return { from: t.id, to: enemy };
    }
    return null;
  });
  await page.evaluate(({ from, to }) => window.__app.session.__patch((f) => { f.armies[from] = 9; f.armies[to] = 40; }), plan);
  await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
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
  check(/^<1%/.test((await page.textContent('#odds')).trim()), 'chance 9 contra 40 aparece como <1%');
  check(await page.locator('#roll[data-state="ready"] .die3').count() === 6, 'mesa pronta com 3 dados de cada lado');
  await shot(page, `${tag}-09-ataque-pronto`);
  await page.click('#btn-attack');
  await page.waitForSelector('#roll[data-state="rolling"]');
  await page.waitForTimeout(260);
  await page.screenshot({ path: path.join(SHOTS, `${tag}-10a-dados-rolando.png`) });
  await page.waitForSelector('#roll[data-state="done"]');
  s = await st(page);
  check(s.turn.lastRoll.a.length === 3 && s.turn.lastRoll.d.length === 3, 'ataque e defesa rolam 3 dados');
  await shot(page, `${tag}-10b-dados-resultado`);
  // tocar pula a animação
  await waitFor(page, () => window.__app.selection.to || true);
  if (await page.locator('#btn-attack').count() === 0) { await tapTerr(page, plan.from); await tapTerr(page, plan.to); }
  const t0 = Date.now();
  await page.click('#btn-attack');
  await page.waitForSelector('#roll[data-state="rolling"]');
  await page.evaluate(() => document.body.click());
  await page.waitForSelector('#roll[data-state="done"]');
  check(Date.now() - t0 < 600, `tocar pula a animação (${Date.now() - t0} ms)`);
  // garante conquista com 3 dados
  await page.evaluate(({ from, to }) => window.__app.session.__patch((f) => { f.armies[from] = 60; f.armies[to] = 1; }), plan);
  await page.waitForTimeout(150);
  if (await page.locator('#btn-blitz').count() === 0) { await tapTerr(page, plan.from); await tapTerr(page, plan.to); }
  await page.click('#btn-blitz');
  await waitFor(page, () => window.__app.state.turn.phase === 'occupy');
  await page.waitForSelector('#btn-occupy-3');
  check(await page.locator('[id^="btn-occupy-"]').count() === 3, 'ocupação oferece 1, 2 ou 3');
  await shot(page, `${tag}-11-ocupar`);
  await page.click('#btn-occupy-2');
  await waitFor(page, () => window.__app.state.turn.phase === 'attack');
  check((await st(page)).armies[plan.to] === 2, 'entraram 2 exércitos');
  await page.click('#btn-end-attack');
  await waitFor(page, () => window.__app.state.turn.phase === 'move');
  await shot(page, `${tag}-12-movimento`);
  // dois movimentos no mesmo turno, do mesmo lugar para o vizinho recém-conquistado
  for (const n of [1, 2]) {
    if (await page.evaluate(() => !window.__app.selection.from)) await tapTerr(page, plan.from);
    await tapTerr(page, plan.to);
    await page.waitForSelector('#btn-move');
    if (n === 1) await shot(page, `${tag}-13-mover-slider`);
    await page.fill('#slider', '3');
    await page.click('#btn-move');
    await waitFor(page, ({ to, n: k }) => window.__app.state.armies[to] === 2 + 3 * k, { to: plan.to, n });
  }
  s = await st(page);
  check(s.turn.phase === 'move' && s.turn.arrived[plan.to] === 6, 'vários movimentos; quem chegou fica marcado');
  await shot(page, `${tag}-13b-depois-de-mover`);
  await page.click('#btn-end-turn');
  await page.waitForSelector('.sheet-pass');
  await page.click('#btn-confirm', { delay: 0 }); // junto com a abertura: ignorado
  check((await st(page)).turn.phase === 'move' && await page.locator('.sheet-pass').count() === 1, 'toque colado na abertura não confirma');
  await page.click('#btn-cancel');
  check((await st(page)).turn.phase === 'move', 'Voltar mantém a vez');
  await page.click('#btn-end-turn');
  await confirmPass(page);
  await waitFor(page, () => window.__app.state.players[window.__app.state.turn.idx].id !== 'p1');
  check((await st(page)).players[0].cards.length === 1, 'conquistou: ganhou uma carta');
  await page.waitForSelector('.panel-wait');
  await shot(page, `${tag}-14-vez-do-outro`);

  // cartas (território, símbolo, coringa), objetivo, histórico, menu
  await page.evaluate(() => { window.__STUB_DELAY = 100000; });
  await page.evaluate(() => window.__app.session.__patch((f) => {
    const own = Object.keys(f.owner).filter((t) => f.owner[t] === 'p1');
    f.players[0].cards = [
      { terr: own[0], sym: 'sol' }, { terr: 'pequenas-antilhas', sym: 'sol' }, { terr: null, sym: 'coringa' },
      { terr: own[1], sym: 'montanha' }, { terr: 'noroeste-canada', sym: 'onda' },
    ];
  }));
  await page.waitForSelector('#btn-cards .badge:text("5")');
  await page.click('#btn-cards');
  await page.waitForSelector('.sheet-cards');
  check(await page.locator('.game-card').count() === 5, 'cinco cartas na mão');
  check(await page.locator('.game-card:has-text("Noroeste do Canadá")').count() === 1 && await page.locator('.game-card:has-text("Coringa")').count() === 1, 'carta mostra o território e o coringa');
  await shot(page, `${tag}-15-cartas`);
  await page.keyboard.press('Escape');
  await page.click('#btn-mission');
  await page.waitForSelector('#mission-text');
  await shot(page, `${tag}-16-objetivo`);
  await page.keyboard.press('Escape');
  await page.click('#btn-log');
  await page.waitForSelector('.sheet-talk');
  await shot(page, `${tag}-17-historico`);
  await page.keyboard.press('Escape');
  await page.click('#btn-menu');
  await page.waitForSelector('.sheet-menu');
  await page.click('#menu-sound');
  check(await page.locator('#menu-sound[aria-checked="false"]').count() === 1 && await page.evaluate(() => localStorage.getItem('conquista.som')) === '0', 'som desliga e a escolha fica salva');
  await page.click('.sheet-menu .seg:has-text("Rápida")');
  check(await page.evaluate(() => window.__app.session.__fast) === true, 'velocidade rápida vale para os bots');
  await shot(page, `${tag}-18-menu`);
  await page.keyboard.press('Escape');

  // reforço com bônus preso à região e troca obrigatória
  await page.evaluate(() => window.__app.session.__patch((f) => {
    for (const t of ['venezuela', 'guianas', 'colombia', 'equador', 'peru', 'bolivia']) f.owner[t] = 'p1';
    Object.assign(f.turn, { idx: 0, phase: 'reinforce', round: 4, free: 0, regional: { andino: 3 }, toPlace: 3 });
  }));
  await page.waitForSelector('#must-trade');
  await page.waitForSelector('.sheet-cards');
  await page.keyboard.press('Escape');
  await shot(page, `${tag}-19-troca-obrigatoria`);
  await page.click('#btn-panel-cards');
  await page.waitForSelector('#btn-trade:not([disabled])');
  check(await page.locator('.game-card[aria-pressed="true"]').count() === 3, 'melhor troca já vem marcada');
  await page.click('#btn-trade');
  await waitFor(page, () => window.__app.state.players[0].cards.length === 2);
  s = await st(page);
  check(s.turn.free >= 4 && s.trades >= 1, 'exércitos da troca são livres');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#reinf-detail');
  check(/3 só em/.test(await page.textContent('#reinf-detail')), 'painel separa o que é livre do que é da região');
  await shot(page, `${tag}-19b-livre-e-regional`);

  // erro da sessão e status
  await page.evaluate(() => { window.__app.session.__emit('error', 'Esse território não é seu.'); window.__app.session.__emit('status', 'reconectando'); });
  await page.waitForSelector('.toast-error');
  await shot(page, `${tag}-20-erro-reconectando`);
  await page.evaluate(() => window.__app.session.__emit('status', 'online'));

  // tempo esgotado: todos são avisados
  await page.evaluate(() => window.__app.session.__push([{ type: 'timeout', who: 'p2' }]));
  await page.waitForSelector('.toast:has-text("acabou")');
  check(true, 'aviso de tempo esgotado');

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
  check((await page.evaluate(() => window.__app.session.__began)) === 1, 'o relógio só começa depois da passagem');
  // o primeiro coloca tudo e a vez passa ao próximo
  const s = await st(page);
  const cur = s.players[s.turn.idx].id;
  const t = Object.keys(s.owner).find((k) => s.owner[k] === cur);
  await tapTerr(page, t);
  await page.waitForSelector('#btn-place:not([disabled])');
  if (await page.locator('#btn-all:not([disabled])').count()) await page.click('#btn-all');
  await page.click('#btn-place');
  await confirmPass(page);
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
  // ataque na paisagem: mesa de dados e botões cabem
  const plan = await page.evaluate(async () => {
    const { getMap } = await import('../js/maps/index.js');
    const f = window.__app.session.__full();
    const t = getMap(f.mapId).data.TERRITORIES.find((x) => f.owner[x.id] === 'p1' && x.adj.some((n) => f.owner[n] !== 'p1'));
    const to = t.adj.find((n) => f.owner[n] !== 'p1');
    window.__app.session.__patch((g) => { Object.assign(g.turn, { round: 2, phase: 'attack', free: 0, regional: {}, toPlace: 0 }); g.armies[t.id] = 9; g.armies[to] = 9; });
    return { from: t.id, to };
  });
  await tapTerr(page, plan.from);
  await tapTerr(page, plan.to);
  await page.waitForSelector('#btn-attack');
  await shot(page, 'paisagem-02-ataque');
  const box = await page.locator('#btn-attack').boundingBox();
  check(box.y + box.height <= 390, 'paisagem: Atacar dentro da tela');
  await ctx.close();
}

// Dois ou mais toques no mesmo ponto da tela, como um dedo apressado (sem esperar o botão mudar).
async function mash(page, sel, times, gap) {
  const b = await page.locator(sel).boundingBox();
  for (let i = 0; i < times; i++) {
    if (i) await page.waitForTimeout(gap);
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  }
}
const phase = (page) => page.evaluate(() => { const s = window.__app.state; return `${s.players[s.turn.idx].id}:${s.turn.phase}`; });
const patch = (page, o) => page.evaluate((x) => window.__app.session.__patch((f) => {
  Object.assign(f.owner, x.owner || {}); Object.assign(f.armies, x.armies || {}); Object.assign(f.turn, x.turn || {});
}), o);

async function doubleTap(browser, base, dev, tag) {
  console.log(`\n== ${tag}: toque duplo e foco`);
  const { ctx, page } = await newPage(browser, base, dev);
  await page.goto(`${base}/tests/ui-preview.html`);
  await page.fill('#home-name', 'Marina');
  await page.click('#btn-bots');
  await page.click('#btn-local-start');
  await page.waitForSelector('.panel-place');
  await page.evaluate(() => { window.__STUB_DELAY = 1e6; });
  const attack = { round: 2, phase: 'attack', free: 0, regional: {}, toPlace: 0, pending: null, idx: 0 };
  await patch(page, { owner: { colombia: 'p1', venezuela: 'p2', peru: 'p1', equador: 'p2' }, armies: { colombia: 40, venezuela: 1, peru: 5 }, turn: attack });

  // Atacar repetido: conquista e o toque seguinte cai onde nasce o "1"
  await tapTerr(page, 'colombia');
  await tapTerr(page, 'venezuela');
  await page.waitForSelector('#btn-attack');
  for (let i = 0; i < 40 && (await phase(page)) === 'p1:attack'; i++) {
    if (await page.locator('#btn-attack').count()) await mash(page, '#btn-attack', 1); else break;
    await page.waitForTimeout(120);
  }
  await waitFor(page, () => window.__app.state.turn.phase === 'occupy');
  await page.waitForSelector('#btn-occupy-1');
  await page.evaluate(() => window.__app.session.__patch(() => {}));
  check(await page.locator('#btn-occupy-1[aria-disabled="true"], #btn-occupy-1').count() === 1, 'ocupação aberta');
  await patch(page, { owner: { venezuela: 'p2' }, armies: { colombia: 40, venezuela: 1 }, turn: attack });
  if (!(await page.locator('#btn-attack').count())) { await page.evaluate(() => window.__app.selection.from) || await tapTerr(page, 'colombia'); await tapTerr(page, 'venezuela'); }
  await page.waitForSelector('#btn-attack');
  // conquista de uma vez, com três toques seguidos no botão que some
  const at = await page.locator('#btn-attack').boundingBox();
  const spot = [at.x + at.width / 2, at.y + at.height / 2];
  await page.click('#btn-blitz');
  await page.waitForSelector('#btn-occupy-1');
  for (const wait of [30, 180, 180]) { await page.waitForTimeout(wait); await page.mouse.click(...spot); }
  await page.waitForTimeout(50);
  check((await phase(page)) === 'p1:occupy', 'Atacar repetido não escolhe a ocupação');
  await page.click('#btn-occupy-2');
  await waitFor(page, () => window.__app.state.turn.phase === 'attack');
  check((await st(page)).armies.venezuela === 2, 'depois da trava a escolha vale');

  // Encerrar ataques duas vezes
  await page.waitForTimeout(600);
  const endA = await page.locator('#btn-end-attack').boundingBox();
  await mash(page, '#btn-end-attack', 2, 90);
  await page.waitForTimeout(700);
  check((await phase(page)) === 'p1:move', 'Encerrar duas vezes não termina o turno');
  const overlap = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  check(!overlap(endA, await page.locator('#btn-end-turn').boundingBox()), 'Encerrar turno longe de Encerrar ataques');
  await shot(page, `${tag}-50-movimento`);

  // Mover duas vezes
  await tapTerr(page, 'colombia');
  await tapTerr(page, 'peru');
  await page.waitForSelector('#btn-move:not([disabled])');
  await page.waitForTimeout(600);
  await shot(page, `${tag}-51-mover`);
  const mv = await page.locator('#btn-move').boundingBox();
  await mash(page, '#btn-move', 3, 100);
  await page.waitForTimeout(100);
  check((await phase(page)) === 'p1:move' && (await st(page)).turn.arrived.peru > 0, 'Mover repetido move uma vez e não termina o turno');
  check(!overlap(mv, await page.locator('#btn-end-turn').boundingBox()), 'Encerrar turno longe de Mover');

  // Atacar sem trava: três toques, três rolagens
  await patch(page, { armies: { colombia: 40, equador: 30 }, turn: { ...attack, arrived: {} } });
  await page.waitForTimeout(100);
  await tapTerr(page, 'colombia');
  await tapTerr(page, 'equador');
  await page.waitForSelector('#btn-attack');
  const rolls = () => page.evaluate(() => { const f = window.__app.session.__full(); return f.armies.colombia + f.armies.equador; });
  const sum = await rolls();
  await mash(page, '#btn-attack', 3, 110);
  check(sum - (await rolls()) === 9, 'três toques em Atacar valem três ataques');
  await page.waitForTimeout(900);

  // chance pelo número de dados e foco devolvido ao botão refeito
  const odds = async () => (await page.textContent('#odds')).trim();
  const three = await odds();
  await page.click('.dice-pick .seg[data-value="1"]');
  check((await odds()) !== three, `chance muda com os dados (${three} e ${await odds()})`);
  await page.focus('.dice-pick .seg[data-value="2"]');
  await page.keyboard.press('Enter');
  check(await page.evaluate(() => document.activeElement.dataset.value) === '2', 'foco volta ao dado escolhido');
  await page.focus('#btn-attack');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#roll[data-state="done"]');
  await page.waitForTimeout(500);
  check(await page.evaluate(() => document.activeElement.id) === 'btn-attack', 'foco volta a Atacar');
  await page.focus('#btn-end-attack');
  await page.waitForTimeout(500);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(100);
  check(await page.evaluate(() => document.activeElement.id) === 'panel' && (await phase(page)) === 'p1:move', 'sem equivalente o foco fica no painel');

  // folha aberta: fundo inerte; ao fechar, o foco volta
  await page.focus('#btn-menu');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.sheet-menu');
  check(await page.evaluate(() => document.getElementById('app').inert), 'fundo inerte com a folha aberta');
  for (let i = 0; i < 12; i++) await page.keyboard.press('Tab');
  check(await page.evaluate(() => !document.getElementById('app').contains(document.activeElement)), 'Tab não alcança o fundo');
  await page.keyboard.press('Escape');
  check(await page.evaluate(() => !document.getElementById('app').inert && document.activeElement.id === 'btn-menu'), 'ao fechar o fundo volta e o foco também');

  // alvo eliminado por outro: aviso e explicação no objetivo
  await page.evaluate(() => window.__app.session.__patch((f) => { f.players.find((p) => p.id === 'p1').mission = { id: 'terr', type: 'count', count: 17, text: 'Ter 17 territórios.', lostTarget: 'Computador 2' }; }));
  await page.waitForSelector('.toast:has-text("Seu alvo, Computador 2")');
  await page.waitForTimeout(100);
  await page.evaluate(() => window.__app.session.__patch(() => {}));
  check(await page.locator('.toast:has-text("Seu alvo")').count() === 1, 'aviso do objetivo aparece uma vez');
  await page.click('#btn-mission');
  await page.waitForSelector('#mission-changed');
  await shot(page, `${tag}-52-objetivo-trocado`);
  await ctx.close();
}

async function lastHuman(browser, base, dev) {
  console.log('\n== mesmo aparelho: um humano vivo, relógio e segredo');
  const { ctx, page } = await newPage(browser, base, dev);
  await page.goto(`${base}/tests/ui-preview.html`);
  await page.click('#btn-local');
  const inputs = page.locator('.players-edit input');
  await inputs.nth(0).fill('Lia');
  await inputs.nth(1).fill('Rafael');
  await page.click('.stepper .stepper-btn:last-child');
  await page.click('.segmented .seg:has-text("60 s")');
  await page.click('#btn-local-start');
  await page.waitForSelector('#btn-handoff');
  check(await page.evaluate(() => [...document.querySelectorAll('.screen-game > *')].every((el) => el.inert === !el.classList.contains('handoff'))), 'passagem: o resto da tela fica inerte');
  await page.click('#btn-handoff');
  await page.waitForSelector('.panel-place');
  check(await page.evaluate(() => [...document.querySelectorAll('.screen-game > *')].every((el) => !el.inert)), 'depois da passagem tudo volta');
  // o alvo do Rafael caiu: a Lia não vê nada
  await page.evaluate(() => window.__app.session.__patch((f) => { f.players.find((p) => p.id === 'p2').mission = { id: 'terr', type: 'count', count: 17, text: 'Ter 17 territórios.', lostTarget: 'Computador 1' }; }));
  await page.waitForTimeout(200);
  check(await page.locator('.toast:has-text("alvo")').count() === 0, 'os outros não ficam sabendo');
  await page.evaluate(() => window.__app.session.__patch((f) => { f.turn.idx = 1; }));
  await page.waitForSelector('#btn-handoff');
  check(await page.locator('.toast:has-text("alvo")').count() === 0, 'nada aparece antes da passagem');
  await page.click('#btn-handoff');
  await page.waitForSelector('.toast:has-text("Seu alvo, Computador 1")');
  check(true, 'o dono é avisado quando está com o aparelho');
  // Lia é eliminada; o Rafael joga sozinho contra o computador, sem passagem
  const began = await page.evaluate(() => window.__app.session.__began);
  await page.evaluate(() => {
    window.__STUB_DELAY = 1e6;
    window.__app.session.__patch((f) => { const p = f.players.find((x) => x.id === 'p1'); p.alive = false; for (const t in f.owner) if (f.owner[t] === 'p1') f.owner[t] = 'p2'; f.turn.idx = 2; });
  });
  await page.waitForSelector('.panel-wait');
  await page.evaluate(() => window.__app.session.__patch((f) => { f.turn.idx = 1; f.turn.round = 3; }));
  await page.waitForSelector('.panel-place, .panel-attack, .panel-move');
  check(await page.locator('#btn-handoff').count() === 0 && (await page.evaluate(() => window.__app.session.__began)) === began + 1, 'sem passagem o relógio começa sozinho a cada turno');
  await ctx.close();
}

async function nextMatch(browser, base, dev, tag) {
  console.log(`\n== ${tag}: próxima partida na mesma sala e cartão da sala`);
  const { ctx, page } = await newPage(browser, base, dev);
  await page.goto(`${base}/tests/ui-preview.html`);
  await page.fill('#home-name', 'Marina');
  await page.click('#btn-create');
  await page.waitForSelector('.lobby-players li:nth-child(2)');
  await page.click('#btn-start');
  await page.waitForSelector('.screen-game');
  await page.evaluate(() => window.__app.session.__patch((f) => { f.turn.phase = 'over'; f.winner = 'p1'; }));
  await page.waitForSelector('.screen-over');
  await shot(page, `${tag}-60-fim-anfitriao`);
  await page.click('#next-summary');
  await page.click('#map-picker [data-map="mundo"]');
  await page.click('.next-match .seg:has-text("60 s")');
  await page.click('.next-match .seg:has-text("Domina")');
  check(/Mundo, 60 segundos por turno, modo Dominação/.test(await page.textContent('#next-match')), 'resumo da próxima partida');
  await shot(page, `${tag}-61-fim-opcoes`);
  await page.click('#btn-again');
  await page.waitForSelector('.screen-game');
  await waitFor(page, () => window.__app.state && window.__app.state.mapId === 'mundo');
  check(await page.locator('[data-terr]').count() === 40, 'a partida nova usa o mapa escolhido');
  await ctx.close();

  // convidado que perdeu o fim da partida: recebe direto o estado de outra, em outro mapa
  const g = await newPage(browser, base, dev);
  await g.page.goto(`${base}/tests/ui-preview.html#sala-abcde`);
  await g.page.fill('#join-name', 'Caio');
  await g.page.click('#btn-join-submit');
  await g.page.waitForSelector('.screen-lobby');
  await g.page.evaluate(() => { window.__STUB_DELAY = 1e6; window.__app.session.__start(); });
  await g.page.waitForSelector('.screen-game');
  await g.page.evaluate(() => { window.__app.session.setMap('brasil'); window.__app.session.__start(); });
  await waitFor(g.page, () => window.__app.state && window.__app.state.mapId === 'brasil');
  check(await g.page.locator('[data-terr]').count() === 27 && await g.page.locator('[data-terr="colombia"]').count() === 0, 'convidado que perdeu o fim troca de mapa');
  await g.page.evaluate(() => window.__app.session.__patch((f) => { f.turn.phase = 'over'; f.winner = 'p1'; }));
  await g.page.waitForSelector('.screen-over');
  await g.page.evaluate(() => window.__app.session.setMap('corpo'));
  check(/Corpo/.test(await g.page.textContent('#next-match')) && await g.page.locator('#next-summary').count() === 0, 'convidado vê a escolha, sem poder mudar');
  await g.ctx.close();

  // sala que não existe mais
  const r = await newPage(browser, base, dev);
  await r.page.goto(`${base}/tests/ui-preview.html`);
  await r.page.evaluate(() => localStorage.setItem('conquista.ultimaSala', JSON.stringify({ code: 'ZZZZZ', isHost: false, name: 'Caio', ts: Date.now() })));
  await r.page.reload();
  await r.page.click('#btn-resume');
  await r.page.waitForSelector('.resume-desc:has-text("não foi encontrado")');
  check(true, 'anfitrião fora do ar: o cartão continua e explica');
  await shot(r.page, `${tag}-62-cartao-da-sala`);
  await r.page.click('#btn-resume-dismiss');
  check(await r.page.locator('#resume-card').count() === 0, 'cartão dispensado');
  await r.page.reload();
  await r.page.waitForSelector('.screen-home');
  check(await r.page.locator('#resume-card').count() === 0 && await r.page.evaluate(() => !!localStorage.getItem('conquista.ultimaSala')), 'continua dispensado, com o lugar guardado');
  await r.ctx.close();
}

// Mapa real, rede falsa: zoom automático que se desfaz e batalha alheia à vista.
async function autoZoom(browser, base, dev) {
  console.log('\n== iphone: zoom automático no Mundo');
  const { ctx, page } = await newPage(browser, base, dev);
  await page.goto(`${base}/tests/ui-preview.html?real=map`);
  await page.fill('#home-name', 'Marina');
  await page.click('#btn-bots');
  await page.click('[data-map="mundo"]');
  await page.click('#btn-local-start');
  await page.waitForSelector('.panel-place');
  await page.evaluate(() => { window.__STUB_DELAY = 1e6; });
  const zoom = () => page.evaluate(() => Number(document.querySelector('.cm-map').dataset.zoom));
  const plan = await page.evaluate(async () => {
    const { getMap } = await import('../js/maps/index.js');
    const T = getMap('mundo').data.TERRITORIES;
    const a = T[0];
    const far = T.at(-1);
    window.__app.session.__patch((f) => {
      f.owner[a.id] = 'p1'; f.armies[a.id] = 9; f.owner[a.adj[0]] = 'p2';
      f.owner[far.id] = 'p2'; f.armies[far.id] = 30; f.owner[far.adj[0]] = 'p1'; f.armies[far.adj[0]] = 30;
      Object.assign(f.turn, { idx: 0, round: 2, phase: 'attack', free: 0, regional: {}, toPlace: 0 });
    });
    return { a: a.id, far: far.id, foe: far.adj[0] };
  });
  await page.waitForSelector('.panel-attack');
  await page.waitForTimeout(300);
  const tapReal = async (id) => { const b = await page.locator(`.cm-badge[data-terr="${id}"] .cm-badge-ring`).boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); };
  const turn = (idx) => page.evaluate((i) => window.__app.session.__patch((f) => { f.turn.idx = i; f.turn.round += 1; }), idx);
  const inView = (ids) => page.evaluate((list) => {
    const top = document.querySelector('.hud-top').getBoundingClientRect().bottom;
    const bottom = document.getElementById('panel').getBoundingClientRect().top;
    return list.every((t) => { const r = document.querySelector(`.cm-badge[data-terr="${t}"] .cm-badge-ring`).getBoundingClientRect(); const x = r.x + r.width / 2; const y = r.y + r.height / 2; return x > 0 && x < innerWidth && y > top && y < bottom; });
  }, ids);
  check(await zoom() === 1, 'começa com o mapa inteiro');
  await tapReal(plan.a);
  await page.waitForTimeout(500);
  check(await zoom() > 1.15, `aproxima ao escolher a origem (${await zoom()})`);
  await turn(1);
  await page.waitForTimeout(500);
  check(await zoom() === 1, 'volta à vista anterior na troca de vez');

  // zoom da própria pessoa fica
  await turn(0);
  await page.waitForTimeout(200);
  const box = await page.locator(`.cm-badge[data-terr="${plan.a}"] .cm-badge-ring`).boundingBox();
  const wheel = (dy) => page.evaluate(([x, y, d]) => document.querySelector('.cm-map').dispatchEvent(new WheelEvent('wheel', { clientX: x, clientY: y, deltaY: d, bubbles: true, cancelable: true })), [box.x, box.y, dy]);
  await wheel(-600);
  const own = await zoom();
  await turn(1);
  await page.waitForTimeout(500);
  check(own > 2 && await zoom() === own, `zoom da pessoa não é desfeito (${own})`);
  check(!(await inView([plan.far, plan.foe])), 'a batalha alheia começaria fora da vista');
  // batalha do computador do outro lado do mapa
  await page.evaluate(({ far, foe }) => window.__app.session.__push([{ type: 'roll', from: far, to: foe, a: [6, 5, 2], d: [4, 3, 3], lossA: 1, lossD: 2 }]), plan);
  await page.waitForSelector('#roll[data-state="rolling"]');
  check(await inView([plan.far, plan.foe]), 'batalha alheia à vista quando os dados rolam');
  await page.screenshot({ path: path.join(SHOTS, 'iphone-70-batalha-alheia.png') });
  await ctx.close();
}

// Mapa no PC: em pé no centro da tela; o Mundo usa o espaço ao lado do painel.
async function pcCenter(browser, base, dev) {
  console.log('\n== pc: posição do mapa');
  for (const id of ['americas', 'corpo', 'brasil', 'mundo']) {
    const { ctx, page } = await newPage(browser, base, dev);
    await page.goto(`${base}/tests/ui-preview.html?real=map`);
    await page.fill('#home-name', 'Marina');
    await page.click('#btn-bots');
    await page.click(`[data-map="${id}"]`);
    await page.click('#btn-local-start');
    await page.waitForSelector('.panel-place');
    // o painel muda de altura e as margens são recalculadas: a posição não pode mudar
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    await page.waitForTimeout(400);
    const m = await page.evaluate(() => {
      const terr = [...document.querySelectorAll('.cm-terr')].map((e) => e.getBoundingClientRect());
      const p = document.getElementById('panel').getBoundingClientRect();
      const under = [...document.querySelectorAll('.cm-badge-ring')].filter((e) => { const r = e.getBoundingClientRect(); return r.left < p.right && r.bottom > p.top; }).length;
      return { left: Math.min(...terr.map((r) => r.left)), right: Math.max(...terr.map((r) => r.right)), vw: innerWidth, under };
    });
    const mid = (m.left + m.right) / 2;
    check(Math.abs(mid - m.vw / 2) < 3 && !m.under, `${id}: centro em ${mid.toFixed(0)} de ${m.vw}, ${m.under} selos atrás do painel`);
    check(m.right - m.left > { americas: 340, corpo: 320, brasil: 640, mundo: 780 }[id], `${id}: tamanho ${(m.right - m.left).toFixed(0)} px`);
    await page.screenshot({ path: path.join(SHOTS, `pc-71-centro-${id}.png`) });
    await ctx.close();
  }
}

(async () => {
  const { srv, base } = await serve();
  const browser = await chromium.launch();
  const iphone = { ...devices['iPhone 13'] };
  const ipad = { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true, userAgent: devices['iPad (gen 7)'].userAgent };
  const pc = { viewport: { width: 1366, height: 768 } };
  const flows = {
    'iphone-anfitriao': () => hostFlow(browser, base, iphone, 'iphone'),
    'iphone-convidado': () => guestFlow(browser, base, iphone, 'iphone'),
    'iphone-local': () => localFlow(browser, base, iphone, 'iphone'),
    'ipad-anfitriao': () => hostFlow(browser, base, ipad, 'ipad'),
    'ipad-local': () => localFlow(browser, base, ipad, 'ipad'),
    'pc-anfitriao': () => hostFlow(browser, base, pc, 'pc'),
    'pc-convidado': () => guestFlow(browser, base, pc, 'pc'),
    paisagem: () => landscape(browser, base),
    'iphone-toque-duplo': () => doubleTap(browser, base, iphone, 'iphone'),
    'pc-toque-duplo': () => doubleTap(browser, base, pc, 'pc'),
    'um-humano': () => lastHuman(browser, base, iphone),
    'proxima-partida': () => nextMatch(browser, base, iphone, 'iphone'),
    'zoom-automatico': () => autoZoom(browser, base, iphone),
    'centro-pc': () => pcCenter(browser, base, pc),
  };
  const only = (process.env.SO || '').split(',').filter(Boolean);
  for (const [name, flow] of Object.entries(flows)) {
    if (only.length && !only.some((o) => name.includes(o))) continue;
    try {
      await flow();
    } catch (e) {
      console.error(`ERRO NO FLUXO ${name}:`, e.message.slice(0, 600));
      if (lastPage) await lastPage.screenshot({ path: path.join(SHOTS, `falha-${name}.png`) }).catch(() => {});
      checks.push([false, `${name}: ${e.message.split('\n')[0]}`]);
    }
  }
  await browser.close();
  srv.close();
  for (const e of errors) console.log('  ', e);
  const failed = checks.filter((c) => !c[0]);
  console.log(`\n${checks.length - failed.length}/${checks.length} verificações ok; ${errors.length} erros de página`);
  process.exit(failed.length || errors.length ? 1 : 0);
})();
