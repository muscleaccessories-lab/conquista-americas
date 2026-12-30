# Versão 2: regras clássicas do gênero, efeitos e vários mapas

Vale sobre SPEC.md, NOTAS-BACKEND.md e REVISAO-DADOS.md onde houver diferença. O que não é citado continua igual
(rede, segurança, reconexão, redação de segredos, telas).
O jogo usa mecânicas clássicas do gênero, mas nome, mapas, divisão de territórios, arte, textos, sons e ícones são NOSSOS.
Proibido copiar texto de manual, lista de territórios, lista de objetivos, formas das cartas, logotipo, cores de marca ou visual do War (Grow) ou Risk.

## Regras (fonte de verdade)

R1. 3 a 6 jogadores é o recomendado; 2 continua permitido (mostrar "melhor com 3 ou mais"). Ordem dos jogadores sorteada no início.
R2. Territórios sorteados em rodízio, 1 exército em cada. NÃO existe mais fase `setup` nem exércitos extras iniciais.
R3. Rodada 1: cada jogador recebe os exércitos normais e só coloca. Sem ataque, sem movimento e sem carta. Depois de colocar, a vez passa (a tela pede confirmação antes do último envio).
R4. Exércitos por turno = floor(territórios / 2), mínimo 3. São livres: vão em qualquer território seu.
R5. Bônus de região inteira: esses exércitos SÓ podem ser colocados naquela região. Valem no início do turno. O bônus de cada região fica nos dados do mapa.
R6. Ataque: origem sua com 2+ exércitos contra vizinho inimigo. Ataque rola 1 a min(3, exércitos-1) dados. DEFESA ROLA min(3, exércitos) DADOS.
    Comparar maior com maior, segundo com segundo, terceiro com terceiro (só os pares existentes). Empate vence a defesa. Cada par perdido custa 1 exército.
R7. Conquista: passam de 1 até o número de dados usados no último ataque (máximo 3), sempre deixando 1 na origem. Exércitos que passaram podem seguir atacando.
R8. Vários ataques por turno, de qualquer território seu. Ataque contínuo repete R6 até conquistar ou o atacante ficar com 1.
R9. Movimento (depois dos ataques): VÁRIOS movimentos, só entre territórios seus VIZINHOS, deixando 1 na origem. Cada exército anda no máximo uma vez por turno:
    exército que chegou por movimento não pode sair de novo no mesmo turno. Controlar em `turn.arrived = {terr:n}`; podem sair de T no máximo min(armies[T]-1, armies[T]-arrived[T]).
    Exércitos que ocuparam um território conquistado (R7) NÃO contam como movidos.
R10. Carta: conquistou 1+ território no turno, ganha 1 carta ao encerrar. O baralho tem 1 carta por território, cada uma com um símbolo nosso (sol, montanha, onda em proporção igual), + 2 coringas.
    Carta = {terr:id|null, sym:'sol'|'montanha'|'onda'|'coringa'}. Trocadas vão para o descarte; baralho vazio reembaralha o descarte.
R11. Troca: 3 símbolos iguais, 3 diferentes, ou qualquer combinação com coringa que forme uma delas. Só no início do seu turno (fase reinforce, antes de acabar de colocar). Pode trocar mais de uma vez.
    Valores globais por ordem de troca: 4, 6, 8, 10, 12, 15, 20, 25, ... (+5). Exércitos da troca são livres.
    Para cada carta trocada cujo território é seu: +2 exércitos direto nesse território.
    Com 5+ cartas a troca é obrigatória antes de colocar.
R12. Eliminação: quem elimina herda as cartas. Se passar de 5, troca no próximo reforço (R11).
R13. Objetivos secretos, próprios de cada mapa (dados do mapa), de quatro tipos: conquistar regiões específicas; regiões específicas + mais 1 região à escolha;
    ter N territórios (N ≈ 57% do mapa); ter M territórios com 2+ exércitos em cada (M ≈ 43%); eliminar um jogador. Se o alvo é você, não existe ou foi eliminado por outro: vira "ter N territórios".
    Os ajustes para 2 e 3 jogadores da v1 podem ficar se a simulação mostrar necessidade.
R14. Vitória é verificada após cada ação do jogador da vez, a partir da rodada 2. Modo dominação igual.
R15. Tempo por turno opcional (anfitrião escolhe: sem limite, 60 s, 90 s, 120 s). Ao acabar, o anfitrião força o fim do turno. Relógio mostrado a todos; `turn.deadline` vai na mensagem de rede, não no engine.

Campos novos no estado: `v:2, mapId, turn:{ free:n, regional:{regionId:n}, arrived:{}, ... }`, `deck`, `discard` (redigidos). `turn.toPlace` = free + soma(regional), para a UI.
`place`: num território da região com bônus pendente usa primeiro o regional; o resto sai do livre.
Partidas salvas `v:1` são descartadas sem erro.

## Mapas

`js/maps/index.js` exporta `MAPS = [{ id, name, desc, data, loadGeo }]` e `getMap(id)`. `loadGeo()` é import dinâmico do -geo.js.
`js/maps/<id>-data.js`: `REGIONS` (id,name,bonus,tint), `TERRITORIES` (id,name,region,adj), `SEA_LINKS`, `MISSIONS` (tipos de R13: `{id, type:'regions', regions:[..], extra:0|1}`).
`js/maps/<id>-geo.js`: `VIEWBOX, SHAPES, DECOR` (formato da v1). O viewBox pode ser largo (Mundo).
Constantes comuns (cores, símbolos, valores de troca) em `js/constants.js`.
Mapas: `americas` (29, existe), `mundo` (36 a 40, divisão própria), `brasil` (27 unidades da federação, 5 regiões), `corpo` (Corpo Humano: ~28 órgãos/estruturas em regiões por sistema, desenho esquemático próprio e anatomicamente coerente).
O anfitrião escolhe o mapa na sala de espera; o modo local, na configuração.

## Efeitos e fluidez

- Dados grandes que rolam (CSS 3D ou SVG), param no valor, e mostram os pares comparados com quem venceu cada um. Ataque de uma cor, defesa de outra.
- Batalha no mapa: seta da origem ao alvo, tropas avançando, tremor curto proporcional à perda, número de perdas subindo, onda de cor na conquista, brilho ao fechar uma região, comemoração na vitória.
- Reforço: ficha caindo no território com pequeno salto; bônus regional destaca só a região permitida.
- Sons próprios sintetizados em WebAudio (sem arquivos): dado, golpe, conquista, carta, sua vez, vitória. Botão de som lembrado; começa a tocar só após um toque (iPhone).
- Velocidade: normal ou rápida. Efeito nunca bloqueia o toque por mais de ~1,2 s; tocar na tela pula a animação. `prefers-reduced-motion` desliga tremor e movimento.
- 60 quadros: animar só transform e opacity.
- Folha "Como jogar" curta com as regras acima em palavras nossas, e chance de vitória do ataque no painel (cálculo exato ou tabela).

Referências de "game feel" (skill game-feel, repositório gamedev-skills/awesome-gamedev-agent-skills, Apache-2.0; reimplementar, não copiar código):
2 a 3 respostas por evento; curvas com desaceleração, nunca lineares; três níveis (pequeno, médio, grande): tremor 0,15 / 0,4 / 0,8 com decaimento 1,2/s e deslocamento proporcional ao quadrado;
pausa de impacto 0 / 50 / 120 ms; 0 / 6 / 30 partículas; "pop" que volta em ~180 ms. Ações rotineiras ficam no nível pequeno.

## Ajustes de 30/dez (primeira rodada de feedback)
- Limites das regiões: `js/regions.js` calcula as fronteiras da geometria; linha escura por terra, contorno colorido na costa e plaquinha com nome e bônus (toque destaca a região). Lista completa em Mais opções, Regiões e bônus.
- O painel mostra a conta do turno: territórios ÷ 2, regiões completas e cartas (`turn.traded`).
- Tocar no mapa no reforço só escolhe; os exércitos entram em Colocar. A ação `place` leva `of` (quanto a tela mostrava faltando) e é recusada se a conta mudou.
- Passar a vez sempre pede confirmação, menos quando o relógio esgota.
