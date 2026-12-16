# Proposal

## Why

O custo de uma transação e a latência total já são mensuráveis de fora da biblioteca (recibo normalizado + cronômetro na aplicação). O que só o core enxerga é a decomposição da operação em fases: quanto tempo a própria camada consome, onde está a diferença entre adaptadores e quão boa é a margem de gas aplicada sobre a estimativa. Essas são as três perguntas que a avaliação do artigo precisa responder com dados: overhead da camada, comparação por fase entre viem e web3.js v1 e acerto da margem de gas.

Hoje o adaptador envia a transação e espera o recibo em um único passo, com o laço de espera de cada biblioteca (intervalos de consulta diferentes). Isso esconde a fase dominante dentro de uma caixa-preta e distorce a comparação entre adaptadores; além disso, o timeout atual é uma corrida: quando o core desiste, o adaptador continua consultando o nó em segundo plano.

## What Changes

- Telemetria opcional por callback (`onTelemetry` em `createChain`): um evento por operação (leitura, transação ou deploy; em `all()`, um por rede), emitido ao terminar, com sucesso ou erro. Sem callback, nada é medido.
- O evento traz rede, adaptador, contrato, função, tipo da operação, status, `kind` do erro e fase em que falhou, duração de cada fase em milissegundos, dados de gas (estimativa, limite enviado, `gasUsed`), preço efetivo, custo e número de consultas até o recibo.
- A telemetria nunca altera nem atrasa a operação: o callback é chamado sem `await` e qualquer erro lançado nele é descartado.
- **BREAKING (interface do adaptador)**: `write` e `deploy` do `ChainAdapter` são substituídos por `submitWrite`/`submitDeploy` (assinam, enviam e devolvem o hash) e `getReceipt(hash)` (uma consulta; `null` se ainda não minerada). Os dois adaptadores são ajustados. A API pública da aplicação não muda.
- A espera do recibo passa ao core: consulta em intervalo configurável por rede (`receiptPollingMs`, padrão 1 s) até o timeout da rede; ao estourar, o core para de consultar e lança erro `timeout`.

Fora desta change: armazenamento, agregação ou exportação dos eventos (CSV, OpenTelemetry), que ficam com quem consome o callback; o experimento comparativo com viem e web3 puros no Anvil, que é um script de avaliação, não código da biblioteca.

## Capabilities

### New Capabilities
- `telemetry`: medição opcional de cada operação, com decomposição por fase, dados de gas e custo, entregue por callback sem interferir na operação.

### Modified Capabilities
- `multi-network`: a configuração de rede passa a declarar o intervalo de consulta do recibo e o timeout de confirmação, com o comportamento de timeout especificado.
- `chain-adapters`: a equivalência entre adaptadores passa a incluir a espera de confirmação idêntica (mesma consulta, mesmo intervalo) para qualquer adaptador.

## Impact

- `packages/core`: `adapter.ts` (interface), `chain.ts` (pipeline instrumentado, laço de espera do recibo, remoção de `withTimeout`), novo módulo de telemetria e tipos exportados do evento.
- `packages/adapter-viem` e `packages/adapter-web3`: troca de `write`/`deploy` por `submit*` + `getReceipt`; o web3 deixa de usar o `PromiEvent` de `sendTransaction` para não deixar polling em segundo plano.
- Testes: `FakeAdapter` e testes do core; a suíte de conformidade ganha casos de telemetria e de timeout, executados nos dois adaptadores.
- READMEs do core e dos adaptadores (contrato do adaptador, opção `onTelemetry`, `receiptPollingMs`).
- Sem versão publicada: a quebra da interface do adaptador não afeta usuários externos.
