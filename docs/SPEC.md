> **Documento da versão 1, mantido como histórico.** Onde houver diferença, vale a [SPEC-V2.md](SPEC-V2.md).

# Conquista das Américas — especificação v1

Jogo ORIGINAL de conquista de territórios (gênero "war game de tabuleiro"), multiplayer pelo navegador do iPhone/iPad.
Nome, mapa, regras e arte próprios. Não copiar nomes, territórios, cartas, arte ou textos do "War" (Grow) nem do "Risk" (Hasbro).
Idioma da interface: português brasileiro. Visual: minimalista moderno, tema claro, sem "cara de IA" (nada de gradiente roxo, emojis como ícones, cartões iguais com barra colorida, rótulos cinza em caixa alta).

## Arquitetura (site estático, sem build)

```
index.html          shell, carrega css/style.css e js/main.js (type=module)
css/style.css       visual (Front-end 2)
js/main.js          cola: telas, fluxo, liga UI + mapa + rede (Front-end 2)
js/ui.js            telas e HUD (Front-end 2)
js/map.js           desenho SVG do mapa e interação (Front-end 1)
js/map-geo.js       geometria do mapa (Gráficos) — gerado por tools/build-map.mjs
js/map-data.js      territórios, regiões, vizinhanças (já escrito, ver abaixo)
js/engine.js        regras puras + bot (Back-end)
js/net.js           salas multiplayer PeerJS + modo local (Back-end)
tests/*.test.mjs    node --test (Back-end + Revisão)
tools/              scripts de geração (Gráficos)
```

Tudo ES modules nativos, sem bundler, sem frameworks. Bibliotecas externas ficam copiadas no projeto, com versão fixa (PeerJS 1.5.4 em js/vendor/peerjs-1.5.4.min.js, igual ao dist/peerjs.min.js do pacote npm, carregada por <script> clássico em index.html, expõe window.Peer). Sem fontes externas: pilha de fontes do sistema.
Alvo: Safari iOS 16+ (iPhone 390x844 e iPad 820x1180), retrato e paisagem. Alvos de toque >= 44px. Sem hover-only.

## Dados do mapa (js/map-data.js)

Exporta `REGIONS` (id, nome, bônus, cor de região neutra) e `TERRITORIES` (id, nome, região, vizinhos). 29 territórios, 5 regiões. A vizinhança é simétrica e o grafo é conexo (testar).

## Regras

- 2 a 6 jogadores (humanos ou bots). Cores fixas por ordem de entrada: `PLAYER_COLORS` em map-data.js.
- Início: territórios embaralhados e distribuídos em rodízio; 1 exército em cada.
- Fase `setup`: cada jogador, na ordem, coloca `SETUP_ARMIES[n]` exércitos extras ({2:14,3:12,4:10,5:8,6:6}) em territórios seus. Uma ação `place` por vez; quando zera, passa ao próximo. Depois do último, começa a rodada 1.
- Turno: `reinforce` → `attack` (com subfase `occupy` após conquista) → `move` → próximo jogador.
- Reforço: `max(3, floor(territórios/2))` + bônus de cada região inteira controlada + troca de cartas.
- Ataque: de território seu com >= 2 exércitos para vizinho inimigo. Atacante escolhe 1..min(3, exércitos-1) dados; defensor rola min(2, exércitos) automaticamente. Compara maiores pares; empate vence a defesa. `blitz: true` repete até conquistar ou o atacante ficar com 1.
- Conquista: território passa ao atacante; fase `occupy` exige mover entre `min = dados usados na última rolagem` e `max = exércitos de origem - 1` (min limitado a max).
- Movimento: 1 movimento por turno, entre dois territórios seus ligados por caminho de territórios seus, deixando >= 1 na origem. Depois do movimento, o turno encerra automaticamente.
- Cartas: quem conquistou >= 1 território no turno ganha 1 carta ao encerrar o turno. Símbolos: `sol`, `montanha`, `onda` (proporção igual, sorteio). Troca: 3 iguais ou 3 diferentes, só na fase `reinforce`. Valores pela troca global n: 4, 6, 8, 10, 12, 15, depois +5. Com 5+ cartas no início do reforço, a troca é obrigatória antes de colocar.
- Eliminação: quem elimina herda as cartas do eliminado (se passar de 5, troca obrigatória no próximo reforço).
- Modos: `objetivos` (cada jogador recebe 1 objetivo secreto) ou `dominacao` (vence quem tiver todos os territórios).
- Objetivos (sorteados sem repetição):
  1. Controlar América do Norte e Brasil.
  2. Controlar América Central e Caribe, Norte Andino e Cone Sul.
  3. Controlar Brasil e Cone Sul.
  4. Controlar América do Norte e Norte Andino.
  5. Controlar 18 territórios.
  6. Controlar 14 territórios com pelo menos 2 exércitos em cada.
  7. Eliminar o jogador X (um por adversário; se X sair por outra mão ou for você, vira o objetivo 5).
- Vitória: checada após cada ação do jogador da vez; também vence o último vivo. Estado vira `over`, `winner` = id.

## Engine (js/engine.js) — API pura e determinística

```js
createGame({ players:[{id,name,isBot}], mode:'objetivos'|'dominacao', seed:number }) -> state
applyAction(state, playerId, action) -> { state, events }   // não muta a entrada; lança Error(msg pt-BR) se ilegal
redactFor(state, playerId) -> state  // esconde objetivos e símbolos das cartas dos outros (mantém contagem)
reinforcementsFor(state, playerId) -> { base, regions:[{id,bonus}], total }
attackTargets(state, fromId) -> [terrId]
moveTargets(state, fromId) -> [terrId]
tradeValue(state) -> number
botAction(state, playerId) -> action   // bot simples mas razoável
```

Ações:
`{type:'place', terr, n}` · `{type:'trade', cards:[i,j,k]}` (índices na mão) · `{type:'attack', from, to, dice?, blitz?}` · `{type:'occupy', n}` · `{type:'endAttack'}` · `{type:'move', from, to, n}` · `{type:'endTurn'}`

Estado (JSON puro, serializável):
```js
{ v:1, mode, seed, rng, players:[{id,name,color,isBot,alive,cards:['sol'|'montanha'|'onda'|null], mission:{id,text,targetId?}|null}],
  owner:{terr:playerId}, armies:{terr:n},
  turn:{ idx, round, phase:'setup'|'reinforce'|'attack'|'occupy'|'move'|'over', toPlace, conquered:false, pending:null|{from,to,min,max}, lastRoll:null|{a:[..],d:[..],from,to} },
  trades:0, winner:null, log:[{t, msg}] (últimas 40) }
```
Eventos (para animar): `{type:'roll', from,to,a,d,lossA,lossD}`, `{type:'conquer', terr, by}`, `{type:'eliminate', who, by}`, `{type:'card', who}`, `{type:'trade', who, value}`, `{type:'turn', who}`, `{type:'win', who}`.

## Rede (js/net.js)

```js
createHost({ name }) -> Promise<Session>        // cria sala, código de 5 letras sem ambíguas (sem I,O,0,1)
joinRoom(code, { name }) -> Promise<Session>
createLocal({ names:[..], bots:n, mode }) -> Session   // mesmo aparelho (passa-e-joga) e/ou contra bots
```
Session: `{ code, isHost, me /* playerId ou null no local */, lobby:{players:[{id,name,isBot,online}], mode}, state /* já redigido para mim */,
  on(evt, cb) /* 'lobby' | 'state' (state, events) | 'error' (msg) | 'status' ('conectando'|'online'|'reconectando'|'offline') */,
  send(action), setMode(mode), addBot(), removePlayer(id), start(), leave() }`

- PeerJS: host usa peer id `conquista-americas-v1-<CODE>`. Host é autoridade: valida com o engine e transmite estado redigido por jogador.
- Mensagens: guest→host `{t:'hello', name, token}` `{t:'act', action}`; host→guest `{t:'welcome', playerId}` `{t:'lobby', lobby}` `{t:'state', state, events}` `{t:'err', msg}`.
- Reconexão: guest guarda `token` em localStorage (try/catch); ao voltar, recupera o mesmo playerId. Host guarda a partida em localStorage e retoma após recarregar (tenta recuperar o mesmo peer id com novas tentativas).
- Bots jogam no host com atraso de ~700 ms por ação para dar para ver.
- Link de convite: `index.html#sala-<CODE>` abre direto a tela de entrar com o código preenchido.
- Jogadores ausentes não travam a partida: o host pode "passar a vez" de quem estiver offline há > 60 s (ação do host `{type:'endTurn'}` em nome dele) — expor `session.skipOffline()`.

## Mapa (js/map.js) — Front-end 1

```js
createMap(svgContainerEl, { geo, data }) -> {
  render(state, { selected, targets:[ids], myId }),  // cores por dono, número de exércitos, destaque
  onTap(cb(terrId)),
  animate(events) -> Promise,   // dados/perda/conquista discretos e rápidos (<600ms), respeita prefers-reduced-motion
  focus(terrId), resetView()
}
```
Pinça/arraste para zoom e pan no iPhone (pointer events), duplo toque para ajustar. Toque no território de forma confiável mesmo pequeno (Caribe): área de toque extra invisível no rótulo.

## Geometria (js/map-geo.js) — Gráficos

```js
export const VIEWBOX = '0 0 W H';
export const SHAPES = { [terrId]: { d:'M...', label:{x,y} } };
export const DECOR = { sea:'...', graticule:'...', links:[{a,b,d}] } // linhas pontilhadas das ligações por mar
```
Gerado a partir do Natural Earth (domínio público), projeção adequada às Américas, simplificado (arquivo final < 150 KB). Ilhas pequenas (Antilhas) ampliadas/esquematizadas e marcadas como esquemáticas.
Ligações por mar de map-data.js: groenlandia–leste-canada, groenlandia–noroeste-canada, eua-leste–cuba-antilhas, mexico-sul–cuba-antilhas, cuba-antilhas–pequenas-antilhas, pequenas-antilhas–venezuela.

## UI (js/ui.js, js/main.js, css/style.css) — Front-end 2

Telas: Início (Criar sala · Entrar com código · Jogar neste aparelho · Contra o computador), Sala de espera (código grande, Copiar link, Compartilhar via navigator.share quando existir, lista de jogadores com cor, adicionar bot, escolher modo, Começar), Jogo (mapa ocupa a tela; barra superior com jogador da vez e fase; painel inferior contextual com a ação da fase; gaveta de cartas; botão "Meu objetivo"; histórico), Fim de jogo.
Fluxo por toque: reforço = tocar território seu (+1, segurar ou botão +5/Tudo); ataque = tocar origem, depois alvo destacado, painel com dados 1-3, Atacar e Ataque rápido; ocupar = controle deslizante; mover = origem, destino, controle deslizante.
Modo mesmo aparelho: tela "Passe para <nome>" entre turnos humanos, objetivo só aparece depois de tocar em "Ver objetivo".
