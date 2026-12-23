# Laboratório Gráfico

Terminal web de análise técnica e simulação. Roda inteiro no navegador: sem servidor próprio,
sem conta, sem ordens e sem dinheiro real. BTC/USD e EUR/USD chegam ao vivo dos dados públicos da
Kraken (`api.kraken.com` e `ws.kraken.com`), sem chave; o botão IMPORTAR M1 M5 M15 H1 mantém os oito gráficos atualizados. Os dados ficam no IndexedDB de cada navegador.

## Publicar

Projeto estático, independente do restante do repositório Orca.

| Plataforma       | Diretório raiz         | Build        | Saída  |
| ---------------- | ---------------------- | ------------ | ------ |
| Vercel           | `examples/trading-lab` | `pnpm build` | `dist` |
| Cloudflare Pages | `examples/trading-lab` | `pnpm build` | `dist` |

Use Node 22.18 ou mais novo. Não há variáveis de ambiente.

## Desenvolver

```sh
pnpm install
pnpm dev
```

Os testes do motor rodam na raiz do repositório:
`pnpm test examples/trading-lab/src/engine/engine.test.ts`.

## Onde mexer

- `src/engine/strategies.ts`: cada estratégia é um item da lista `STRATEGIES`. Um item novo aparece
  sozinho no painel, na confluência, nas previsões e no backtest.
- `src/engine/analyze.ts`: confluência, plano hipotético e cenários.
- `src/engine/outcome.ts`: classificação das previsões.
- `src/engine/backtest.ts`: simulação de entradas, saídas e custos.

O motor recebe somente os candles até o momento analisado. Um teste altera o futuro da série e exige
que as operações anteriores não mudem.
