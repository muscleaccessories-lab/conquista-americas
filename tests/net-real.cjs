// Salas de verdade pela internet, com os servidores públicos: node tests/net-real.cjs [direto|reserva|fora] [url]
//   direto  : conexão direta possível
//   reserva : conexão direta impossível (como em redes diferentes): entra pelo caminho reserva
//   fora    : o anfitrião "sai do navegador" (a sala some), o convidado espera e entra quando ele volta
const { chromium, devices } = require('playwright');
const { serve } = require('./serve.cjs');

(async () => {
  const [mode = 'reserva', url] = process.argv.slice(2);
  const { srv, base } = url ? {} : await serve();
  const site = url || `${base}/index.html`;
  const browser = await chromium.launch();
  const open = async (dev) => {
    const ctx = await browser.newContext(dev);
    if (mode !== 'direto') {
      await ctx.addInitScript(() => {
        const Real = window.RTCPeerConnection;
        window.RTCPeerConnection = class extends Real { constructor(c) { super({ ...c, iceServers: [], iceTransportPolicy: 'relay' }); } };
      });
    }
    await ctx.addInitScript(() => {
      const Real = window.WebSocket; // guarda os sockets para simular a página suspensa
      window.__socks = [];
      window.WebSocket = class extends Real { constructor(...a) { super(...a); window.__socks.push(this); if (window.__asleep) this.close(); } };
    });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => console.log('  erro de página:', e.message));
    return p;
  };
  const t0 = Date.now();
  const say = (m) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s ${m}`);
  let bad = false;
  try {
    const host = await open(devices['iPhone 13']);
    const guest = await open({ viewport: { width: 1366, height: 768 } });
    await host.goto(site);
    await host.fill('#home-name', 'Ana');
    await host.getByRole('button', { name: 'Criar sala' }).click();
    await host.waitForFunction(() => window.__conquista?.session?.code, null, { timeout: 25000 });
    const code = await host.evaluate(() => window.__conquista.session.code);
    say('sala criada');
    await host.waitForTimeout(2500);
    const hide = (v) => host.evaluate((h) => {
      window.__asleep = h;
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
      document.dispatchEvent(new Event('visibilitychange'));
      if (h) window.__socks.forEach((s) => s.close());
    }, v);
    if (mode === 'fora') { await hide(true); await host.waitForTimeout(3000); say('anfitrião saiu do navegador'); }
    await guest.goto(`${site}#sala-${code}`);
    await guest.fill('#join-name', 'Beto');
    await guest.click('#btn-join-submit');
    if (mode === 'fora') {
      await guest.waitForFunction(() => /Ainda não achei/.test(document.getElementById('join-hint')?.textContent), null, { timeout: 25000 });
      say('convidado vê o aviso e continua tentando');
      await hide(false);
      say('anfitrião voltou');
    }
    await guest.waitForFunction(() => window.__conquista?.session?.me, null, { timeout: 40000 });
    say('convidado entrou');
    await host.waitForFunction(() => window.__conquista.session.lobby.players.length === 2);
    await host.click('#btn-start');
    for (const p of [host, guest]) await p.waitForFunction(() => window.__conquista.state?.turn, null, { timeout: 15000 });
    // cada um faz a sua jogada da primeira rodada e os dois veem o mesmo mapa
    const view = (p) => p.evaluate(() => JSON.stringify([window.__conquista.state.owner, window.__conquista.state.armies, window.__conquista.state.seq]));
    for (let i = 0; i < 2; i++) {
      const cur = await host.evaluate(() => { const s = window.__conquista.state; return s.players[s.turn.idx].id; });
      const p = cur === 'p1' ? host : guest;
      const seq = await host.evaluate(() => window.__conquista.state.seq);
      const t1 = Date.now();
      await p.evaluate(async (me) => {
        const { getMap } = await import('./js/maps/index.js');
        const s = window.__conquista.state;
        const own = getMap(s.mapId).data.TERRITORIES.filter((t) => s.owner[t.id] === me);
        const free = own[0].id;
        let left = s.turn.toPlace;
        for (const [r, n] of Object.entries(s.turn.regional)) { window.__conquista.session.send({ type: 'place', terr: own.find((t) => t.region === r).id, n, of: left }); left -= n; }
        window.__conquista.session.send({ type: 'place', terr: free, n: left, of: left });
      }, cur);
      await Promise.all([host, guest].map((q) => q.waitForFunction((n) => window.__conquista.state.seq > n, seq, { timeout: 15000 })));
      say(`jogada de ${cur} chegou nos dois (${Date.now() - t1} ms)`);
    }
    await host.waitForTimeout(800);
    if (await view(host) !== await view(guest)) throw new Error('estados diferentes');
    say(`${mode}: ok`);
  } catch (e) { bad = true; say(`FALHOU ${mode}: ${e.message.split('\n')[0]}`); }
  await browser.close();
  if (srv) srv.close();
  process.exitCode = bad ? 1 : 0;
})();
