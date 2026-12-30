---
name: graficos-do-cenario
description: Use ao criar ou alterar qualquer gráfico do cenário do jogo Conquista das Américas (mapa, territórios, ilhas, rótulos, ligações por mar, cores, ícones de exército, dados e cartas) e antes de entregar uma mudança visual do tabuleiro.
---

# Gráficos do cenário: Conquista das Américas

## Quando usar

- Mudar a divisão de territórios, a projeção, o enquadramento ou o nível de detalhe do mapa.
- Ajustar ilhas pequenas, rótulos (número de exércitos) ou ligações por mar.
- Criar ou trocar paleta, ícones de exército, dados ou cartas.
- Revisar uma tela do jogo antes de entregar.

Arquivos deste fluxo: `tools/build-map.mjs` (gera), `tools/check-geo.mjs` (testa),
`tools/render-preview.mjs` (prévia), `js/map-geo.js` (saída gerada, nunca editar à mão),
`assets/`. Os dados do jogo (`js/map-data.js`) são a fonte da verdade e não se alteram aqui.

## Como funciona (passo a passo)

1. **Dados de domínio público.** O mapa vem do Natural Earth 1:10m admin-1
   (`ne_10m_admin_1_states_provinces.geojson`). O script baixa para `tools/cache/`
   e só faz `JSON.parse`: trate o arquivo como dado não confiável, nunca execute nada dele.
   Usar um único conjunto (admin-1) garante fronteiras idênticas entre vizinhos.
2. **Agrupamento em territórios.** A função `assign()` liga cada estado/província a um id
   de `map-data.js`. Regras atuais: EUA por estados (oeste/centro/leste); Canadá por
   províncias; Brasil pelas 5 regiões do IBGE (siglas ISO); Argentina norte × Patagônia
   (Neuquén, Río Negro, Chubut, Santa Cruz, Tierra del Fuego, La Pampa); México norte × sul;
   América Central = Guatemala a Panamá + Belize; Grandes Antilhas = Cuba (com Guantánamo),
   Jamaica, Hispaniola, Porto Rico, Bahamas, Turks e Caicos; Pequenas Antilhas = ilhas do
   leste do Caribe, ABC e Trinidad e Tobago; Guianas incluem a Guiana Francesa (vem como
   província da França). Território novo exige id novo em `map-data.js` antes.
3. **Projeção.** Azimutal equivalente de Lambert centrada em (-82°, 14°), girada 12° no
   plano para o continente ficar alto e estreito (retrato do iPhone). Equivalente = áreas
   honestas (a Groenlândia não fica gigante). Mudou `LON0`, `LAT0` ou `ROT`? Gere a prévia
   e confira o formato; o viewBox tem altura fixa 1600 e deve continuar em retrato.
4. **Recortes.** Ficam de fora: Havaí, Aleutas além de 180°, arquipélago ártico acima de
   73,5°N, Galápagos e ilhas oceânicas, San Andrés. Ilhotas abaixo do limite de área somem
   depois da união (nunca antes, para não abrir buracos em distritos pequenos).
5. **União e simplificação.** `topojson-server` monta a topologia, `topojson-simplify`
   simplifica (Visvalingam) preservando as fronteiras compartilhadas e `topojson-client`
   `merge` une os estados de cada território sem contornos internos. O limiar é escolhido
   por busca binária para o arquivo ficar perto de 135 KB (limite rígido: 150 KB).
   Coordenadas com 1 casa decimal, caminhos relativos (`M x y l dx dy ... z`).
6. **Ampliação esquemática de ilhas.** Antilhas são ampliadas em torno do centro de cada
   ilha (ou grupo de ilhotas a menos de 20 km): alvo x1,3 nas grandes, x1,8 nas médias,
   x2,6 a x5 nas pequenas, com redução automática onde encostaria em outra ilha ou no
   continente (margem de 6 km). O arco das Pequenas Antilhas é aberto x1,4 a partir do
   mar do Caribe. Trinidad e Aruba/Curaçao/Bonaire não se movem. Isso é declarado no
   cabeçalho de `map-geo.js`; qualquer nova ampliação também precisa ser declarada.
7. **Rótulos.** `label {x,y}` = polo de inacessibilidade (polylabel) do maior polígono,
   onde cabe o número de exércitos. `LABEL_NEAR` puxa o rótulo para perto de um ponto
   preferido (Cuba central; Guadalupe nas Pequenas Antilhas) sem encostar na costa.
8. **Ligações por mar.** Uma por par de `SEA_LINKS`. `LINK_HINTS` dá uma referência
   (lon, lat) em cada lado; a ligação une os pontos de costa mais próximos perto dessas
   referências, com curva quadrática suave. Só o `d` vai para o arquivo; o estilo
   pontilhado é do front-end (`stroke-dasharray`, `vector-effect: non-scaling-stroke`).

## Paleta e estilo

- Fundo claro e mar suave: mar `#f4f7fa`, retícula `#e3e9ef` (1 px), terra neutra pelos
  `REGIONS[].tint`. Contorno entre territórios branco, fino (1 a 1,5 px, sem escalar).
- Donos: somente `PLAYER_COLORS` de `map-data.js`. Não inventar tons novos para jogadores.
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

- Mudar um estado de território: editar o conjunto em `assign()` (ex.: `US_CENTER`) e
  rodar o checklist.
- Ilha sumiu ou ficou pequena: ajustar `CLUSTER_GAP`, `MARGIN` ou os fatores alvo da
  seção 2 do script; nunca editar `map-geo.js` à mão.
- Ligação torta: mexer só no par correspondente de `LINK_HINTS`.

## Checklist de verificação

1. `cd tools && npm install && node build-map.mjs` (gera `js/map-geo.js`).
2. `node tools/check-geo.mjs`: 29 ids, rótulos dentro do viewBox e do próprio território,
   ligações completas, retrato, arquivo < 150 KB. Tem de dar `ok`.
3. `node tools/render-preview.mjs --iphone` e, com cores de jogador, `--players`.
   Abrir `assets/preview.png`, `preview-players.png` e `preview-iphone.png` e olhar de
   verdade: Brasil em 5 regiões no lugar certo, sem contornos internos, sem frestas entre
   vizinhos, Antilhas visíveis, ligações saindo da costa certa.
4. Conferir no tamanho do iPhone (390×844) e do iPad (820×1180), retrato e paisagem,
   com zoom: cada território tocável (selo de 44 px no mínimo no zoom de jogo).
5. Contraste do selo de exércitos conferido para as 6 cores.
