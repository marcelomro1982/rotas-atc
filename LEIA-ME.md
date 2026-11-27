# Rotas ATC (protótipo)

Mapa de tráfego em que você clica numa aeronave e vê a rota do plano de voo decodificada
sobre as aerovias da AIP Brasil, com o próximo fixo, a distância e a ETA de cada ponto.

> Protótipo para uso pessoal. Os dados vêm da rede IVAO (simulação). **Não usar para fins operacionais.**

## Como abrir no seu computador

1. Abra o PowerShell nesta pasta.
2. Rode `node tools/serve.js`
3. Acesse http://localhost:8080 no navegador.

## Como usar

- Clique numa aeronave, ou digite o indicativo na busca e tecle Enter.
- **Ver rota inteira** enquadra a rota completa na tela.
- Na tabela de pontos, os fixos já sobrevoados aparecem apagados (✓) e o próximo fixo aparece destacado.
- **Aerovias** liga ou desliga as aerovias da AIP. Os nomes aparecem a partir do zoom 7 e os fixos a partir do zoom 8.
- **Esc** fecha o painel.

## Atualizar a base de navegação (a cada ciclo AIRAC)

Rode `node tools/build-navdata.js`

O script descobre sozinho a emenda em vigor no eAIP do DECEA, baixa as aerovias (ENR 3),
os auxílios (ENR 4.1) e os fixos (ENR 4.4), e gera o arquivo `data/navdata.json`.
Os aeroportos vêm da base pública OurAirports.

## Estrutura

| Arquivo | Função |
|---|---|
| `index.html`, `css/app.css` | Tela |
| `js/app.js` | Mapa, aeronaves, painel e camada de aerovias |
| `js/route.js` | Decodifica a rota ICAO (fixos, aerovias, coordenadas) |
| `js/source-ivao.js` | Fonte de dados (IVAO). Para usar tráfego real, troque este arquivo por outro com a mesma função `fetchFlights()` |
| `data/navdata.json` | Base de navegação gerada da AIP |
| `tools/` | Scripts para gerar a base e para o servidor local |

## Limitações conhecidas

- Só existem na base os pontos e aerovias do Brasil. Trechos no exterior aparecem em linha reta e são listados como "não encontrados".
- SID e STAR não são desenhadas: a rota liga direto ao aeródromo.
- O NDB fica fora da lista de auxílios quando a AIP não publica o NDB no ENR 4.1. Mesmo assim, os pontos de aerovia são sempre encontrados.
