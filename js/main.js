// Conquista das Américas — cola entre telas (ui.js), mapa (map.js), efeitos (fx.js, sound.js),
// regras (engine.js) e rede (net.js).
// Front-end 2. Sem regras do jogo aqui: o engine valida tudo; a UI só sugere.
//
// Uso normal: index.html carrega este arquivo e ele importa os módulos reais.
// Pré-visualização/testes: defina window.__CONQUISTA_PREVIEW__ = true antes de importar
// e chame boot({ engine, net, createMap, root }) com módulos falsos.

import * as ui from './ui.js';
import { PLAYER_COLORS } from './constants.js';
import { MAPS, getMap } from './maps/index.js';
import { regionInk } from './regions.js';
import { createFx, confetti, reducedMotion } from './fx.js';
import { createSound } from './sound.js';
import { recap, logByTurn } from './recap.js';
import { themePref, setTheme } from './theme.js';
import { checkCode } from './truques.js';

const K_NAME = 'conquista.nome';
const K_LAST = 'conquista.ultimaSala';
const K_SOUND = 'conquista.som';
const K_FAST = 'conquista.rapida';
const K_MAP = 'conquista.mapa';
const K_TRICKS = 'conquista.truques';
const K_HIDE = 'conquista.salaDispensada'; // cartão "Voltar para a sala" dispensado (o lugar continua guardado)
const RESUME_MAX_AGE = 12 * 60 * 60 * 1000;

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* modo privado */ } },
};

const PHASE_LABEL = {
  reinforce: 'Reforço',
  attack: 'Ataque',
  occupy: 'Ocupação',
  move: 'Movimento',
  over: 'Fim de jogo',
};

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const errMsg = (e, fallback) => (e && e.message) || (typeof e === 'string' ? e : fallback);

export function colorHex(c, idx = 0) {
  if (typeof c === 'string' && c.startsWith('#')) return c;
  const found = PLAYER_COLORS.find((p) => p.id === c);
  return (found || PLAYER_COLORS[idx % PLAYER_COLORS.length] || { hex: '#888' }).hex;
}

export function parseRoomHash(hash) {
  const m = /^#sala-([A-Za-z0-9]{5})$/.exec(hash || '');
  return m ? m[1].toUpperCase() : null;
}

export function boot({ engine, net, createMap, root = document.getElementById('app') }) {
  const sound = createSound({ enabled: store.get(K_SOUND) !== '0' });
  let fast = store.get(K_FAST) === '1';
  let name = store.get(K_NAME) || '';
  let session = null;
  let kind = null; // 'online' | 'local'
  let localCfg = null;
  let screen = null; // 'home' | 'join' | 'local' | 'lobby' | 'game' | 'over' | 'message'
  let lobbyView = null;
  let game = null;
  let map = null;
  let fx = null;
  let mapInfo = MAPS[0]; // entrada de js/maps/index.js da partida atual
  let status = null;

  // estado da interação no jogo
  let shown = null; // último estado exibido
  let sel = { from: null, to: null, last: null, n: 0 };
  let dice = 3;
  let lastRoll = null;
  let confirmedFor = null; // modo local: quem confirmou a passagem do aparelho
  let missionSeen = {}; // jogador -> alvo perdido já avisado
  let beganKey = null; // modo local: turno cujo relógio já foi iniciado
  let missingRoom = null; // código da sala cujo anfitrião não foi encontrado
  let overView = null;
  let turnKey = null;
  let phaseKey = null;
  let autoCardsKey = null;
  let queued = 0; // estados recebidos e ainda não exibidos
  let chain = Promise.resolve();
  let gen = 0; // muda a cada troca de sessão: estados de sessões antigas são ignorados
  let roomSaved = false; // K_LAST gravado para a partida atual
  // Reforço: exércitos já enviados e ainda não refletidos no estado (toques rápidos).
  let placeQ = [];
  let placeSeq = null;
  let placeKey = null;
  let rollStale = false; // o jogador mudou a escolha depois da última rolagem
  let lastErr = { msg: null, at: 0 };
  // Resumo da espera: o mapa como ficou no fim da última vez de cada pessoa deste aparelho.
  let leftAt = {};
  let recapKey = null; // vez em que o resumo já foi mostrado
  // Conversa da sala
  let unread = 0;
  let talkTab = 'chat';
  let talk = null; // folha da conversa aberta
  let openTab = () => 'chat'; // aba à mostra nela

  // O áudio do iPhone só é liberado dentro de um gesto.
  for (const evt of ['pointerdown', 'touchend', 'click']) document.addEventListener(evt, () => sound.unlock(), { capture: true, passive: true });
  // Tocar na tela pula a animação. No mapa vale já ao encostar; nos botões, só no clique,
  // para o painel não ser refeito entre o encostar e o soltar.
  document.addEventListener('pointerdown', (e) => { if (fx && e.target.closest && e.target.closest('.map')) fx.skip(); }, { capture: true });
  document.addEventListener('click', () => { if (fx) fx.skip(); }, { capture: true });

  /* ---------------- navegação ---------------- */

  function start() {
    const code = parseRoomHash(location.hash);
    if (code) showJoin(code);
    else showHome();
  }

  window.addEventListener('hashchange', () => {
    const code = parseRoomHash(location.hash);
    if (code && (screen === 'home' || screen === 'join')) showJoin(code);
  });

  // Sala para retomar: partida salva do anfitrião (net.savedHostGame) ou última sala
  // como convidado (net.lastRoom); sem essas funções, usa o registro próprio.
  function readResume() {
    const host = safe(() => net.savedHostGame && net.savedHostGame(), null);
    if (host && host.code) return { code: host.code, isHost: true, name };
    let own = null;
    try {
      own = JSON.parse(store.get(K_LAST) || 'null');
      if (!own || !own.code || Date.now() - (own.ts || 0) > RESUME_MAX_AGE) own = null;
    } catch { own = null; }
    if (own && own.isHost && net.savedHostGame) own = null; // o net já disse que não há partida salva
    const visible = (r) => (r.code === store.get(K_HIDE) ? null : { ...r, missing: r.code === missingRoom });
    if (own) return own.isHost ? own : visible(own);
    const guest = safe(() => net.lastRoom && net.lastRoom(), null);
    if (guest && guest.code) return visible({ code: guest.code, isHost: false, name: guest.name || name });
    return null;
  }

  function saveName(n) { name = n; store.set(K_NAME, n.trim()); }

  function clearHash() {
    if (location.hash) {
      try { history.replaceState(null, '', location.pathname + location.search); } catch { /* ignora */ }
    }
  }

  function showHome() {
    screen = 'home';
    ui.closeSheet();
    ui.clearToasts();
    ui.renderHome(root, {
      name,
      resume: readResume(),
      maps: MAPS,
      onRules: openRules,
      onName: saveName,
      onCreate: createRoom,
      onJoin: (n) => { saveName(n); showJoin(''); },
      onLocal: (n) => { if (n) saveName(n); showLocalSetup(false); },
      onBots: (n) => { if (n) saveName(n); showLocalSetup(true); },
      onResume: resumeRoom,
      onDismissResume: (r) => store.set(K_HIDE, r.code),
      theme: themePref(),
      onTheme: setTheme,
      onSecret: openSecret,
    });
  }

  // Cinco toques no símbolo da tela inicial: pede o código dos truques (js/truques.js).
  const tricksOpen = () => store.get(K_TRICKS) === '1';
  function openSecret() {
    openSheet(ui.codeSheet({
      open: tricksOpen(),
      onLock: () => { store.set(K_TRICKS, null); ui.closeSheet(); },
      onTry: async (code) => {
        const ok = await checkCode(code).catch(() => false);
        if (ok) { store.set(K_TRICKS, '1'); if (ui.sheetIsOpen('sheet-code')) openSecret(); }
        return ok;
      },
    }));
  }

  let tricks = null; // folha de truques aberta
  function openTricks() {
    if (!session || !session.tricks) { ui.closeSheet(); return; }
    tricks = ui.tricksSheet({ read: () => session && session.tricks, onTrick: (cmd) => session.trick(cmd), gift: engine.TRICK_GIFT });
    openSheet({ ...tricks, onClose: () => { tricks = null; } });
  }

  // Redesenha sem perder o que a pessoa está digitando.
  function refreshHome() {
    if (document.activeElement && document.activeElement.id === 'home-name') return;
    showHome();
  }

  const JOIN_WAIT_MS = 75_000;
  let attempt = 0; // editar o código, voltar ou abrir outro convite cancela a espera pela sala

  function showJoin(code) {
    screen = 'join';
    attempt += 1;
    ui.renderJoin(root, {
      code,
      name,
      onName: saveName,
      onBack: () => { attempt += 1; clearHash(); showHome(); },
      onEdit: () => { attempt += 1; },
      onSubmit: async ({ code: c, name: n }, { busy, fail, note }) => {
        attempt += 1;
        const mine = attempt;
        saveName(n);
        busy(true);
        try {
          const s = await net.joinRoom(c, {
            name: n,
            waitMs: JOIN_WAIT_MS,
            cancelled: () => mine !== attempt,
            onWaiting: () => { if (mine === attempt) note(`Ainda não achei a sala ${c}. Confira o código e peça para quem criou a sala deixar o jogo aberto na tela. Continuo tentando.`); },
          });
          if (mine !== attempt) { s.leave(); return; }
          clearHash();
          enterOnline(s, n);
        } catch (e) {
          if (mine !== attempt) return;
          busy(false);
          fail(errMsg(e, 'Não foi possível entrar. Confira o código e a internet.'));
        }
      },
    });
  }

  function showLocalSetup(vsBots) {
    screen = 'local';
    ui.renderLocalSetup(root, {
      vsBots,
      name,
      colors: PLAYER_COLORS,
      maps: MAPS,
      mapId: getMap(store.get(K_MAP)).id,
      onBack: showHome,
      onStart: (cfg) => { store.set(K_MAP, cfg.mapId); startLocal(cfg); },
    });
  }

  function showMessage(opts) {
    screen = 'message';
    ui.renderMessage(root, opts);
  }

  /* ---------------- sessões ---------------- */

  async function createRoom(n, btn) {
    saveName(n);
    ui.setBusy(btn, true, 'Criando sala…');
    try {
      const s = await net.createHost({ name: n, resume: false });
      enterOnline(s, n);
    } catch (e) {
      ui.setBusy(btn, false, 'Criar sala');
      ui.toast(errMsg(e, 'Não foi possível criar a sala. Verifique a internet.'), 'error');
    }
  }

  async function resumeRoom(card) {
    // O cartão pode ter sido desenhado antes de a sala terminar de mudar de mãos.
    const now = readResume();
    const r = now && now.code === card.code ? now : { ...card, isHost: card.isHost && !net.savedHostGame };
    showMessage({ title: `Voltando para a sala ${r.code}`, text: 'Conectando…' });
    try {
      // createHost({ resume: true }) reabre a sala salva com o mesmo código e partida.
      const s = r.isHost
        ? await net.createHost({ name: r.name || name, resume: true })
        : await net.joinRoom(r.code, { name: r.name || name, waitMs: 40_000 });
      enterOnline(s, r.name || name);
    } catch (e) {
      // Só esquece a sala se o anfitrião recusou de vez. Falha de rede mantém o lugar e a partida salvos.
      if (!r.isHost && e && e.fatal && e.message !== 'A sala está cheia.') {
        store.set(K_LAST, null);
        safe(() => net.clearLastRoom && net.clearLastRoom());
      }
      const missing = !r.isHost && e && e.code === 'peer-unavailable';
      if (missing) missingRoom = r.code;
      showHome();
      ui.toast(missing ? `O anfitrião da sala ${r.code} não foi encontrado. Seu lugar continua guardado.` : errMsg(e, 'Essa sala não está mais disponível.'), 'error', missing ? 4200 : undefined);
    }
  }

  // Estado da interação de uma partida (não mexe na fila de estados).
  function resetPlayState() {
    shown = null;
    sel = { from: null, to: null, last: null, n: 0 };
    dice = 3;
    lastRoll = null;
    confirmedFor = null;
    missionSeen = {};
    beganKey = null;
    turnKey = null;
    phaseKey = null;
    autoCardsKey = null;
    placeQ = [];
    placeSeq = null;
    placeKey = null;
    leftAt = {};
    recapKey = null;
  }

  function resetGameState() {
    resetPlayState();
    unread = 0;
    queued = 0;
    chain = Promise.resolve();
  }

  function rememberRoom() {
    if (kind !== 'online' || !session || !session.code) return;
    roomSaved = true;
    store.set(K_LAST, JSON.stringify({ code: session.code, isHost: !!session.isHost, name: session.__name || name, ts: Date.now() }));
  }

  function attach(s, k) {
    session = s;
    kind = k;
    gen += 1;
    roomSaved = false;
    status = k === 'online' ? (s.status || 'online') : null;
    resetGameState();
    if (typeof s.setFast === 'function') s.setFast(fast);
    s.on('lobby', () => { if (session !== s) return; if (screen === 'lobby') updateLobby(); else if (screen === 'over' && overView) overView.updateNext(s.lobby); });
    s.on('state', (st, events) => { if (session === s) onState(st, events || []); });
    s.on('error', (msg) => {
      if (session !== s) return;
      if (placeQ.length) { // um envio de reforço pode ter sido recusado
        placeQ.shift();
        redraw();
      }
      const text = errMsg(msg, 'Ação não permitida.');
      const now = Date.now();
      if (text === lastErr.msg && now - lastErr.at < 1500) return; // sem rajada do mesmo erro
      lastErr = { msg: text, at: now };
      ui.toast(text, 'error');
    });
    s.on('status', (x) => {
      if (session !== s) return;
      const waiting = placeQ.length > 0;
      placeQ = []; // o que saiu numa conexão que caiu não conta mais
      status = x;
      if (game) game.setStatus(kind === 'online' ? x : null);
      if (waiting) redraw();
      if (screen === 'lobby') updateLobby();
    });
    s.on('chat', (m, old) => { if (session === s) onChat(m, old); });
    // O dono da sala sumiu (faixa com o botão) ou saiu e deixou a sala com este aparelho.
    s.on('takeover', (can) => { if (session === s && game) game.setTakeover(can ? hostName(s) : null); });
    s.on('inherit', ({ from }) => { if (session === s) takeOver(s, `${from} saiu. A partida continua, agora no seu aparelho: deixe o jogo aberto na tela.`); });
    // Este aparelho era o dono, ficou fora e outra pessoa assumiu: volta para a sala como convidado.
    s.on('moved', ({ code, name: n }) => { if (session === s) rejoin(code, n); });
    // Removido pelo anfitrião, sala fechada ou aberta em outra aba: volta ao início.
    s.on('kicked', (info) => {
      if (session !== s) return;
      const reason = info && info.reason;
      teardown({ keepRoom: reason === 'replaced' });
      showHome();
      ui.toast(errMsg(info && info.msg, 'Você saiu da sala.'), 'error', 4200);
    });
  }

  const hostName = (s) => (s.lobby?.players || []).find((p) => p.id === s.lobby.host)?.name || 'O anfitrião';

  async function takeOver(s, done) {
    ui.closeSheet();
    if (game) game.setTakeover(null);
    ui.toast('Conferindo se a sala voltou…', 'info', 13000);
    try {
      const host = await s.takeOver();
      if (session !== s) { host.leave(); return; }
      ui.clearToasts();
      swapSession(host, s.__name || name);
      ui.toast(done, 'event', 6000);
    } catch (e) {
      if (session === s) ui.clearToasts();
      if (session === s) ui.toast(errMsg(e, 'Não foi possível assumir a sala agora.'), 'error', 4200);
    }
  }

  function askTakeOver() {
    const s = session;
    if (!s || !s.canTakeOver) return;
    const who = hostName(s);
    openSheet(ui.confirmSheet({
      title: 'Assumir a sala?',
      text: `${who} cuidava da sala e está sem conexão. Se você assumir, a partida continua de onde parou, com todos nos mesmos lugares. ${who} pode voltar quando quiser. Depois, deixe o jogo aberto na sua tela.`,
      confirm: 'Assumir',
      cancel: 'Esperar',
      guard: 400,
      onConfirm: () => takeOver(s, 'A sala agora é sua. Deixe o jogo aberto na tela.'),
    }));
  }

  async function rejoin(code, n) {
    const keep = gen;
    if (tricks) ui.closeSheet(); // a sala não é mais daqui
    if (game) game.setStatus('reconectando');
    ui.toast('Outra pessoa assumiu a sala enquanto você estava fora. Voltando…', 'info', 5000);
    try {
      const s = await net.joinRoom(code, { name: n, waitMs: 30_000, cancelled: () => gen !== keep });
      if (gen !== keep) { s.leave(); return; }
      swapSession(s, n);
    } catch (e) {
      if (gen !== keep) return;
      teardown({ keepRoom: true });
      showHome();
      ui.toast(errMsg(e, 'Não foi possível voltar à sala. Seu lugar continua guardado.'), 'error', 4200);
    }
  }

  // Troca de papel no meio da partida (convidado vira dono ou o contrário): a tela continua a mesma.
  function swapSession(s, n) {
    const keep = { leftAt, recapKey, unread };
    s.__name = n;
    attach(s, 'online');
    ({ leftAt, recapKey, unread } = keep);
    rememberRoom();
    destroyMap();
    destroyGame();
    if (s.state) { screen = 'message'; onState(s.state, []); } else showLobby();
  }

  function enterOnline(s, n) {
    s.__name = n;
    missingRoom = null;
    if (store.get(K_HIDE) === s.code) store.set(K_HIDE, null);
    attach(s, 'online');
    rememberRoom();
    if (s.state) onState(s.state, []);
    else showLobby();
  }

  function startLocal(cfg) {
    localCfg = cfg;
    let s;
    try {
      s = net.createLocal(cfg);
    } catch (e) {
      ui.toast(errMsg(e, 'Não foi possível começar a partida.'), 'error');
      return;
    }
    attach(s, 'local');
    if (s.state) onState(s.state, []);
    else showMessage({ title: 'Preparando a partida', text: 'Sorteando os territórios…' });
  }

  // Encerra a sessão atual. keepRoom: mantém a sala salva para "Voltar para a sala".
  function teardown({ keepRoom = false } = {}) {
    const s = session;
    session = null;
    gen += 1;
    ui.closeSheet();
    const heir = !!s && !!s.isHost && !!s.heir; // a sala passa para outra pessoa: volta-se a ela como convidado
    if (s) {
      try {
        // A entrega da sala leva um instante; se ninguém a recebeu, o cartão da tela inicial muda.
        const done = s.leave();
        if (heir && done && done.then) done.then(() => { if (screen === 'home' && !ui.sheetIsOpen()) refreshHome(); });
      } catch { /* ignora */ }
    }
    if (kind === 'online') {
      if (keepRoom) rememberRoomFor(s, !!s.isHost && !heir);
      else store.set(K_LAST, null);
    }
    kind = null;
    destroyMap();
    destroyGame();
  }

  function rememberRoomFor(s, isHost = !!s?.isHost) {
    if (!s || !s.code) return;
    store.set(K_LAST, JSON.stringify({ code: s.code, isHost, name: s.__name || name, ts: Date.now() }));
  }

  function leave() {
    // Convidado saindo com a partida em andamento: o lugar continua guardado
    // (o net mantém o token) e a tela inicial oferece "Voltar para a sala".
    // O dono também: se a sala passa para outra pessoa, ele pode voltar como convidado.
    const keepRoom = kind === 'online' && !!session && (!session.isHost || !!session.heir) && !!shown && !isOver(shown);
    teardown({ keepRoom });
    showHome();
  }

  function destroyGame() {
    if (game && typeof game.destroy === 'function') safe(() => game.destroy());
    game = null;
  }

  function inviteLink(code) {
    return `${location.origin}${location.pathname}#sala-${code}`;
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.append(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      ta.remove();
      return ok;
    }
  }

  /* ---------------- sala de espera ---------------- */

  function showLobby() {
    screen = 'lobby';
    const s = session;
    const link = inviteLink(s.code);
    lobbyView = ui.renderLobby(root, {
      code: s.code,
      link,
      canShare: typeof navigator.share === 'function',
      maps: MAPS,
      onRules: openRules,
      onMap: (id) => act(() => s.setMap(id)),
      onLimit: (n) => act(() => s.setTurnLimit(n)),
      onBack: () => openSheet(ui.confirmSheet({
        title: 'Sair da sala?',
        text: s.isHost ? 'A sala será fechada e os convidados voltarão ao início.' : 'Você pode voltar depois com o mesmo código.',
        confirm: 'Sair',
        danger: true,
        onConfirm: leave,
      })),
      onCopy: async () => ui.toast((await copyText(link)) ? 'Link copiado' : 'Não deu para copiar. Toque e segure o link abaixo.'),
      onShare: () => {
        navigator.share({ title: 'Conquista das Américas', text: `Vem jogar comigo. Código da sala: ${s.code}`, url: link }).catch(() => {});
      },
      onAddBot: () => act(() => s.addBot()),
      onRemove: (id) => act(() => s.removePlayer(id)),
      onMode: (m) => act(() => s.setMode(m)),
      onStart: () => act(() => s.start()),
      onReconnect: () => reconnectNow(),
    });
    updateLobby();
  }

  // Devolve false quando a ação nem chegou a sair (recusada na hora ou sem conexão).
  function act(fn) {
    try {
      const r = fn();
      if (r === false) return false;
      if (r && typeof r.catch === 'function') r.catch((e) => ui.toast(errMsg(e, 'Não foi possível.'), 'error'));
    } catch (e) {
      ui.toast(errMsg(e, 'Não foi possível.'), 'error');
      return false;
    }
    return true;
  }

  function updateLobby() {
    if (!lobbyView || !session) return;
    const lobby = session.lobby || { players: [], mode: 'objetivos' };
    safe(() => getMap(lobby.mapId).loadGeo().catch(() => {})); // adianta o desenho do mapa
    const statusText = status && status !== 'online'
      ? ({ conectando: 'Conectando…', reconectando: 'Conexão instável, reconectando…', offline: 'Sem conexão com a sala.' }[status] || '')
      : '';
    lobbyView.update({
      lobby: { ...lobby, players: (lobby.players || []).map((p, i) => ({ ...p, color: colorHex(p.color, i) })) },
      me: session.me,
      isHost: !!session.isHost,
      statusText,
      canReconnect: status === 'offline' && canReconnect(),
    });
  }

  function canReconnect() {
    return kind === 'online' && !!session && typeof session.reconnect === 'function';
  }

  function reconnectNow() {
    if (!canReconnect()) return;
    act(() => session.reconnect());
  }

  /* ---------------- jogo: utilidades ---------------- */

  const curPlayer = (st) => st.players[st.turn.idx];
  const playerById = (st, id) => st.players.find((p) => p.id === id);
  const playerColor = (st, id) => {
    const i = st.players.findIndex((p) => p.id === id);
    return i < 0 ? '#9aa0a6' : colorHex(st.players[i].color, i);
  };
  const terrName = (id) => mapInfo.terr[id]?.name || id;
  const regionName = (id) => mapInfo.region[id]?.name || id;
  const isOver = (st) => st.turn.phase === 'over' || st.winner != null;
  const humans = (st) => st.players.filter((p) => !p.isBot);

  function viewerId(st) {
    if (kind === 'online') return session?.me ?? null;
    const hs = humans(st);
    if (hs.length === 1) return hs[0].id;
    const cur = curPlayer(st);
    return cur && !cur.isBot && cur.id === confirmedFor ? cur.id : null;
  }

  function canAct(st) {
    if (!st || isOver(st)) return false;
    const cur = curPlayer(st);
    const me = viewerId(st);
    return !!cur && !!me && cur.id === me && !cur.isBot && cur.alive !== false;
  }

  function handOf(st, id) {
    return (playerById(st, id)?.cards || []);
  }

  function terrView(st, id) {
    return { id, name: terrName(id), armies: st.armies[id] ?? 0, color: playerColor(st, st.owner[id]) };
  }

  function safe(fn, fallback) {
    try { return fn(); } catch { return fallback; }
  }

  function send(action) {
    return !!session && act(() => session.send(action));
  }

  /* ---------------- jogo: estado e eventos ---------------- */

  function onState(st, events) {
    if (!st) {
      if (kind === 'online' && screen !== 'lobby') { destroyMap(); destroyGame(); showLobby(); }
      return;
    }
    const g = gen;
    queued += 1;
    chain = chain
      .then(() => (g === gen ? handleState(st, events, g) : null))
      .catch((e) => console.error('[main] estado', e))
      .then(() => { if (g === gen) queued -= 1; if (tricks) tricks.sync(); });
  }

  function syncPlaceQueue(st) {
    const key = `${st.turn.idx}:${st.turn.round}:${st.turn.phase}`;
    if (key !== placeKey || typeof st.seq !== 'number' || typeof placeSeq !== 'number') placeQ = [];
    else if (st.seq > placeSeq) placeQ.splice(0, st.seq - placeSeq);
    else placeQ = []; // mesmo estado reenviado (reconexão): nada ficou pendente
    placeKey = key;
    placeSeq = typeof st.seq === 'number' ? st.seq : null;
  }

  const redraw = () => { if (shown && game && session && screen === 'game') renderGame(shown); };

  // O que falta colocar, já descontado o que foi enviado e ainda não voltou no estado.
  function remaining(st) {
    const now = Date.now();
    placeQ = placeQ.filter((x) => now - x.at < 3000); // envio perdido não trava os toques
    let { free } = st.turn;
    const regional = { ...st.turn.regional };
    for (const q of placeQ) {
      const r = mapInfo.terr[q.terr].region;
      const bonus = Math.min(q.n, regional[r] || 0);
      if (bonus) regional[r] -= bonus;
      if (!regional[r]) delete regional[r];
      free -= q.n - bonus;
    }
    free = Math.max(0, free);
    return { free, regional, total: free + Object.values(regional).reduce((s, n) => s + n, 0) };
  }

  const placeLeft = (st, terr) => {
    const { free, regional } = remaining(st);
    return free + (regional[mapInfo.terr[terr].region] || 0);
  };

  async function handleState(st, events, g = gen) {
    if (!session || g !== gen) return;
    const over = isOver(st);
    if (kind === 'online') {
      // Fim da partida: a sala não precisa mais ser oferecida na tela inicial.
      if (over) { if (roomSaved) { roomSaved = false; store.set(K_LAST, null); } } else if (!roomSaved) rememberRoom();
    }
    // Outra partida nesta sala (também para quem perdeu o fim da anterior): começa do zero.
    const another = !!shown && (st.mapId !== shown.mapId || (st.seq ?? 0) < (shown.seq ?? 0) || (screen === 'over' && !over));
    if (another) resetPlayState();
    if (another || (screen !== 'game' && !(screen === 'over' && over))) {
      const info = getMap(st.mapId);
      let geo = null;
      try { geo = await info.loadGeo(); } catch (e) { console.error('[main] desenho do mapa', e); }
      if (!session || g !== gen) return;
      mapInfo = info;
      enterGame(geo);
    }
    syncPlaceQueue(st);
    const before = shown;

    const rolls = events.filter((e) => e.type === 'roll' || e.type === 'rolls');
    if (rolls.length) {
      const last = rolls[rolls.length - 1];
      lastRoll = {
        a: last.a, d: last.d, from: last.from, to: last.to,
        lossA: rolls.reduce((n, e) => n + e.lossA, 0),
        lossD: rolls.reduce((n, e) => n + e.lossD, 0),
        count: rolls.reduce((n, e) => n + (e.count || 1), 0),
      };
      rollStale = false;
    }

    const backlog = queued - 1;
    const colorOf = (id) => playerColor(st, id);
    if (rolls.length && fx && before && screen === 'game') {
      await game.openBoard(lastRoll, canAct(before) ? null : rollTitle());
      // Batalha dos outros: se está fora da vista (a pessoa ampliou o mapa), o mapa vai até ela.
      const rush = backlog > 1;
      if (!canAct(before) && map && map.reveal) safe(() => map.reveal([lastRoll.from, lastRoll.to], rush ? 0 : undefined));
      if (!rush && map && map.settled) await map.settled();
      if (!session || g !== gen) return;
      await fx.battle(events, {
        board: game.board,
        colorOf,
        attacker: curPlayer(before).id,
        defender: before.owner[lastRoll.to],
        backlog,
      });
      if (!session || g !== gen) return;
    }

    shown = st;
    pickNextSource(st, events);
    if (screen === 'game') {
      renderGame(st);
      if (fx) {
        fx.after(events, {
          colorOf, me: viewerId(st), backlog,
          regionTerrs: (r) => mapInfo.data.TERRITORIES.filter((t) => t.region === r).map((t) => t.id),
        });
      }
    }
    announce(st, events);
    trackWait(before, st);
    showWait(st);

    if (over && screen === 'game') {
      await delay(events.length ? 1500 : 0);
      if (session && g === gen && shown === st) showOver(st);
    }
  }

  // Depois de conquistar, já deixa escolhida a melhor origem para seguir atacando.
  let advance = null;
  function pickNextSource(st, events) {
    const won = events.find((e) => e.type === 'conquer');
    if (won && canAct(st)) advance = [won.terr, won.from];
    if (!advance || !canAct(st) || st.turn.phase !== 'attack') return;
    const next = advance.filter((t) => t && safe(() => engine.attackTargets(st, t), []).length)
      .sort((x, y) => st.armies[y] - st.armies[x])[0];
    advance = null;
    syncSelection(st);
    sel.from = next || null;
    sel.to = null;
  }

  function announce(st, events) {
    const me = viewerId(st);
    const nm = (id) => (id === me ? 'Você' : playerById(st, id)?.name || 'Alguém');
    for (const ev of events) {
      if (ev.type === 'conquer' && ev.by !== me && queued < 3) ui.toast(`${nm(ev.by)} conquistou ${terrName(ev.terr)}`, 'info', 1800);
      else if (ev.type === 'region' && game) game.showBanner(`${nm(ev.by)} fechou ${regionName(ev.region)}`, playerColor(st, ev.by));
      else if (ev.type === 'eliminate') ui.toast(ev.who === me ? `${nm(ev.by)} eliminou você` : `${nm(ev.by)} eliminou ${playerById(st, ev.who)?.name || 'um jogador'}`, 'event', 3400);
      else if (ev.type === 'card' && ev.who === me) ui.toast('Você ganhou uma carta');
      else if (ev.type === 'trade' && ev.who !== me) ui.toast(`${nm(ev.who)} trocou cartas por ${ev.value} exércitos`);
      else if (ev.type === 'timeout') ui.toast(ev.who === me ? 'Seu tempo acabou: a vez passou' : `O tempo de ${nm(ev.who)} acabou`, 'event', 3000);
      else if (ev.type === 'turn' && game && ev.who === me && !isOver(st) && !(kind === 'local' && humans(st).length > 1)) game.showBanner('Sua vez', playerColor(st, me));
    }
  }

  function enterGame(geo) {
    screen = 'game';
    ui.closeSheet();
    destroyGame();
    game = ui.createGameScreen(root, {
      onReconnect: canReconnect() ? reconnectNow : null,
      onTakeOver: askTakeOver,
      talk: canTalk(),
      onCards: openCards,
      onMission: openMission,
      onLog: () => openLog(),
      onMenu: openMenu,
      onPlaceCount: (n) => setPlaceCount(sel.last, n),
      onPlace: confirmPlace,
      onDice: (n) => { dice = n; rollStale = true; if (shown) renderGame(shown); },
      onAttack: (n) => doAttack(n, false),
      onBlitz: (n) => doAttack(n, true),
      onEndAttack: () => { clearSel(); send({ type: 'endAttack' }); },
      onOccupy: (n) => send({ type: 'occupy', n }),
      onMove: (n) => {
        if (!sel.from || !sel.to) return;
        const a = { type: 'move', from: sel.from, to: sel.to, n };
        sel.to = null; // a origem continua escolhida enquanto ainda houver quem possa sair
        send(a);
      },
      onEndTurn: () => askPass(() => { clearSel(); send({ type: 'endTurn' }); }),
      onClear: () => { clearSel(); if (shown) renderGame(shown); },
    });
    game.setStatus(kind === 'online' ? status : null);
    game.setUnread(unread);
    if (session.canTakeOver) game.setTakeover(hostName(session));
    destroyMap();
    try {
      map = createMap(game.mapEl, { geo, data: mapInfo.data, name: mapInfo.name });
      map.onTap(onTap);
      map.onRegion(showRegion);
      fx = createFx({ map, host: game.mapEl, sound, speed: () => (fast ? 0.5 : 1) });
    } catch (e) {
      console.error('[main] mapa', e);
      ui.toast('O mapa não carregou. Recarregue a página.', 'error', 5000);
    }
  }

  function destroyMap() {
    if (fx) fx.destroy();
    fx = null;
    if (map && typeof map.destroy === 'function') safe(() => map.destroy());
    map = null;
  }

  function clearSel() {
    sel.from = null;
    sel.to = null;
  }

  function syncSelection(st) {
    const tk = `${st.turn.idx}:${st.turn.round}`;
    if (tk !== turnKey) {
      turnKey = tk;
      sel = { from: null, to: null, last: null, n: 0 };
      lastRoll = null;
      dice = 3;
      if (map && map.undoFit) safe(() => map.undoFit()); // o zoom automático era só da vez que acabou
      if (game) game.newTurn();
    }
    const pk = `${tk}:${st.turn.phase}`;
    if (pk !== phaseKey) {
      phaseKey = pk;
      if (st.turn.phase !== 'attack') clearSel();
      if (st.turn.phase !== 'attack' && st.turn.phase !== 'occupy') lastRoll = null;
    }
    const me = viewerId(st);
    const ph = st.turn.phase;
    if (sel.from && (st.owner[sel.from] !== me || (st.armies[sel.from] ?? 0) < 2)) clearSel();
    if (sel.from && ph === 'move' && !sel.to && !safe(() => engine.movableFrom(st, sel.from), 0)) clearSel();
    if (sel.to) {
      if (ph === 'attack' && st.owner[sel.to] === me) sel.to = null;
      if (ph === 'move' && st.owner[sel.to] !== me) sel.to = null;
    }
    if (sel.last && (ph !== 'reinforce' || st.owner[sel.last] !== me)) { sel.last = null; sel.n = 0; }
    if (sel.last) {
      sel.n = Math.min(sel.n, placeLeft(st, sel.last));
      if (sel.n < 1) sel.last = null;
    }
  }

  const onlyRegional = (st) => st.turn.phase === 'reinforce' && !st.turn.free && st.turn.toPlace > 0;

  function mapTargets(st) {
    const ph = st.turn.phase;
    if (!canAct(st)) return [];
    // Só sobrou bônus de região: destaca apenas onde ele pode entrar.
    if (ph === 'reinforce') return onlyRegional(st) ? safe(() => engine.placeTargets(st), []) : [];
    if (!sel.from) return [];
    if (sel.to) return [sel.to];
    if (ph === 'attack') return safe(() => engine.attackTargets(st, sel.from), []);
    if (ph === 'move') return safe(() => engine.moveTargets(st, sel.from), []);
    return [];
  }

  function renderGame(st) {
    if (!game) return;
    syncSelection(st);
    const cur = curPlayer(st);
    const me = viewerId(st);
    const mine = canAct(st);

    // passagem de aparelho (modo local com mais de uma pessoa)
    // (um só humano vivo e já com o aparelho na mão: sem passagem)
    const needHandoff = kind === 'local' && humans(st).length > 1 && !cur.isBot && cur.alive !== false && confirmedFor !== cur.id && !isOver(st);
    if (needHandoff) {
      if (!game.handoffVisible || game.handoffFor !== cur.id) {
        ui.closeSheet();
        ui.clearToasts(); // nenhum aviso particular passa junto com o aparelho
        game.handoffFor = cur.id;
        game.showHandoff({
          name: cur.name,
          color: playerColor(st, cur.id),
          sub: `Rodada ${st.turn.round}. Os outros não devem olhar a tela.`,
          onConfirm: () => {
            confirmedFor = cur.id;
            game.handoffFor = null;
            game.hideHandoff();
            sound.play('turn');
            if (shown) { renderGame(shown); showWait(shown); }
          },
        });
      }
    } else if (game.handoffVisible) {
      game.handoffFor = null;
      game.hideHandoff();
    }
    // O relógio só anda daqui em diante: depois da passagem ou, sem ela, assim que a vez chega.
    if (kind === 'local' && mine && beganKey !== turnKey) {
      beganKey = turnKey;
      if (session.beginTurn) session.beginTurn();
    }

    const turnName = kind === 'online' && cur.id === me ? 'Sua vez' : cur.name;
    game.setTop({ name: turnName, color: playerColor(st, cur.id), meta: `${PHASE_LABEL[st.turn.phase] || ''} · Rodada ${st.turn.round}` });
    game.setClock(isOver(st) ? null : st.turn.deadline || null);
    game.setScore(st.players.map((p, i) => {
      const own = mapInfo.data.TERRITORIES.filter((t) => st.owner[t.id] === p.id);
      return { name: p.name, color: colorHex(p.color, i), alive: p.alive !== false, current: p.id === cur.id, terr: own.length, armies: own.reduce((n, t) => n + st.armies[t.id], 0), cards: p.cards.length };
    }));

    const hand = me ? handOf(st, me) : [];
    const meP = me ? playerById(st, me) : null;
    // O alvo foi eliminado por outro: avisa só o dono (no mesmo aparelho, quando ele o tiver na mão).
    const lost = meP && meP.alive !== false && meP.mission && meP.mission.lostTarget;
    if (lost && missionSeen[me] !== lost && !isOver(st)) {
      missionSeen[me] = lost;
      ui.toast(`Seu alvo, ${lost}, foi eliminado por outro jogador. Novo objetivo: ${meP.mission.text}`, 'event', 7000);
    }
    game.setButtons({
      cards: hand.length,
      showCards: !!me,
      showMission: !!(meP && meP.mission && st.mode !== 'dominacao'),
    });

    if (map) {
      const selected = mine ? (sel.from || sel.last) : null;
      const targets = mapTargets(st);
      safe(() => map.render(st, { selected, targets, myId: me, dim: targets.length > 0 }));
    }

    game.setPanel(panelModel(st));

    // confirmação de passar a vez aberta e a vez já mudou (tempo esgotado): não vale mais
    if (ui.sheetIsOpen('sheet-pass') && passKey !== passSig(st)) ui.closeSheet();

    // folha de cartas aberta: atualiza se a mão ou a possibilidade de trocar mudou
    if (ui.sheetIsOpen('sheet-cards') && cardsSig(st) !== openCardsSig) openCards();

    // troca obrigatória: abre as cartas uma vez por turno
    if (mine && st.turn.phase === 'reinforce' && hand.length >= 5 && autoCardsKey !== turnKey && !needHandoff) {
      autoCardsKey = turnKey;
      const k = turnKey; // o estado pode ser reenviado nesse meio-tempo (relógio)
      setTimeout(() => {
        if (turnKey === k && shown && canAct(shown) && shown.turn.phase === 'reinforce'
          && handOf(shown, viewerId(shown)).length >= 5 && !ui.sheetIsOpen()) openCards();
      }, 250);
    }
  }

  const rollTitle = () => (lastRoll ? `${terrName(lastRoll.from)} contra ${terrName(lastRoll.to)}` : null);

  function panelModel(st) {
    const cur = curPlayer(st);
    const ph = st.turn.phase;
    const me = viewerId(st);
    if (!canAct(st)) {
      return {
        kind: 'wait',
        name: cur.name,
        color: playerColor(st, cur.id),
        isBot: !!cur.isBot,
        sub: `${PHASE_LABEL[ph] || ''} · Rodada ${st.turn.round}`,
        rollTitle: rollTitle(),
        board: lastRoll ? { roll: lastRoll } : null,
        compact: true,
        watching: st.turn.round > 1,
      };
    }

    if (ph === 'reinforce') {
      const hand = handOf(st, me);
      const last = sel.last && st.owner[sel.last] === me ? { ...terrView(st, sel.last), room: placeLeft(st, sel.last), n: sel.n } : null;
      const left = remaining(st);
      return {
        kind: 'place',
        toPlace: left.total,
        free: left.free,
        regional: Object.entries(left.regional).map(([id, n]) => ({ name: regionName(id), n })),
        calc: { ...armyCount(st, me, st.turn.traded || 0), trick: st.turn.trick || 0 },
        mustTrade: hand.length >= 5,
        canTrade: safe(() => engine.tradeSets(hand), []).length > 0,
        cardsCount: hand.length,
        last,
      };
    }

    if (ph === 'attack') {
      const m = { kind: 'attack', from: null, to: null, board: null };
      if (!sel.from) {
        m.noSources = !mapInfo.data.TERRITORIES.some((t) => st.owner[t.id] === me && safe(() => engine.attackTargets(st, t.id), []).length > 0);
        // O ataque acabou com a origem sem força: o resultado continua à vista até a próxima escolha.
        if (lastRoll && !rollStale) m.board = { roll: lastRoll };
        return m;
      }
      m.from = terrView(st, sel.from);
      m.targetsCount = safe(() => engine.attackTargets(st, sel.from), []).length;
      if (sel.to) {
        m.to = terrView(st, sel.to);
        m.maxDice = Math.max(1, Math.min(3, m.from.armies - 1));
        m.dice = Math.min(dice, m.maxDice);
        m.chance = safe(() => engine.conquerChance(m.from.armies, m.to.armies, m.dice), 0);
        const fresh = lastRoll && !rollStale && lastRoll.from === sel.from && lastRoll.to === sel.to;
        m.board = fresh ? { roll: lastRoll } : { a: m.dice, d: Math.min(3, m.to.armies) };
      }
      return m;
    }

    if (ph === 'occupy') {
      const p = st.turn.pending;
      return { kind: 'occupy', from: terrView(st, p.from), to: terrView(st, p.to), min: p.min, max: p.max, board: lastRoll ? { roll: lastRoll } : null };
    }

    if (ph === 'move') {
      const m = { kind: 'move', from: null, to: null };
      if (!sel.from) {
        m.anySource = mapInfo.data.TERRITORIES.some((t) => st.owner[t.id] === me && safe(() => engine.moveTargets(st, t.id), []).length > 0);
        return m;
      }
      m.from = terrView(st, sel.from);
      m.targetsCount = safe(() => engine.moveTargets(st, sel.from), []).length;
      m.max = safe(() => engine.movableFrom(st, sel.from), 0);
      if (sel.to) m.to = terrView(st, sel.to);
      return m;
    }
    return { kind: 'wait', name: cur.name, color: playerColor(st, cur.id), sub: '', compact: true };
  }

  /* ---------------- jogo: toques e ações ---------------- */

  function onTap(terr) {
    if (game) game.hideRecap();
    const st = shown;
    if (!st || !game || game.handoffVisible) return;
    if (!terr) {
      // Toque no mar: só limpa a seleção, sem aviso.
      if (sel.from || sel.to) { clearSel(); renderGame(st); }
      return;
    }
    if (!canAct(st)) {
      const owner = playerById(st, st.owner[terr]);
      ui.toast(`${terrName(terr)} · ${st.armies[terr] ?? 0} exércitos${owner ? ` · ${owner.name}` : ''}`, 'info', 1600);
      return;
    }
    const me = viewerId(st);
    const ph = st.turn.phase;
    const mine = st.owner[terr] === me;
    const armies = st.armies[terr] ?? 0;

    if (ph === 'reinforce') {
      if (!mine) { ui.toast('Toque num território seu.', 'info', 1600); return; }
      if (handOf(st, me).length >= 5) { openCards(); return; }
      if (placeLeft(st, terr) < 1) {
        // Toques rápidos: não envia além do que resta. Só avisa se o que resta é de outra região.
        const locked = Object.keys(st.turn.regional).filter((r) => r !== mapInfo.terr[terr].region);
        if (!placeQ.length && locked.length) ui.toast(`O que falta só pode entrar em ${locked.map(regionName).join(' ou ')}.`, 'info', 2200);
        return;
      }
      // Só escolhe; repetir o toque soma 1. Nada entra no mapa antes de Colocar.
      setPlaceCount(terr, sel.last === terr ? sel.n + 1 : 1);
      return;
    }

    if (ph === 'attack') {
      if (mine) {
        if (sel.from === terr) clearSel();
        else if (armies >= 2) { sel.from = terr; sel.to = null; rollStale = true; zoomTo(terr, safe(() => engine.attackTargets(st, terr), [])); }
        else ui.toast('Para atacar, a origem precisa de 2 ou mais exércitos.', 'info', 1800);
      } else if (sel.from) {
        const targets = safe(() => engine.attackTargets(st, sel.from), []);
        if (targets.includes(terr)) {
          if (sel.to !== terr) rollStale = true;
          sel.to = terr;
          keepInView([sel.from, terr]);
        } else ui.toast(`${terrName(terr)} não faz fronteira com ${terrName(sel.from)}.`, 'info', 1800);
      } else {
        ui.toast('Primeiro toque num território seu.', 'info', 1600);
      }
      renderGame(st);
      return;
    }

    if (ph === 'move') {
      if (sel.from && terr !== sel.from && safe(() => engine.moveTargets(st, sel.from), []).includes(terr)) {
        sel.to = terr;
      } else if (mine && sel.from === terr) {
        clearSel();
      } else if (mine && safe(() => engine.movableFrom(st, terr), 0) > 0) {
        sel.from = terr;
        sel.to = null;
        zoomTo(terr, safe(() => engine.moveTargets(st, terr), []));
      } else if (mine) {
        ui.toast(armies >= 2 ? 'Esses exércitos já andaram neste turno.' : 'Para mover, a origem precisa de 2 ou mais exércitos.', 'info', 1800);
      } else {
        ui.toast('Só dá para mover entre territórios seus.', 'info', 1600);
      }
      renderGame(st);
    }
  }

  // Mapa apertado na tela (Mundo no iPhone): ao escolher a origem, aproxima dela e dos vizinhos.
  function zoomTo(terr, targets) {
    if (map && map.crowded && targets.length) map.fit([terr, ...targets]);
  }

  // O painel cresce ao escolher o alvo: se ele cobriu a batalha, traz os dois de volta à vista.
  function keepInView(ids) {
    requestAnimationFrame(() => requestAnimationFrame(() => { if (map && map.reveal) safe(() => map.reveal(ids)); }));
  }

  // Território e quantidade escolhidos no reforço, à espera de confirmação (0 desfaz a escolha).
  function setPlaceCount(terr, n) {
    const st = shown;
    if (!st || !canAct(st) || st.turn.phase !== 'reinforce') return;
    sel.n = terr ? Math.min(n, placeLeft(st, terr)) : 0;
    sel.last = sel.n > 0 ? terr : null;
    renderGame(st);
  }

  function confirmPlace() {
    const st = shown;
    if (!st || !canAct(st) || st.turn.phase !== 'reinforce' || !sel.last) return;
    const terr = sel.last;
    const n = Math.min(sel.n, placeLeft(st, terr));
    if (n < 1) return;
    const go = () => {
      // 'of' é quanto a pessoa via faltando: se um envio anterior ainda não tinha voltado e a conta
      // mudou, as regras recusam, em vez de a vez passar sem confirmação.
      const q = { terr, n, at: Date.now() };
      const of = remaining(shown).total;
      sel.last = null;
      sel.n = 0;
      placeQ.push(q);
      if (!send({ type: 'place', terr, n, of })) {
        placeQ = placeQ.filter((x) => x !== q);
        sel.last = terr; // não saiu: a escolha continua para tentar de novo
        sel.n = n;
      }
      redraw();
      // envio sem resposta: o painel volta a mostrar o que falta (nunca no meio de uma animação)
      setTimeout(() => { if (placeQ.includes(q)) redraw(); }, 3100);
    };
    // Na primeira rodada, colocar o último exército passa a vez: também pede confirmação.
    if (st.turn.round === 1 && remaining(st).total - n <= 0) askPass(go, `${n === 1 ? 'O último exército vai' : `Os últimos ${n} exércitos vão`} para ${terrName(terr)}.`);
    else go();
  }

  /* ---------------- passar a vez: sempre com confirmação ---------------- */

  const passSig = (st) => (canAct(st) ? `${st.turn.idx}:${st.turn.round}:${st.turn.phase}` : null);
  let passKey = null;
  function askPass(run, detail = '') {
    const st = shown;
    if (!st || !canAct(st)) return;
    passKey = passSig(st);
    const key = passKey;
    const n = st.players.length;
    const next = Array.from({ length: n - 1 }, (_, i) => st.players[(st.turn.idx + 1 + i) % n]).find((p) => p.alive !== false);
    openSheet(ui.confirmSheet({
      title: 'Passar a vez?',
      text: [detail, next ? `Depois disso é a vez de ${next.name} e não dá para voltar atrás.` : ''].filter(Boolean).join(' '),
      confirm: 'Passar a vez',
      cancel: 'Voltar',
      guard: 400,
      cls: 'sheet-pass',
      onConfirm: () => {
        ui.closeSheet();
        if (shown && passSig(shown) === key) run();
      },
    }));
  }

  /* ---------------- regiões ---------------- */

  // Conta dos exércitos de um turno: metade dos territórios (mínimo 3) mais as regiões completas.
  function armyCount(st, pid, trade = 0) {
    const r = pid && playerById(st, pid)?.alive !== false && safe(() => engine.reinforcementsFor(st, pid), null);
    if (!r) return null;
    return {
      count: mapInfo.data.TERRITORIES.filter((t) => st.owner[t.id] === pid).length,
      base: r.base, total: r.total, trade,
      regions: r.regions.map((x) => ({ name: regionName(x.id), bonus: x.bonus })),
    };
  }

  // Toque na plaquinha: destaca a região no mapa e diz o que falta.
  function showRegion(id) {
    const st = shown;
    if (!st || !map || !game || game.handoffVisible) return;
    map.showRegion(id);
    const terrs = mapInfo.data.TERRITORIES.filter((t) => t.region === id);
    const me = viewerId(st);
    const missing = terrs.filter((t) => st.owner[t.id] !== me).map((t) => t.name);
    const mine = !me ? `${terrs.length} territórios`
      : !missing.length ? 'é toda sua'
        : `você tem ${terrs.length - missing.length} de ${terrs.length}${missing.length <= 3 ? `, ${missing.length > 1 ? 'faltam' : 'falta'} ${missing.join(', ').replace(/, ([^,]*)$/, ' e $1')}` : ''}`;
    ui.toast(`${regionName(id)} +${mapInfo.region[id].bonus}: ${mine}`, 'info', 4000);
  }

  function openRegions() {
    const st = shown;
    if (!st) return;
    const me = viewerId(st);
    ui.clearToasts();
    openSheet(ui.regionsSheet({
      calc: armyCount(st, me),
      regions: mapInfo.data.REGIONS.map((r) => {
        const terrs = mapInfo.data.TERRITORIES.filter((t) => t.region === r.id);
        return {
          id: r.id, name: r.name, bonus: r.bonus, ink: regionInk(r.tint, 0.5, 0.55),
          mine: me ? terrs.filter((t) => st.owner[t.id] === me).length : null,
          terrs: terrs.map((t) => ({ name: t.name, color: playerColor(st, st.owner[t.id]) })),
        };
      }),
      onShow: (id) => { ui.closeSheet(); safe(() => map.resetView()); showRegion(id); },
    }));
  }

  function doAttack(n, blitz) {
    if (!sel.from || !sel.to) return;
    // Um toque num botão pode ter acabado de pular a animação: respeita os exércitos de agora.
    const max = Math.max(1, Math.min(3, (shown.armies[sel.from] ?? 2) - 1));
    send({ type: 'attack', from: sel.from, to: sel.to, dice: Math.min(n, max), blitz: !!blitz });
  }

  /* ---------------- folhas: cartas, objetivo, histórico, menu ---------------- */

  function openSheet(spec) {
    return ui.openSheet(spec);
  }

  let openCardsSig = null;
  function cardsSig(st) {
    const me = viewerId(st);
    return JSON.stringify([me, me ? handOf(st, me) : [], canAct(st) && st.turn.phase, safe(() => engine.tradeValue(st), 0)]);
  }

  function openCards() {
    const st = shown;
    if (!st) return;
    const me = viewerId(st);
    if (!me) return;
    openCardsSig = cardsSig(st);
    const cards = handOf(st, me);
    const mine = canAct(st);
    const canTrade = mine && st.turn.phase === 'reinforce';
    openSheet(ui.cardsSheet({
      cards: cards.map((c) => ({ sym: c?.sym || null, name: c?.terr ? terrName(c.terr) : null, mine: !!c?.terr && st.owner[c.terr] === me })),
      value: safe(() => engine.tradeValue(st), 4),
      canTrade,
      mustTrade: canTrade && cards.length >= 5,
      reason: mine ? 'Trocas só no começo do turno, antes de acabar de colocar exércitos.' : 'Trocas só no começo do seu turno.',
      suggestion: canTrade ? safe(() => engine.bestTradeSet(st, me), null) : null,
      isValid: (idx) => engine.isTradeSet(idx.map((i) => cards[i])),
      onTrade: (idx) => {
        ui.closeSheet();
        send({ type: 'trade', cards: idx });
      },
    }));
  }

  function openRules() { openSheet(ui.rulesSheet()); }

  function openMission() {
    const st = shown;
    const me = st && viewerId(st);
    const p = me && playerById(st, me);
    if (!p || !p.mission) return;
    openSheet(ui.missionSheet({ text: p.mission.text, mode: st.mode, lostTarget: p.mission.lostTarget }));
  }

  /* ---------------- conversa e histórico ---------------- */

  const canTalk = () => kind === 'online' && !!session && typeof session.chat === 'function';

  const person = (id) => {
    const st = shown;
    const p = (st && playerById(st, id)) || (session?.lobby?.players || []).find((x) => x.id === id);
    return { name: p ? p.name : 'Alguém', color: st ? playerColor(st, id) : '#9aa0a6', mine: id === session?.me };
  };

  function onChat(m, old) {
    const view = { ...person(m.who), text: m.text, react: m.react };
    if (talk && ui.sheetIsOpen('sheet-talk')) {
      talk.add(view);
      if (openTab() === 'chat') return;
    }
    if (view.mine) return;
    unread += 1;
    if (game) game.setUnread(unread);
    if (!old && !ui.sheetIsOpen()) ui.chatToast(view);
  }

  function openLog(first) {
    const st = shown;
    if (!st) return;
    const blocks = logByTurn(st.log).map((b) => ({
      ...(b.who ? person(b.who) : {}),
      round: b.round,
      lines: b.lines.map((l) => shortLine(l, b.who ? person(b.who).name : null)),
    }));
    if (!canTalk()) { openSheet(ui.logSheet({ blocks })); return; }
    const read = () => { unread = 0; if (game) game.setUnread(0); };
    ui.clearToasts();
    // Mensagem nova abre na conversa; vindo do resumo, no histórico, sem mudar a aba de costume.
    if (unread && first !== 'log') talkTab = 'chat';
    let tab = first === 'log' ? 'log' : talkTab;
    openTab = () => tab;
    if (tab === 'chat') read();
    talk = ui.talkSheet({
      tab,
      messages: (session.messages || []).map((m) => ({ ...person(m.who), text: m.text, react: m.react })),
      blocks,
      reactions: net.REACTIONS || [],
      maxLength: net.CHAT_MAX || 140,
      onSend: (t) => act(() => session.chat(t)),
      onReact: (x) => { act(() => session.react(x)); },
      onTab: (t) => { tab = t; talkTab = t; if (t === 'chat') read(); },
    });
    openSheet({ ...talk, onClose: () => { talk = null; } });
  }

  // Dentro do bloco de um jogador o nome dele não se repete em cada linha.
  function shortLine(line, who) {
    if (!who || !line.startsWith(`${who} `)) return line;
    const rest = line.slice(who.length + 1);
    return rest.charAt(0).toUpperCase() + rest.slice(1);
  }

  /* ---------------- resumo da espera ---------------- */

  function trackWait(before, st) {
    if (!before) return;
    const was = curPlayer(before);
    // Aparelho dormiu do meio da vez até a vez seguinte: compara com o último estado visto.
    if (was && !was.isBot && (was.id !== curPlayer(st).id || st.turn.round > before.turn.round)) {
      const n = st.players.length;
      let next = before.turn.idx;
      for (let k = 0; k < n; k++) { next = (next + 1) % n; if (st.players[next].alive !== false) break; }
      const justPassed = st.turn.idx === next && st.turn.round - before.turn.round <= (next <= before.turn.idx ? 1 : 0);
      leftAt[was.id] = justPassed && was.id !== curPlayer(st).id ? st : before;
    }
    if (game && game.recapVisible && !(canAct(st) && st.turn.phase === 'reinforce')) game.hideRecap();
  }

  function showWait(st) {
    if (!game || !canAct(st) || game.handoffVisible || st.turn.phase !== 'reinforce') return;
    const me = viewerId(st);
    const key = `${me}:${st.turn.round}`;
    if (recapKey === key) return;
    recapKey = key;
    const lines = recap(leftAt[me], st, me, mapInfo).map((l) => ({ ...l, color: playerColor(st, l.who) }));
    if (lines.length) game.showRecap({ lines, onAll: () => { game.hideRecap(); openLog('log'); } });
  }

  function openMenu() {
    const st = shown;
    if (!st) return;
    const items = [];
    if (kind === 'online') {
      items.push({ icon: 'link', label: `Sala ${session.code}`, desc: 'Copiar o link de convite', id: 'menu-copy', onClick: async () => { ui.closeSheet(); ui.toast((await copyText(inviteLink(session.code))) ? 'Link copiado' : 'Não deu para copiar.'); } });
      const cur = curPlayer(st);
      const lp = (session.lobby?.players || []).find((p) => p.id === cur.id);
      if (session.isHost && typeof session.skipOffline === 'function' && cur.id !== session.me && !cur.isBot) {
        const offline = lp && lp.online === false;
        items.push({
          icon: 'skip', label: `Passar a vez de ${cur.name}`, id: 'menu-skip',
          desc: offline ? 'Disponível quando o jogador está fora há mais de 1 minuto' : `${cur.name} continua na sala`,
          onClick: () => { ui.closeSheet(); act(() => session.skipOffline()); },
        });
      }
    }
    if (map && typeof map.resetView === 'function') {
      items.push({ icon: 'map', label: 'Regiões e bônus', desc: 'Quais territórios formam cada uma', id: 'menu-regions', onClick: openRegions });
      items.push({ icon: 'book', label: 'Como jogar', id: 'menu-rules', onClick: openRules });
      items.push({ icon: 'expand', label: 'Ver o mapa inteiro', id: 'menu-reset', onClick: () => { ui.closeSheet(); safe(() => map.resetView()); } });
    }
    if (tricksOpen() && session.isHost && session.tricks) items.push({ icon: 'bolt', label: 'Truques', id: 'menu-tricks', onClick: openTricks });
    const heir = kind === 'online' && session.isHost ? session.heir : null;
    items.push({
      icon: 'exit', label: 'Sair da partida', danger: true, id: 'menu-leave',
      desc: heir ? `A sala passa para ${heir} e a partida continua` : kind === 'online' && session.isHost ? 'A sala será fechada para todos' : kind === 'local' ? 'A partida neste aparelho será encerrada' : 'Você pode voltar com o mesmo código',
      onClick: () => openSheet(ui.confirmSheet({
        title: 'Sair da partida?',
        text: heir ? `A partida continua sem você: ${heir} passa a cuidar da sala. Seu lugar fica guardado e dá para voltar pela tela inicial.` : kind === 'online' && session.isHost ? 'Você é o anfitrião: ao sair, a partida acaba para todos.' : kind === 'local' ? 'O progresso desta partida será perdido.' : 'A partida continua sem você. Dá para voltar pela tela inicial.',
        confirm: 'Sair', danger: true, onConfirm: leave,
      })),
    });
    openSheet(ui.menuSheet({
      items,
      sound: sound.enabled,
      fast,
      onSound: (v) => { sound.enabled = v; store.set(K_SOUND, v ? '1' : '0'); sound.play('place'); },
      onFast: (v) => { fast = v; store.set(K_FAST, v ? '1' : '0'); if (session.setFast) session.setFast(v); },
      theme: themePref(),
      onTheme: setTheme,
    }));
  }

  /* ---------------- fim de jogo ---------------- */

  function showOver(st) {
    screen = 'over';
    destroyMap();
    destroyGame();
    ui.closeSheet();
    ui.clearToasts();
    const winner = playerById(st, st.winner) || curPlayer(st);
    const wi = st.players.indexOf(winner);
    const me = kind === 'online' ? session?.me : (humans(st).length === 1 ? humans(st)[0].id : null);
    const alive = st.players.filter((p) => p.alive !== false);
    let missionText = winner.mission?.text;
    if (!missionText) {
      if (st.mode === 'dominacao') missionText = `Conquistou todos os territórios do mapa ${mapInfo.name}.`;
      else if (alive.length === 1) missionText = 'Eliminou todos os adversários.';
      else missionText = 'Cumpriu o objetivo secreto.';
    } else if (st.mode === 'dominacao') {
      missionText = `Conquistou todos os territórios do mapa ${mapInfo.name}.`;
    }
    const counts = {};
    for (const t of mapInfo.data.TERRITORIES) counts[st.owner[t.id]] = (counts[st.owner[t.id]] || 0) + 1;
    const standings = st.players
      .map((p, i) => ({ name: p.name, color: colorHex(p.color, i), count: counts[p.id] || 0, alive: p.alive !== false && (counts[p.id] || 0) > 0 }))
      .sort((a, b) => b.count - a.count);

    let onAgain = null;
    if (kind === 'local') onAgain = () => startLocal(localCfg);
    else if (session?.isHost) onAgain = () => act(() => session.start());

    overView = ui.renderOver(root, {
      winner: { name: winner.name, color: colorHex(winner.color, wi) },
      isMe: !!me && winner.id === me,
      missionText,
      mode: st.mode,
      round: st.turn.round,
      standings,
      total: mapInfo.data.TERRITORIES.length,
      onAgain,
      againLabel: kind === 'online' ? 'Nova partida nesta sala' : 'Jogar de novo',
      next: kind !== 'online' ? null : {
        canChange: !!session?.isHost,
        maps: MAPS,
        onMap: (id) => act(() => session.setMap(id)),
        onLimit: (n) => act(() => session.setTurnLimit(n)),
        onMode: (m) => act(() => session.setMode(m)),
      },
      onHome: leave,
    });
    overView.updateNext(session?.lobby);
    if (!reducedMotion()) confetti(root.querySelector('.screen-over'), [colorHex(winner.color, wi), '#0c6b73', '#e0a21b', '#8a94a0']);
  }

  start();

  // pequena API para testes e depuração
  return {
    get screen() { return screen; },
    get state() { return shown; },
    get session() { return session; },
    get selection() { return { ...sel }; },
  };
}

/* ---------------- inicialização normal ---------------- */

if (typeof window !== 'undefined' && !window.__CONQUISTA_PREVIEW__) {
  (async () => {
    const root = document.getElementById('app');
    try {
      const [engine, net, mapMod] = await Promise.all([
        import('./engine.js'),
        import('./net.js'),
        import('./map.js'),
      ]);
      window.__conquista = boot({ engine, net, createMap: mapMod.createMap, root });
    } catch (e) {
      console.error('[main] falha ao carregar módulos', e);
      ui.renderMessage(root, {
        title: 'Não foi possível abrir o jogo',
        text: 'Recarregue a página. Se continuar, verifique a sua conexão.',
        action: 'Recarregar',
        onAction: () => location.reload(),
      });
    }
  })();
}
