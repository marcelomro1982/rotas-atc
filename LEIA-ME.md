# Radial SMA

Ferramenta para puxar **radial magnética e distância DME a partir do VOR SMA (Santa Maria)** para qualquer
fixo, auxílio ou aeródromo publicado na AIP Brasil.

**Site:** https://marcelomro1982.github.io/rotas-atc/

> Uso pessoal, não operacional.

## Como usar

- **Puxar radial:** digite o ponto (ex.: `KEXEL`) e tecle Enter. Aparecem a radial MAG, a distância em NM,
  o rumo para o SMA, a radial verdadeira, as coordenadas e as aerovias do ponto.
- **Lista de fixos:** todos os pontos publicados dentro do raio escolhido (50 a 250 NM), em ordem de distância.
  Clique numa linha para selecionar o ponto.
- **Rumo entre dois pontos:** informe *De* e *Para* para ver o rumo magnético, a distância e o rumo de volta.
- **Clique no mapa:** mostra a radial e a distância de qualquer posição.
- **Link direto:** `index.html#KEXEL` abre com o KEXEL já selecionado.
- **Outro VOR:** `index.html?vor=PMS` usa outro auxílio como base.
- **Fundo:** escolha *Carta ENRC L* (inferior), *Carta ENRC H* (superior) ou *Mapa*. O app guarda a sua escolha.
  A carta leva alguns segundos para aparecer na primeira vez (o PDF tem cerca de 4 MB).
- **Limpar** (ou tecla Esc): apaga a seleção, os campos e as linhas desenhadas.

## Como os valores são calculados

- A radial magnética é o rumo verdadeiro (círculo máximo) corrigido pela **declinação da estação publicada
  no ENR 4.1** (SMA: 16° W). Isso foi conferido com os rumos MAG publicados nas aerovias W18 e Z23.
- O rumo entre dois pontos usa a mesma declinação do VOR de referência.
- As distâncias são horizontais, em NM. O DME real mede a distância inclinada.

## Rodar no seu computador

Rode `node tools/serve.js` e acesse http://localhost:8080

## Atualizar a base (a cada ciclo AIRAC)

Rode `node tools/build-navdata.js` e publique a atualização.

O script descobre sozinho a emenda em vigor no eAIP do DECEA e baixa as aerovias (ENR 3),
os auxílios com a declinação (ENR 4.1) e os fixos (ENR 4.4). Os aeroportos vêm da base pública OurAirports.

## Cartas de fundo (ENRC L e H)

As cartas são os PDFs do DECEA em `data/charts/` (L1–L9 e H1–H9), desenhados no navegador com o pdf.js.
Cada carta foi georreferenciada pelos **símbolos** dos fixos e VOR desenhados no PDF (o PDF do DECEA tem
camadas com nomes como "Waypoint RNAV R" e "VORDME"), casados com as coordenadas da AIP.
O erro típico fica abaixo de 0,3 NM. As posições do app vêm sempre da AIP, e a carta serve só de fundo.

Para trocar uma carta por uma edição nova, coloque o PDF novo com o mesmo nome em `data/charts/`.
Se o desenho da carta mudar, refaça o georreferenciamento (`data/charts.json`) com `tools/georef-charts.js`
(as instruções estão no começo do arquivo).

## Estrutura

| Arquivo | Função |
|---|---|
| `index.html`, `css/vor.css`, `js/vor-app.js` | Radial SMA |
| `js/chart-layer.js`, `data/charts.json`, `data/charts/` | Cartas ENRC de fundo e georreferenciamento |
| `js/geo.js` | Cálculos de rumo, distância e declinação |
| `mapa.html` | Mapa de rotas com dados IVAO (protótipo anterior) |
| `data/navdata.json` | Base de navegação gerada da AIP |
| `tools/` | Script da base e servidor local |

## Limitações

- Os fixos terminais (SID/STAR/IAC) não estão no ENR 4.4 e por isso não aparecem.
- Pontos com o mesmo nome em lugares diferentes: o app usa o mais próximo do VOR.
