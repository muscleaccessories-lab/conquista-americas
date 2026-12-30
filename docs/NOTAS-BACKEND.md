# Notas do back-end (engine.js e net.js)

Decisões tomadas onde a SPEC era omissa ou ambígua:

1. **Estado:** campos extras `seq` (número de ações aplicadas, usado em `log[].t`), `players[].colorId` (id da cor; `color` é o hex) e `players[].eliminatedBy`.
2. **Reforço:** quando `toPlace` chega a 0, a fase passa sozinha para `attack`. Não existe ação "terminar reforço". Troque as cartas antes de colocar o último exército.
3. **Troca obrigatória:** enquanto a mão tiver 5 cartas ou mais, `place` é recusado no reforço. Com 5 cartas e 3 símbolos sempre existe uma troca válida.
4. **`endTurn` normal** só vale nas fases `attack` e `move`. **`{type:'endTurn', force:true}`** vale em qualquer fase: distribui os exércitos que faltam pelas fronteiras, ocupa com o mínimo e passa a vez. É o que `skipOffline()` usa e também a rede de segurança dos bots.
5. **Objetivos** só são checados depois do posicionamento inicial (fase `setup`). Com 2 jogadores, o objetivo 6 fica fora do sorteio, porque sairia cumprido logo após o posicionamento. O objetivo 7 sorteado contra si mesmo vira o 5, e por isso o 5 pode se repetir.
6. **Vitória durante `occupy`:** a ocupação mínima é aplicada automaticamente para o estado final ficar coerente.
7. **`redactFor`** também zera `rng` e `seed`, para os convidados não preverem os dados. Na fase `over` revela tudo.
8. **Rede:** mensagens extras `ping`/`pong` (batimento a cada 4 s; 15 s sem resposta = conexão caída) e `kick` (removido pelo anfitrião ou substituído por outra aba: o convidado não tenta reconectar). O convidado gera o próprio token e o manda no `hello`.
9. **`removePlayer(id)` depois de começar:** o computador assume o lugar do jogador.
10. **`createHost({ name, resume = true })`:** se houver partida salva (menos de 24 h, não terminada), reabre a mesma sala e a mesma partida. `resume:false` força uma sala nova. `leave()` apaga a partida salva. Extras exportados: `savedHostGame()`, `clearSavedHostGame()`, `lastRoom()`, `normalizeCode()` (aceita o link `#sala-XXXXX`).
11. **`createLocal`** cria e já começa a partida (`start()` não faz nada). `me` é `null`, como manda a SPEC. O campo extra `session.viewer` diz de quem são os segredos (objetivo e cartas) visíveis em `session.state`: o jogador humano da vez ou, durante a vez de um bot, o último humano que jogou.
12. **Transporte trocável:** `createHost`/`joinRoom` aceitam `{ transport }` com a interface descrita em `net.js` (`listen`/`connect`). Os testes usam um transporte em memória.
13. **Testes:** no Node 22, `node --test tests/` não expande diretórios. Por isso `tests/index.js` carrega todos os `tests/*.test.mjs`. `node --test` sem argumentos também funciona.
14. **Ritmo:** com 2 jogadores no modo objetivos, as partidas de bots duram cerca de 3 rodadas (mapa pequeno, objetivo de 18 de 29 territórios). Vale a revisão de dados avaliar.
