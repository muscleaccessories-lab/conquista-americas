// Truques do dono da sala, na tela. Uso: [CODIGO="..."] node tests/ui-truques.cjs [aparelho]   (o código não fica no repositório)
const { chromium, devices } = require('playwright');
const path = require('path');
const { serve } = require('./serve.cjs');
const SHOTS = path.join(__dirname, 'ui-shots');
const D = { iphone: devices['iPhone 13'], estreito: { ...devices['iPhone SE'], viewport: { width: 320, height: 568 } }, deitado: devices['iPhone 13 landscape'], ipad: devices['iPad (gen 7)'], pc: { viewport: { width: 1366, height: 768 } } };
let fails = 0;
const check = (ok, msg) => { console.log(`  ${ok ? 'ok    ' : 'FALHOU'} ${msg}`); if (!ok) fails++; };

async function run(b, base, tag, dev) {
  console.log(`== ${tag}`);
  const c = await b.newContext({ ...dev, deviceScaleFactor: 1 });
  const p = await c.newPage();
  p.on('pageerror', (e) => check(false, `erro na página: ${e.message}`));
  const press = async (sel) => (dev.hasTouch ? p.tap(sel) : p.click(sel));
  const shot = (n) => p.screenshot({ path: path.join(SHOTS, `truques-${tag}-${n}.png`) });
  const begin = async () => {
    await p.fill('#home-name', 'Marina');
    await p.click('#btn-bots');
    await p.click('#btn-local-start');
    await p.waitForSelector('.panel-place', { timeout: 90000 });
  };
  await p.goto(`${base}/index.html`);
  for (let i = 0; i < 4; i++) await press('#home-mark');
  check(!(await p.locator('.sheet').count()), 'quatro toques no símbolo não abrem nada');
  await press('#home-mark');
  await p.waitForSelector('#secret-code');
  await p.fill('#secret-code', 'abacate');
  await press('#btn-secret');
  await p.waitForSelector('#secret-hint.is-error');
  check(await p.textContent('#secret-hint') === 'Código errado.', 'código errado é recusado');
  await shot('codigo');
  if (process.env.CODIGO) {
    await p.fill('#secret-code', process.env.CODIGO.toUpperCase());
    await press('#btn-secret');
    await p.waitForSelector('#btn-lock');
    check(true, 'código certo libera');
    await press('#btn-lock');
  } else await p.keyboard.press('Escape');

  await begin();
  await press('#btn-menu');
  check(!(await p.locator('#menu-tricks').count()), 'sem o código o menu não mostra nada');
  await p.keyboard.press('Escape');

  await p.evaluate(() => localStorage.setItem('conquista.truques', '1'));
  await p.goto(`${base}/index.html?2`);
  await begin();
  const place = () => p.evaluate(() => window.__conquista.state.turn.toPlace);
  const before = await place();
  await press('#btn-menu');
  await press('#menu-tricks');
  await p.waitForSelector('.sheet-tricks');
  await p.waitForTimeout(350);
  await shot('folha');
  await press('#trick-gift');
  await p.waitForTimeout(200);
  check(await place() === before + 5, 'mais 5 exércitos entram na hora');
  await press('#trick-joker');
  await press('#trick-luck');
  check(await p.getAttribute('#trick-luck', 'aria-checked') === 'true', 'sorte ligada');
  const second = await p.locator('.trick-player').nth(1).getAttribute('id');
  await press(`#${second}`);
  await press('#trick-bad');
  await press('#trick-half');
  check(await p.getAttribute('#trick-bad', 'aria-checked') === 'true' && await p.getAttribute('#trick-half', 'aria-checked') === 'true', 'debuffs ligados no 2º jogador');
  check(await p.isDisabled('#trick-card'), 'sem carta não há o que tirar');
  await p.locator('.trick-player').first().click();
  check(await p.getAttribute('#trick-bad', 'aria-checked') === 'false', 'o 1º jogador continua sem debuff');
  await press(`#${second}`);
  const wide = await p.evaluate(() => { const s = document.querySelector('.sheet-tricks'); return Math.max(s.scrollWidth - s.clientWidth, ...[...s.querySelectorAll('.setting, .trick-who')].map((e) => e.scrollWidth - e.clientWidth)); });
  check(wide <= 0, `nada passa da borda (${wide})`);
  const small = await p.evaluate(() => [...document.querySelectorAll('.sheet-tricks button')].filter((e) => e.getBoundingClientRect().height < 44).length);
  check(!small, 'botões com 44 px ou mais');
  await p.evaluate(() => { const s = document.querySelector('.sheet-body'); s.scrollTop = 9999; });
  await shot('folha-2');
  await p.keyboard.press('Escape');
  await p.waitForTimeout(200);
  check(/sorte \+5/.test(await p.textContent('#reinf-calc')), 'a conta do turno bate');
  const leak = await p.evaluate(() => JSON.stringify(window.__conquista.state).includes('"tricks"'));
  check(!leak, 'o estado da tela não carrega os truques');
  await shot('painel');
  await c.close();
}

(async () => {
  const { srv, base } = await serve();
  const b = await chromium.launch();
  const only = process.argv[2];
  await Promise.all(Object.entries(D).filter(([t]) => !only || t === only).map(([t, d]) => run(b, base, t, d).catch((e) => check(false, `${t}: ${e.message.split('\n')[0]}`))));
  await b.close();
  srv.close();
  console.log(fails ? `${fails} falha(s)` : 'truques ok');
  process.exit(fails ? 1 : 0);
})();
