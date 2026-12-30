// Troca de dono da sala pela internet de verdade: node tests/net-real-dono.cjs [direto|reserva] [url]
// Ana cria a sala e fecha a página no meio da partida; Beto assume; Caio encontra a sala nova;
// Ana reabre a partida salva e volta como convidada; Beto sai pelo menu e a sala passa adiante na hora.
const { chromium, devices } = require('playwright');
const { serve } = require('./serve.cjs');

(async () => {
  const [mode = 'direto', url] = process.argv.slice(2);
  const { srv, base } = url ? {} : await serve();
  const site = url || `${base}/index.html`;
  const browser = await chromium.launch();
  const context = async (dev) => {
    const ctx = await browser.newContext(dev);
    if (mode === 'reserva') {
      await ctx.addInitScript(() => {
        const Real = window.RTCPeerConnection;
        window.RTCPeerConnection = class extends Real { constructor(c) { super({ ...c, iceServers: [], iceTransportPolicy: 'relay' }); } };
      });
    }
    return ctx;
  };
  const page = async (ctx) => {
    const p = await ctx.newPage();
    p.on('pageerror', (e) => console.log('  erro de página:', e.message));
    return p;
  };
  const t0 = Date.now();
  const say = (m) => console.log(`${mode} ${((Date.now() - t0) / 1000).toFixed(1)}s ${m}`);
  const S = (p, fn, arg, timeout = 60000) => p.waitForFunction(fn, arg, { timeout });
  const view = (p) => p.evaluate(() => { const s = window.__conquista.state; return JSON.stringify([s.owner, s.armies, s.seq, s.turn.idx]); });
  // Joga pela pessoa da vez com o próprio robô do jogo.
  const step = async (pages) => {
    const seq = await pages[0].evaluate(() => window.__conquista.state.seq);
    for (const p of pages) {
      await p.evaluate(async () => {
        const { botAction } = await import('./js/engine.js');
        const { session, state } = window.__conquista;
        if (state.players[state.turn.idx].id === session.me) session.send(botAction(session.state, session.me));
      });
    }
    await Promise.all(pages.map((p) => S(p, (n) => window.__conquista.state.seq > n, seq, 20000)));
  };
  let bad = false;
  try {
    const [ca, cb, cc] = await Promise.all([context(devices['iPhone 13']), context({ viewport: { width: 1366, height: 768 } }), context(devices['iPad (gen 7)'])]);
    let ana = await page(ca);
    const beto = await page(cb);
    const caio = await page(cc);
    await ana.goto(site);
    await ana.fill('#home-name', 'Ana');
    await ana.getByRole('button', { name: 'Criar sala' }).click();
    await S(ana, () => window.__conquista?.session?.code);
    const code = await ana.evaluate(() => window.__conquista.session.code);
    for (const [p, n] of [[beto, 'Beto'], [caio, 'Caio']]) {
      await p.goto(`${site}#sala-${code}`);
      await p.fill('#join-name', n);
      await p.click('#btn-join-submit');
      await S(p, () => window.__conquista?.session?.me);
    }
    await S(ana, () => window.__conquista.session.lobby.players.length === 3);
    await ana.click('#btn-start');
    for (const p of [ana, beto, caio]) await S(p, () => window.__conquista.state?.turn);
    for (let i = 0; i < 4; i++) await step([ana, beto, caio]);
    // conversa
    await beto.evaluate(() => window.__conquista.session.chat('Olá, mesa'));
    await Promise.all([ana, caio].map((p) => S(p, () => window.__conquista.session.messages.some((m) => m.text === 'Olá, mesa'), null, 15000)));
    say('partida e conversa andando com três aparelhos');
    await beto.waitForTimeout(1500);
    const before = await view(beto);

    await ana.close();
    say('Ana fechou a página');
    await beto.waitForSelector('#btn-takeover:visible', { timeout: 100000 });
    say('Beto vê o botão de assumir');
    await beto.click('#btn-takeover');
    await beto.waitForTimeout(600);
    await beto.click('#btn-confirm');
    await S(beto, () => window.__conquista.session?.isHost && window.__conquista.state);
    if (await view(beto) !== before) throw new Error('a partida mudou na troca');
    say('Beto é o dono, partida intacta');
    await S(caio, () => window.__conquista.session.status === 'online' && window.__conquista.session.lobby.host === 'p2', null, 90000);
    say('Caio encontrou a sala nova');

    ana = await page(ca);
    await ana.goto(site);
    await ana.click('.resume-main, .resume button');
    await S(ana, () => window.__conquista.session && !window.__conquista.session.isHost && window.__conquista.session.me === 'p1' && window.__conquista.state, null, 90000);
    say('Ana voltou como convidada, no mesmo lugar');
    await S(beto, () => window.__conquista.session.lobby.players.every((p) => p.online));
    for (let i = 0; i < 3; i++) await step([ana, beto, caio]);
    say('três jogadas depois, todos iguais');

    await beto.click('#btn-menu');
    await beto.click('#menu-leave');
    await beto.waitForTimeout(500);
    await beto.click('#btn-confirm');
    await S(ana, () => window.__conquista.session?.isHost && window.__conquista.state, null, 30000);
    say('Beto saiu e a sala passou para Ana');
    await S(caio, () => window.__conquista.session.status === 'online' && window.__conquista.session.lobby.host === 'p1', null, 60000);
    await ana.waitForTimeout(500);
    if (await view(ana) !== await view(caio)) throw new Error('estados diferentes');
    say('ok');
  } catch (e) { bad = true; say(`FALHOU: ${e.message.split('\n')[0]}`); }
  await browser.close();
  if (srv) srv.close();
  process.exitCode = bad ? 1 : 0;
})();
