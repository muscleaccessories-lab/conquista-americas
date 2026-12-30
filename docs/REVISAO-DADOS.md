> **Documento da versão 1, mantido como histórico.** Onde houver diferença, vale a [SPEC-V2.md](SPEC-V2.md).

# Revisão de dados

Testes novos em `tests/data-review.test.mjs`. Rodar com `node --test` na raiz (37 testes, cerca de 5 s).

## 1. Mapa

- **Vizinhanças x desenho.** O teste lê os contornos de `js/map-geo.js` e mede a distância entre os vértices de cada par de territórios (menos de 3 unidades = fronteira). Resultado: nenhum par encosta no desenho sem ser vizinho, e todo vizinho por terra tem fronteira desenhada. As 6 ligações de `SEA_LINKS` são vizinhanças reais. Pequenas Antilhas e Venezuela também encostam no desenho, por causa de Trinidad ampliada, mas já são vizinhas. **Nenhuma vizinhança precisou mudar.**
- **Nomes.** Todos em português e com acento correto (Groenlândia, Canadá, México, Colômbia, Bolívia, Patagônia, América). Não há nome repetido. Ressalva de geografia, que não muda o jogo: a Bolívia está no Cone Sul.
- **Bônus das regiões.** Critério usado: territórios de fronteira, isto é, os que têm vizinho em outra região.

| Região | Territórios | Fronteiras | Ligações de entrada | Bônus antes | Bônus depois |
|---|---|---|---|---|---|
| América do Norte | 8 | 3 | 3 | 5 | 5 |
| América Central e Caribe | 5 | 4 | 5 | 3 | 3 |
| Norte Andino | 5 | 4 | 8 | 2 | **3** |
| Brasil | 5 | 3 | 10 | 3 | 3 |
| Cone Sul | 6 | 5 | 8 | 3 | **4** |

O Norte Andino e o Cone Sul pagavam pouco para tantas fronteiras. O teste exige bônus de pelo menos 3/4 das fronteiras e entre 2 e 6.

## 2. Dados

As probabilidades exatas foram calculadas por enumeração e conferem com a tabela clássica: no 3x2 o atacante perde 0, 1 ou 2 exércitos em 37,2%, 33,6% e 29,3% das rolagens. Nos casos 1x1, 2x1, 3x1, 1x2, 2x2 e 3x2 foram feitas 12 000 rolagens do engine para cada um. Todas ficaram dentro de 4 desvios-padrão do valor teórico. O empate vai para a defesa, a comparação é feita pelos maiores pares e as faces saem uniformes. **Nenhuma correção foi necessária.**

## 3. Equilíbrio (bots, 400 partidas por configuração)

| Configuração | Rodadas (mediana / média) antes | Depois | 1º jogador vence, antes | Depois |
|---|---|---|---|---|
| Objetivos, 2 jogadores | 3 / 3,4 | **6 / 6,0** | 86% | **73%** |
| Objetivos, 3 jogadores | 4 / 4,7 | **6 / 6,4** | 40% | **37%** |
| Objetivos, 4 jogadores | 5 / 5,6 | 6 / 6,5 | 32% | 29% |
| Objetivos, 5 e 6 jogadores | 5 / 5,7 | 6 / 6,7 | 18–21% | 17–23% |
| Dominação, 2 jogadores | 6 / 6,0 | 7 / 7,5 | 83% | 72% |
| Dominação, 3 jogadores | 7 / 7,3 | 8 / 8,1 | 48% | 45% |
| Dominação, 4 a 6 jogadores | 8–9 | 8–10 | 38% / 25% / 18% | 31% / 21% / 17% |

Objetivos rápidos demais, antes (2 jogadores): "18 territórios" era cumprido em média na rodada 1,5, porque cada jogador já começa com 14 ou 15. "Brasil e Cone Sul" (só 11 territórios) era cumprido na rodada 2,3. Depois, com 2 jogadores, nenhum objetivo vence em média antes da rodada 4,8. Entre os objetivos 1 a 5, quem tem o objetivo vence de 38% a 61% das vezes.

### O que mudou

1. **Objetivos de contagem escalam por número de jogadores.** Objetivo 5: 24 territórios (2 jogadores), 21 (3), 18 (4 a 6). Objetivo 6: 20 (2), 17 (3), 14 (4 a 6). O objetivo 6 voltou ao sorteio com 2 jogadores, porque não sai mais cumprido logo após o posicionamento.
2. **Objetivos de região exigem um total mínimo de territórios** quando há poucos jogadores. O texto diz "…, com pelo menos N territórios no total.". Com 2 jogadores, o primeiro a atacar chega a uns 19 territórios no primeiro turno de ataque. Valores: objetivos 1, 2 e 4 pedem 20 com 2 jogadores, e 1 e 4 pedem 16 com 3. O objetivo 3 (Brasil e Cone Sul) pede 20, 16 e 14 com 2, 3 e 4 a 6 jogadores.
3. **Rodada 1 só tem reforço.** Depois de colocar os exércitos, a fase vai direto para `move`, sem passar por `attack`. Um ataque recusado diz "Na primeira rodada não há ataques: só reforço e movimento.".
4. **Compensação da ordem.** No posicionamento inicial, o jogador na posição i recebe `i × SETUP_POSITION_BONUS[n]` exércitos a mais (`{2:4, 3:1, 4:1, 5:0, 6:0}`, em `map-data.js`). Função exportada: `setupArmiesFor(n, i)`.
5. Bônus do Norte Andino de 2 para 3 e do Cone Sul de 3 para 4.
6. Textos dos objetivos gerados com o número certo para o número de jogadores. Exports novos: `missionCount`, `missionTotal`, `setupArmiesFor`. A API antiga não mudou.

### Limites conhecidos

- Com 2 jogadores, a vantagem de começar continua alta com bots (cerca de 72%). É vantagem de ritmo: os bots empilham tudo num território e o primeiro a atacar varre os territórios de 1 exército. Dar mais exércitos ao segundo jogador rende pouco: com +6, a taxa só cai para cerca de 65%. É preciso testar com pessoas.
- O objetivo 6 quase nunca é cumprido por bots (0 a 3%), porque o bot deixa rastros de 1 exército. Com humanos ele é viável. Melhorar o bot para esse objetivo é tarefa do back-end.
- Com 5 e 6 jogadores, o objetivo 2 (três regiões) vence pouco (4 a 7%) e o objetivo 7 vence muito (22%). Não foi mexido.

## 4. Integridade do estado

O teste de propriedade joga 120 partidas (2 a 6 jogadores, os dois modos) com mistura de ações de bot, ações aleatórias válidas, ações inválidas e `endTurn` forçado. Depois de cada ação ele confere:

- todo território tem dono vivo e pelo menos 1 exército;
- a soma das cartas na mão é igual às cartas ganhas menos 3 por troca;
- eliminado não tem cartas, não tem a vez e qualquer ação dele é recusada;
- o log tem no máximo 40 entradas;
- os limites da ocupação estão coerentes;
- um ataque só tira exércitos pelos dados;
- uma ação recusada não muda o estado.

**Bug encontrado e corrigido.** Entre a conquista e o `occupy`, o território conquistado ficava com **0 exércitos**, e esse estado ia para todos os jogadores. Agora o mínimo de ocupação já entra no território na conquista. `occupy n` mantém o mesmo significado: n é o total que passa, entre min e max. O resultado final é idêntico.

## Testes antigos atualizados (mudanças de regra intencionais)

Em `tests/engine.test.mjs`:

- `midGame` começa na rodada 2.
- O 2º e o 3º jogadores recebem 13 e 14 exércitos no posicionamento com 3 jogadores.
- O bônus do Norte Andino passou a ser 3.
- Os objetivos 1 a 6 são testados com 4 jogadores.
- O 2 jogadores não exclui mais o objetivo 6.
- Na conquista, o mínimo já sai da origem.

Fora do `node --test`, o roteiro `tests/ui-e2e.cjs` espera a fase `attack` logo após o reforço da rodada 1. Agora a fase é `move`, então o front-end precisa ajustar esse roteiro.
