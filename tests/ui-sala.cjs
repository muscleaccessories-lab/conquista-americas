// Conversa, histórico por vez, resumo da espera e troca de dono, com o mapa real e a rede de mentira.
// Uso: node tests/ui-sala.cjs [iphone|ipad|pc|estreito]      (screenshots em tests/ui-shots/sala-*.png)
const { chromium, devices } = require('playwright');
const path = require('path');
const fs = require('fs');
const { serve } = require('./serve.cjs');

const SHOTS = path.join(__dirname, 'ui-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const DEVS = {
  iphone: devices['iPhone 13'],
  estreito: { ...devices['iPhone SE'], viewport: { width: 320, height: 568 } },
  ipad: devices['iPad (gen 7)'],
  pc: { viewport: { width: 1366, height: 768 } },
};
let fails = 0;
let total = 0;
const check = (c, m) => { total++; if (!c) { fails++; console.log('  FALHOU:', m); } };

async function run(browser, base, tag) {
  const ctx = await browser.newContext({ ...DEVS[tag], deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load/.test(m.text())) errors.push(m.text()); });
  const tap = (sel) => (DEVS[tag].hasTouch ? page.tap(sel) : page.click(sel));
  const shot = async (n) => {
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(SHOTS, `sala-${tag}-${n}.png`) });
    const bad = await page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => {
      const r = b.getBoundingClientRect();
      return r.width && !b.closest('.map') && b.offsetParent && (r.width < 36 || r.height < 40 || r.right > innerWidth + 1 || r.left < -1 || r.bottom > innerHeight + 1);
    }).map((b) => `${b.id || b.className} ${JSON.stringify(b.getBoundingClientRect())}`));
    check(!bad.length, `${n}: botões cabem e têm tamanho de dedo: ${bad.join(' | ')}`);
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${n}: sem rolagem lateral`);
  };
  try {
    await page.goto(`${base}/tests/ui-preview.html?real=map#sala-abcde`);
    await page.fill('#join-name', 'Caio');
    await tap('#btn-join-submit');
    await page.waitForSelector('.screen-lobby');
    await page.evaluate(() => { window.__STUB_DELAY = 1e8; window.__app.session.__start(); });
    await page.waitForSelector('.screen-game .map svg');
    await page.waitForTimeout(500);

    // conversa
    check(await page.locator('#btn-log .badge').isHidden(), 'sem mensagem, sem número');
    await page.evaluate(() => { window.__app.session.__say('p1', { text: 'Vou pegar o Chile <b>agora</b>' }); window.__app.session.__say('p1', { react: '😂' }); });
    await page.waitForSelector('.toast-chat');
    check(await page.locator('.toast-chat b').count() === 0, 'texto dos outros nunca vira HTML');
    check((await page.textContent('#btn-log .badge')) === '2', 'número de mensagens não lidas');
    await shot('1-balao');
    await tap('#btn-log');
    await page.waitForSelector('.sheet-talk');
    check(await page.locator('#btn-log .badge').isHidden(), 'abrir a conversa zera o número');
    check(await page.locator('.msg').count() === 2, 'mensagens antigas na conversa');
    await page.fill('#talk-input', 'Nem pensar!');
    await page.keyboard.press('Enter');
    await tap('.react >> nth=0');
    await page.fill('#talk-input', 'Trégua até a rodada 5? Eu deixo a América Central em paz e você não encosta no Brasil');
    await tap('#talk-send');
    await page.waitForFunction(() => document.querySelectorAll('.msg.is-mine').length === 3);
    check((await page.inputValue('#talk-input')) === '', 'campo limpo depois de enviar');
    await page.evaluate(() => window.__app.session.__say('p1', { text: 'Fechado' }));
    check(await page.locator('.msg').count() === 6, 'mensagem nova entra com a conversa aberta');
    check(await page.evaluate(() => { const s = document.querySelector('.talk-scroll'); return s.scrollTop + s.clientHeight >= s.scrollHeight - 2; }), 'rola até a última');
    check(await page.locator('.toast-chat').count() <= 2, 'com a conversa aberta não aparece balão');
    await shot('2-conversa');
    await page.keyboard.press('Escape');

    // resumo da espera: fim da minha vez, mudanças e de volta a mim
    const patch = (kind) => page.evaluate(async (k) => {
      const { getMap } = await import('../js/maps/index.js');
      const s = window.__app.session;
      s.__patch((f) => {
        const i = f.players.findIndex((p) => p.id === 'p2');
        const T = getMap(f.mapId).data;
        if (k === 'mine') { f.turn.idx = i; f.turn.round = 2; f.turn.phase = 'move'; f.turn.toPlace = 0; f.turn.free = 0; f.turn.regional = {}; }
        if (k === 'wait') { f.turn.idx = 1 - i; f.turn.phase = 'attack'; }
        if (k === 'back') {
          const r = T.REGIONS[0];
          T.TERRITORIES.filter((t) => t.region === r.id).forEach((t) => { f.owner[t.id] = 'p1'; f.armies[t.id] = 2; });
          const left = T.TERRITORIES.find((t) => f.owner[t.id] === 'p2');
          f.armies[left.id] = Math.max(1, f.armies[left.id] - 2);
          f.turn.idx = i; f.turn.round = 3; f.turn.phase = 'reinforce'; f.turn.free = 5; f.turn.toPlace = 5; f.turn.regional = {};
        }
      });
    }, kind);
    await patch('mine');
    await page.waitForSelector('#btn-end-turn');
    check(await page.locator('#recap').isHidden(), 'sem resumo antes de esperar');
    await patch('wait');
    await page.waitForTimeout(100);
    await patch('back');
    await page.waitForSelector('#recap:visible');
    const text = await page.textContent('#recap');
    check(/Bruno tomou .* de você/.test(text) && /fechou/.test(text), `resumo diz o que mudou: ${text}`);
    await shot('3-resumo');
    const box = await page.evaluate(() => { const r = document.getElementById('recap').getBoundingClientRect(); const p = document.getElementById('panel').getBoundingClientRect(); const t = document.querySelector('.hud-top').getBoundingClientRect(); const hit = !(r.right <= p.left || r.left >= p.right || r.bottom <= p.top || r.top >= p.bottom); return { hit, under: r.top >= t.bottom }; });
    check(box.under && !box.hit, 'o resumo não cobre o painel nem a barra de cima');
    await tap('#recap-all');
    await page.waitForSelector('.talk-log:visible');
    check(await page.locator('#recap').isHidden(), 'ver tudo fecha o resumo');
    check(await page.locator('.log-turn').count() >= 1, 'histórico em blocos por vez');
    await shot('4-historico');
    await tap('.seg >> text=Conversa');
    await page.waitForSelector('.talk-chat:visible');
    await page.keyboard.press('Escape');
    await patch('back');
    await page.waitForTimeout(150);
    check(await page.locator('#recap').isHidden(), 'o resumo aparece uma vez só por vez de jogar');

    // dono sumiu
    await page.evaluate(() => { const s = window.__app.session; s.lobby = { ...s.lobby, host: 'p1' }; s.canTakeOver = true; s.__emit('status', 'offline'); s.__emit('takeover', true); });
    await page.waitForSelector('#takeover:visible');
    check(await page.locator('#btn-reconnect:visible').count() === 0, 'só uma faixa por vez');
    await shot('5-dono-sumiu');
    await tap('#btn-takeover');
    await page.waitForSelector('#btn-confirm');
    await shot('6-assumir');
    await page.waitForTimeout(450);
    const seq = await page.evaluate(() => window.__app.state.seq);
    await tap('#btn-confirm');
    await page.waitForFunction(() => window.__app.session.isHost && window.__app.screen === 'game');
    await page.waitForSelector('.screen-game .map svg');
    check((await page.evaluate(() => window.__app.state.seq)) === seq, 'a partida continua do mesmo ponto');
    check(await page.locator('#takeover').isHidden(), 'faixa some depois de assumir');
    // sair sendo dono, com alguém para herdar
    await page.evaluate(() => { window.__app.session.heir = 'Bruno'; });
    await page.waitForTimeout(300);
    await tap('#btn-menu');
    check(/passa para Bruno/.test(await page.textContent('#menu-leave')), 'menu diz para quem a sala vai');
    await tap('#menu-leave');
    await page.waitForSelector('.sheet-confirm');
    check(/Bruno passa a cuidar da sala/.test(await page.textContent('.sheet-confirm')), 'a confirmação explica');
    await tap('#btn-confirm');
    await page.waitForSelector('.screen-home');
    check(/ABCDE/.test(await page.textContent('.screen-home')), 'a tela inicial oferece voltar');

    // sem rede: o histórico continua simples
    await tap('#btn-bots');
    await tap('#btn-local-start');
    await page.waitForSelector('.screen-game .map svg');
    await tap('#btn-log');
    await page.waitForSelector('.sheet-log');
    check(await page.locator('.talk-form').count() === 0, 'contra o computador não há conversa');
  } catch (e) { check(false, e.message.split('\n').slice(0, 3).join(' ')); await page.screenshot({ path: path.join(SHOTS, `sala-${tag}-falha.png`) }).catch(() => {}); }
  check(!errors.length, `sem erros: ${errors.join(' | ')}`);
  await ctx.close();
}

(async () => {
  const { srv, base } = await serve();
  const browser = await chromium.launch();
  const tags = process.argv[2] ? [process.argv[2]] : Object.keys(DEVS);
  await Promise.all(tags.map((t) => run(browser, base, t)));
  await browser.close();
  srv.close();
  console.log(`${total - fails}/${total} ok`);
  process.exitCode = fails ? 1 : 0;
})();
