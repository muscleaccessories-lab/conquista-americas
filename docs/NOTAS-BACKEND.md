# Notas do back-end (engine.js e net.js)

Regras da versão 2: `docs/SPEC-V2.md`. O que muda nos objetivos, nas fases e na rede está na seção "Versão 2", no fim.

Decisões tomadas onde a SPEC era omissa ou ambígua:

1. **Estado:** campos extras `seq` (número de ações aplicadas, usado em `log[].t`), `players[].colorId` (id da cor; `color` é o hex) e `players[].eliminatedBy`.
2. **Reforço:** quando `toPlace` chega a 0, a fase passa sozinha para `attack` (na rodada 1, a vez passa ao próximo). Não existe ação "terminar reforço". Troque as cartas antes de colocar o último exército.
3. **Troca obrigatória:** enquanto a mão tiver 5 cartas ou mais, `place` é recusado no reforço. Com 5 cartas sempre existe uma troca válida.
4. **`endTurn` normal** só vale nas fases `attack` e `move`. **`{type:'endTurn', force:true}`** vale em qualquer fase: faz a troca obrigatória, coloca os exércitos que faltam nas fronteiras (respeitando o bônus de região), ocupa com 1 e passa a vez. É o que o relógio e `skipOffline()` usam, e também a rede de segurança dos bots. Ação com a chave `force` vinda do convidado ou de `session.send` (anfitrião e modo local) é recusada com "Ação não permitida.". O engine só aceita ação que seja objeto simples e com `type` próprio da tabela de ações (`Object.hasOwn`).
5. **Objetivos** só são checados da rodada 2 em diante e na ação do jogador da vez. "Eliminar" sorteado contra si mesmo vira o de N territórios, e por isso ele pode se repetir.
6. **Conquista:** o território já recebe 1 exército na hora; `occupy` com `n` de 1 a 3 diz o total que entra. Quem atacou com 1 dado não passa pela fase `occupy`. Vitória na conquista fecha o jogo com esse 1.
7. **`redactFor`** também zera `rng`, `deck` e `discard`, para os convidados não preverem dados nem cartas. Na fase `over` revela as cartas e os objetivos de todos.
8. **Rede:** mensagens extras `ping`/`pong` (batimento a cada 4 s; 15 s sem resposta = conexão caída), `kick` com `reason` (`removed`: removido pelo anfitrião; `replaced`: entrou por outra aba; `closed`: o anfitrião fechou a sala) e `bye` (convidado saiu da sala de espera: o anfitrião libera o lugar). Depois de um `kick` o convidado não tenta reconectar e a sessão emite o evento extra `kicked` ({ msg, reason }). O convidado gera o próprio token e o manda no `hello`; só um `hello` por conexão é aceito.
   - **Lugar guardado do convidado:** o token é gravado só depois do `welcome`; sair pelo menu com a partida em andamento mantém o token e a sala salva; o salvo é apagado no fim da partida, ao sair da sala de espera e quando removido. `clearLastRoom()` apaga o salvo.
   - **Limites do anfitrião** (`createHost({ limits })`): 20 mensagens/s por conexão (o excesso é ignorado; 3 segundos seguidos assim fecham a conexão), mensagem de até 8 KB, `hello` em até 10 s e no máximo 12 conexões simultâneas.
   - **Reconexão:** o convidado tenta por 5 min (`joinRoom(code, { reconnectWindowMs })`); depois fica `offline` e a interface mostra "Reconectar" (`session.reconnect()`). Voltar do segundo plano (`visibilitychange`, `pageshow`) ou a rede voltar (`online`) também reconecta. A sala do anfitrião, se cair do servidor PeerJS, tenta de novo com espera crescente (2 s até 30 s) e recria o peer se ele for destruído.
   - **Nova partida nesta sala:** `start()` com a partida anterior em `over` recria o jogo com os mesmos jogadores.
   - **Anfitrião sai:** ver "Troca de dono" no fim. Sem herdeiro, manda `kick` (`closed`) a todos e fecha as conexões 300 ms depois.
9. **`removePlayer(id)` depois de começar:** o computador assume o lugar do jogador.
10. **`createHost({ name, resume = true })`:** se houver partida salva (menos de 24 h, não terminada), reabre a mesma sala e a mesma partida. `resume:false` força uma sala nova. `leave()` do anfitrião apaga a partida salva. Extras exportados: `savedHostGame()`, `clearSavedHostGame()`, `lastRoom()`, `normalizeCode()` (aceita o link `#sala-XXXXX`).
11. **`createLocal`** cria e já começa a partida (`start()` não faz nada). `me` é `null`, como manda a SPEC. O campo extra `session.viewer` diz de quem são os segredos (objetivo e cartas) visíveis em `session.state`: o jogador humano da vez ou, durante a vez de um bot, o último humano que jogou.
12. **PeerJS** fica em `js/vendor/peerjs-1.5.4.min.js` (cópia idêntica ao `dist/peerjs.min.js` do pacote npm 1.5.4, conferido pelo hash do pacote). **Transporte trocável:** `createHost`/`joinRoom` aceitam `{ transport }` com a interface descrita em `net.js` (`listen`/`connect`). Os testes usam um transporte em memória.
13. **Testes:** no Node 22, `node --test tests/` não expande diretórios. Por isso `tests/index.js` carrega todos os `tests/*.test.mjs`. `node --test` sem argumentos também funciona.

## Versão 2

1. **Estado e sala:** `state.v` é 2 e o prefixo da sala é `conquista-americas-v2-`. Salvo sem `v: 2`, com mapa desconhecido ou estragado é descartado sem erro. O convidado recusa estado de outra versão ou de mapa que não tem.
2. **Ordem de jogar:** sorteada no `createGame` (`players` já vem na ordem sorteada); a cor segue a ordem de entrada na sala. Os territórios que sobram na divisão vão para quem joga por último, o que reduz a vantagem de quem começa.
3. **Reforço regional:** `turn.free`, `turn.regional` e `turn.toPlace` (soma). `place` gasta primeiro o bônus da região do território.
4. **Movimento:** `turn.arrived[terr]` conta quem chegou no turno. Podem sair `min(exércitos - 1, exércitos - arrived)`. Mover na fase `attack` encerra os ataques.
5. **Desvio da SPEC-V2, só com 2 jogadores:** os números dos objetivos sobem (`SCALE_2P`: 83% do mapa, 69% com 2 exércitos, e mínimo de 69% nos de região). Sem isso, 29% das partidas de bots acabavam na rodada 2. De 3 a 6 jogadores valem os números da SPEC.
6. **Bots:** planejam por pilha (`campaign`: quais vizinhos uma pilha toma em sequência e quanto isso vale), pesam o risco do que fica descoberto e movem a fronteira. Os pesos estão em `BOT` (engine.js), ajustados por simulação; contra os bots anteriores vencem perto de 60% com 4 e 6 jogadores e 68% com 2 (metade novos, metade antigos; 50% seria empate). Não olham cartas nem objetivos dos outros. A partir da rodada 12 atacam cada vez com menos exigência, para duas pilhas enormes não ficarem paradas frente a frente. As partidas sempre terminam.
7. **Chance de conquista:** `conquerChance(a, d, dados = 3)` supõe atacar até o fim com o número de dados escolhido (menos quando a origem não tem para tanto). É exata (programação dinâmica memorizada) até 300 exércitos de cada lado; acima, usa uma aproximação normal com erro abaixo de 0,6 ponto (598 contra 320 = 84,4%). O ataque contínuo (`blitz`) também mantém os dados escolhidos, para o número mostrado valer para os dois botões.
8. **Relógio:** fica no anfitrião. A mensagem de estado leva `left` (ms restantes) e cada aparelho calcula `state.turn.deadline` no próprio horário, para relógios diferentes não atrapalharem. No fim: evento `timeout` e `endTurn` forçado. Bots não têm prazo. Ao retomar uma partida salva, o turno recomeça com o tempo cheio. No mesmo aparelho com 2 ou mais pessoas, o tempo só anda depois de `session.beginTurn()` (na confirmação da passagem ou, se só resta um humano vivo, no começo da vez dele).
9. **Tamanho das mensagens:** `packState` mantém o estado abaixo de 14 KB. Um ataque contínuo manda as 6 últimas rolagens e um evento `rolls` com a soma das anteriores; se ainda não couber, o histórico encurta.
10. **Eventos:** `place{who,terr,n}`, `trade{who,value,bonus}`, `roll`, `rolls`, `conquer{terr,from,by,prev}`, `region{region,by}`, `eliminate`, `occupy` e `move{who,from,to,n}`, `card`, `turn`, `timeout`, `win`.
11. **Sorteio:** `state.rng` são 4 inteiros de 32 bits (sfc32), semeados com 128 bits de `crypto.getRandomValues` no anfitrião e no modo local. `createGame({ seed })` aceita também um número, para testes. Salvo com o sorteio antigo é descartado sem erro.
12. **Anfitrião em segundo plano:** se o aparelho ficou parado mais de 5 s e o turno venceu (ou está para vencer), ele ganha 15 s de folga e todos recebem o prazo novo.
13. **Entre partidas:** com a partida em `over`, `setMap`, `setTurnLimit` e `setMode` voltam a valer; `start()` usa a escolha nova.
14. **Objetivo trocado:** quando outro elimina o alvo, a missão nova leva `lostTarget` (nome do alvo). Não há evento, porque eventos vão para todos; a missão só vai para o dono.
15. **Testes de tela:** `node tests/ui-e2e.cjs` (regras reais, rede e mapa falsos; `SO=paisagem` roda um fluxo só), `node tests/ui-real.cjs [mapa] [aparelho]` (tudo real, 4 mapas em iPhone, iPad e PC) e `node tests/map-demo.mjs` (gestos e toque em todos os mapas).

## Entrada nas salas (30/dez)
- O TURN gratuito embutido no PeerJS foi desligado pelos mantenedores; sem ele, redes diferentes (4G, roteador fechado) não se conectavam.
- `createRoomTransport` (net.js) tenta a conexão direta e, em 2,5 s ou no primeiro erro, também o caminho reserva (`js/relay.js`): MQTT via WebSocket em servidores públicos, com o conteúdo cifrado. Fica a primeira que abrir.
- Anfitrião que sai do navegador some do servidor de salas; ao voltar, registra a sala de novo (`wake`). O convidado insiste por até 75 s.
- Teste pela internet de verdade: `node tests/net-real.cjs direto|reserva|fora [url]`.

## Troca de dono, conversa e resumo (30/dez)
- **Cópia da partida:** a cada mudança o anfitrião manda `backup` { rank, data } aos dois primeiros convidados conectados: estado completo, lugares e tokens. Quem abrir as ferramentas do navegador nesses aparelhos consegue ler cartas e objetivos dos outros, como o anfitrião sempre pôde. Foi a escolha para a partida não depender de um aparelho só, sem servidor.
- **Assumir:** a oferta aparece ao 1º reserva quando, com o aparelho dele acordado, passaram 30 s da queda (que já leva 15 s de silêncio) e duas buscas não acharam a sala; o 2º espera 60 s. Dormir ou voltar do segundo plano zera a conta. Só vale se a cópia for exatamente a última jogada vista, e `session.takeOver()` ainda confere uma última vez se a sala respondeu.
- **Época:** a sala assumida muda de endereço (`…-CODIGO-1`, `-2`…), com o mesmo código para as pessoas. Quem reconecta procura sempre o atual e o seguinte e, em rodízio, os 7 depois deles e os anteriores (a sala volta atrás quando a partida de lá está mais adiantada). Cópia com `seq` menor que o já visto é recusada: assumir nunca volta a partida atrás para quem viu mais.
- **Prova:** quem já tem lugar manda `who` { pid, n }; a sala responde `here` com um resumo SHA-256 que só quem conhece o token daquele lugar faz, e recebe outro no `hello`. O token só viaja na primeira entrada. Sala sem prova é ignorada durante a partida, em qualquer endereço.
- **Duas salas da mesma partida** (`gid`): com alguém fora, o dono confere os endereços vizinhos (20 s, dobrando até 2 min). Fica a de `seq` maior; no empate, a época maior. A outra emite `moved` e o dono dela entra como convidado, no próprio lugar.
- **Sair pelo menu** com a partida andando: `inherit` ao reserva que deu sinal há menos tempo; sem `got` em 2,5 s, tenta o outro. Confirmado, os demais recebem `moved`. Se ninguém confirmar, a partida continua salva no aparelho do dono. `leave({ closeRoom: true })` fecha para todos. `session.heir` é o nome de quem herda.
- **Conversa:** `session.chat(texto)` e `session.react(emoji)`; o anfitrião valida (140 caracteres, reações de `REACTIONS`, 5 a cada 8 s), dá o id e reenvia `chat` { items }. Fica só na memória, últimas 40.
- **Resumo da espera:** `js/recap.js` compara o estado do fim da sua vez com o do começo da próxima. O histórico agrupa por vez (`log` com `turn`/`round`) e cada batalha é uma linha com as perdas.
- **Testes:** `tests/net-takeover.test.mjs`, `tests/recap.test.mjs`, `node tests/ui-sala.cjs` (telas) e `node tests/net-real-dono.cjs direto|reserva [url]` (internet de verdade, três aparelhos).

## Truques do dono da sala (30/dez)
- Brincadeira pedida para o dono da sala. Cinco toques no símbolo da tela inicial pedem o código; o repositório só tem o resumo dele (`js/truques.js`). Liberado, "Truques" aparece no menu da partida de quem é dono da sala ou joga sozinho com o computador.
- `applyTrick` (engine.js) só é chamado pelo anfitrião e pelo modo local: não é uma ação, então convidado nenhum consegue mandar. `state.tricks` nunca sai do aparelho: `redactFor` e `packBackup` o retiram, e quem assume a sala começa sem truques. `turn.trick` vai só para o jogador da vez, para a conta do reforço dele bater.
- Testes: `tests/truques.test.mjs`, `tests/net-takeover.test.mjs` e `node tests/ui-truques.cjs` (com `CODIGO="..."` testa também o código certo).
