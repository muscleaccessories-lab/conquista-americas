---
name: graficos-do-cenario
description: Use ao criar ou alterar qualquer gráfico do cenário do jogo Conquista das Américas (mapas Américas, Mundo, Brasil e Corpo Humano, territórios, ilhas, rótulos, ligações por mar, cores, ícones de exército, dados e cartas) e antes de entregar uma mudança visual do tabuleiro.
---

# Gráficos do cenário: Conquista das Américas

## Quando usar

- Criar um mapa novo ou mudar territórios, projeção, enquadramento e nível de detalhe.
- Ajustar áreas pequenas, rótulos (número de exércitos) ou ligações pontilhadas.
- Criar ou trocar paleta, ícones de exército, dados ou cartas.
- Revisar uma tela do jogo antes de entregar.

## Arquivos

| Papel | Arquivo |
|---|---|
| Dados (fonte da verdade, à mão) | `js/maps/<id>-data.js`: `REGIONS`, `TERRITORIES`, `SEA_LINKS`, `MISSIONS` |
| Desenho (gerado, nunca editar) | `js/maps/<id>-geo.js`: `VIEWBOX`, `SHAPES`, `DECOR` |
| Catálogo | `js/maps/index.js` |
| Geradores | `tools/build-americas.mjs`, `build-mundo.mjs`, `build-brasil.mjs`, `build-corpo.mjs` |
| Funções comuns | `tools/lib/geo.mjs` (união, cartograma, rótulo, ligação, escrita) |
| Prévia e teste | `tools/render-preview.mjs`, `tests/maps.test.mjs` |

## Como criar um mapa novo

1. **Dados.** Divisão, nomes e vizinhança próprios (nada de War ou Risk). Bônus perto de
   `0,4 x territórios + 0,6 x territórios de fronteira`. De 4 a 6 objetivos, cada um pedindo 40 a 55% do mapa.
2. **Gerador.** Copie `build-brasil.mjs` (mapa geográfico) ou `build-corpo.mjs` (desenho livre).
3. **Vizinhança.** Rode com `DEBUG=1`: o gerador lista as fronteiras desenhadas com o comprimento.
   Fronteira desenhada e lista `adj` têm de ser iguais; o que não encosta vai para `SEA_LINKS`.
   Contato minúsculo ou de um só ponto confunde: mude o agrupamento ou alongue a divisa e declare.
4. **Prévia, teste e catálogo** (checklist no fim). Só registre em `index.js` com tudo verde.

## Mapas geográficos (Américas, Mundo, Brasil)

1. **Dados de domínio público.** Natural Earth 1:10m admin-1, baixado para `tools/cache/` e lido só com
   `JSON.parse` (dado não confiável). Um único conjunto garante fronteiras idênticas entre vizinhos.
2. **Agrupamento.** `assign()` liga cada estado ou província a um território. No Mundo a lógica é física
   (bacias, planaltos, arcos de ilhas), não política.
3. **Projeção.** Américas: Lambert azimutal girada 12°, em retrato. Mundo: Natural Earth (Patterson)
   esticada, com o corte no estreito de Bering e as Américas trazidas para leste. Brasil: Lambert azimutal.
4. **União e simplificação.** topojson: `mergedTopology` une sem contornos internos e `simplifyToBudget`
   busca o limiar que cabe no orçamento (limite rígido de 150 KB por arquivo).
5. **Ampliação esquemática.** Mundo e Brasil usam `cartogram()` (Dougenik): cresce o que é pequeno e
   encolhe o que é grande sem romper fronteiras. Preferir isso a linhas de chamada: o território
   continua no lugar e tocável. Áreas-alvo em `FLOOR` (Brasil) e `BOOST` (Mundo). Nas Américas, as
   Antilhas são ampliadas ilha a ilha. Toda ampliação é declarada no cabeçalho do arquivo gerado.
6. **Rótulo.** Polo de inacessibilidade do maior polígono; `LABEL` ou `LABEL_NEAR` puxa para um ponto preferido.
7. **Ligações.** Cada par de `SEA_LINKS` tem uma referência (lon, lat) de cada lado em `LINKS` ou
   `LINK_HINTS`. Pacífico a Lena e Amur sai por uma borda do mapa e entra pela outra.

## Corpo Humano (desenho próprio)

- Silhueta e núcleo de cada órgão são curvas definidas por pontos no próprio script. Nunca decalcar atlas.
- Tudo é pintado numa grade; o que sobra vai para o núcleo mais próximo, então não há área morta.
- Direito do paciente = esquerda da tela. O teste confere.
- Vizinhança por contiguidade defensável; ligação pontilhada só por nervo ou vaso real (plexo braquial,
  isquiático). As ligações ficam na camada abaixo da terra: precisam passar por fora do corpo.
- Sulcos, fissuras e haustros são linhas de área zero dentro do próprio caminho (`D`), com folga da borda.

## Paleta e estilo

- Fundo claro e mar suave: mar `#eaf0f5`, retícula `#cfdbe6` (0,6 px), terra neutra pelos
  `REGIONS[].tint`. Contorno entre territórios branco, fino (1 a 1,5 px, sem escalar).
- Donos: somente `PLAYER_COLORS` de `js/constants.js`. Não inventar tons novos para jogadores.
- Destaques (seleção, alvo) por contorno mais grosso ou leve escurecimento, nunca por
  uma sétima cor que possa ser confundida com um jogador.

## Ícones (exército, dados, cartas)

- SVG próprio, simples, `viewBox="0 0 24 24"`, traço 2 px, `currentColor`, cantos
  arredondados. Exército: disco ou escudo liso; dado: quadrado arredondado com pontos;
  cartas: `sol` (círculo com raios), `montanha` (dois triângulos), `onda` (duas curvas).
- Nada de silhuetas de soldados, tanques ou cartas copiadas de outros jogos.

## Acessibilidade de cor (número de exércitos)

Contraste medido (WCAG) do texto branco sobre a cor do jogador: vermelho 4,3; azul 5,2;
verde 3,4; amarelo 2,3; roxo 5,1; grafite 10,6. Amarelo e verde reprovam com texto
branco pequeno. Regra: o número fica num **selo branco** (`fill #fff`) com anel na cor do
jogador e texto `#1f2328` em negrito (contraste > 15 para todos). Se um dia o número for
sobre a cor, use texto escuro no amarelo e no verde e meça de novo (mínimo 4,5).
Vermelho e verde se confundem em daltonismo: o selo do jogador da vez e os nomes no
painel devem reforçar a identidade com texto, não só com cor.

## Licença

Só dados de domínio público (Natural Earth) ou arte feita aqui. Nada copiado de War,
Risk ou de outros jogos (nem mapa, nem nomes de territórios, nem cartas, nem ícones).
Registre a fonte no cabeçalho do arquivo gerado.

## Exemplos

- Mudar um estado de território: editar o conjunto em `assign()`, rodar com `DEBUG=1` e ajustar `adj`.
- Estado difícil de tocar no Brasil: subir o valor dele em `FLOOR` (km²) e gerar de novo.
- Ligação torta: mexer só no par correspondente de `LINKS` ou `LINK_HINTS`.
- Órgão com forma ruim: mover os pontos do núcleo em `shapesSrc`; a fronteira se refaz sozinha.

## Checklist de verificação

1. `cd tools && npm install && node build-<id>.mjs`.
2. `node --test tests/maps.test.mjs`: ids, simetria, grafo conexo, bônus, objetivos, rótulo dentro da
   forma, selos separados com zoom 4, fronteira desenhada igual à vizinhança, arquivo < 150 KB.
3. `node tools/render-preview.mjs <id>` e olhar de verdade `assets/<id>-regioes.png`,
   `<id>-jogadores.png` e `<id>-iphone.png` (390 px sem zoom e com zoom 4 no ponto mais denso).
   O script informa o zoom necessário para separar os selos de 28 px.
4. Conferir no jogo em iPhone e iPad, retrato e paisagem.
5. Contraste do selo de exércitos conferido para as 6 cores.
