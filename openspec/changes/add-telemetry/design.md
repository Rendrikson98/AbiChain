# Design

## Context

O pipeline de escrita está em `packages/core/src/chain.ts` (`send`): resolver gas → estimar → preço → teto → reservar nonce → `adapter.write/deploy` (envia **e** espera o recibo, dentro de `withTimeout`) → normalizar recibo → replay em caso de revert minerado. Leituras passam por `invoke`: resolver função e validar argumentos → `adapter.read` → `normalizeOutputs`. A interface `ChainAdapter` (D2 da change anterior) tem `write`/`deploy` retornando `RawReceipt`. No viem, a espera usa `waitForTransactionReceipt`; no web3 v1, o `PromiEvent` de `sendTransaction`, que continua consultando o nó por conta própria. Motivação: ver proposal.md; comportamento exigido: specs `telemetry`, `multi-network` e `chain-adapters` desta change.

## Goals / Non-Goals

**Goals:**
- Medir as fases dentro do core com custo zero quando não há callback.
- Tornar a espera do recibo idêntica entre adaptadores e cancelável de verdade.
- Manter inalterada a API usada pela aplicação (`contract`, `on`, `all`, `deploy`) e o formato de valores, recibos e erros.

**Non-Goals:**
- Exportadores (CSV, OpenTelemetry, Prometheus), amostragem ou agregação.
- Medir o tempo gasto *dentro* de cada RPC de forma separada do tempo do adaptador (a fase inclui ambos).
- Envio sem espera de confirmação exposto à aplicação (a nova interface o viabiliza, mas fica no backlog).

## Decisions

### T1. Interface do adaptador: envio e consulta separados
```ts
interface ChainAdapter {
  readonly name: string;                                // 'viem' | 'web3' — identifica o adaptador no evento
  read(req: ReadRequest): Promise<unknown>;
  submitWrite(req: WriteRequest): Promise<Hex>;         // assina, envia, devolve o hash; não espera
  submitDeploy(req: DeployRequest): Promise<Hex>;
  getReceipt(hash: Hex): Promise<RawReceipt | null>;    // UMA consulta; null se ainda não minerada
  estimateGas, suggestFee, getPendingNonce, account, toChainError  // inalterados
}
```
Revert minerado deixa de ser caso especial: o recibo chega por `getReceipt` com status de falha nas duas bibliotecas, e o core segue tratando como hoje (normaliza, faz replay para o motivo, lança `revert`).
- *Alternativa rejeitada:* manter `write` e expor um callback `onHash` — continua deixando o laço de espera na biblioteca, que é o que distorce a comparação e impede cancelar no timeout.

### T2. Adaptador web3 v1 sem `PromiEvent`
`sendTransaction` do web3 v1 inicia um laço de confirmação interno que segue consultando o nó mesmo depois que o core desistiu. O adaptador passa a assinar com `web3.eth.accounts.signTransaction` (codificação e assinatura continuam sendo da biblioteca) e enviar o bruto com `eth_sendRawTransaction` pelo provider do próprio web3; `getReceipt` usa `web3.eth.getTransactionReceipt`, que devolve `null` quando pendente. No viem: `writeContract`/`deployContract` (devolvem o hash) e `getTransactionReceipt`, convertendo `TransactionReceiptNotFoundError` em `null`.
- *Alternativa rejeitada:* resolver no evento `transactionHash` do `PromiEvent` — o laço interno continuaria ativo em segundo plano, gerando consultas extras que contaminam a medição.

### T3. Laço de espera no core
Após o envio: consultar imediatamente; se `null`, aguardar `receiptPollingMs` e repetir, contando as consultas. Antes de cada espera, se a próxima consulta ultrapassaria o prazo (`timeoutMs` contado a partir do envio), lançar `timeout`. Cada consulta é aguardada antes da próxima, então nenhuma consulta é feita após o erro. Substitui `withTimeout` (`Promise.race`), que é removido.
- Configuração por rede: `receiptPollingMs` (padrão 1000) e `timeoutMs` (padrão 120000), validados como inteiros positivos em `createChain`.
- Falha no envio ou timeout descartam o contador de nonce, como hoje (D6).
- *Alternativa rejeitada:* `eth_subscribe`/filtros de bloco — exigem WebSocket e se comportam diferente entre nós; consulta periódica funciona em qualquer RPC HTTP.

### T4. Coleta: gravador por operação
Com `onTelemetry` configurado, cada operação cria um gravador que mede cada fase com `performance.now()` (alta resolução, disponível em Node e navegador) e acumula os campos de gas. Sem callback, o gravador é um objeto nulo cujos métodos só executam a função recebida — nenhuma chamada a `performance.now()` nem alocação de evento.

Mapeamento das fases no código existente:

| Fase | Leitura | Transação / deploy |
|---|---|---|
| `validate` | resolver sobrecarga + `prepareCall` | idem (+ checagem de bytecode no deploy) |
| `call` | `adapter.read` | — |
| `estimate` | — | `adapter.estimateGas` (omitida com `gas` explícito) |
| `fee` | — | `resolveFee` (inclui `suggestFee` quando aplicável) e checagem do teto |
| `nonce` | — | `nonces.reserve` (inclui espera na fila e `getPendingNonce` na primeira vez) |
| `submit` | — | `submitWrite`/`submitDeploy` |
| `receipt` | — | laço de T3; `receiptPolls` = número de consultas |
| `normalize` | `normalizeOutputs` | `normalizeReceipt` |

Revert minerado: o evento traz `failedPhase: 'receipt'` e mantém `gasUsed`, preço e custo do recibo (a transação custou gas mesmo revertida). O tempo do replay usado para obter o motivo entra só no total.

### T5. Forma do evento
```ts
type Phase = 'validate' | 'call' | 'estimate' | 'fee' | 'nonce' | 'submit' | 'receipt' | 'normalize';
interface TelemetryEvent {
  network: string; adapter: string; contract?: string; fn: string;
  op: 'read' | 'write' | 'deploy';
  status: 'ok' | 'error'; errorKind?: ChainErrorKind; failedPhase?: Phase;
  phases: Partial<Record<Phase, number>>;  // ms
  totalMs: number;
  hash?: Hex; gasEstimate?: bigint; gasLimit?: bigint; gasUsed?: bigint;
  effectiveGasPrice?: bigint; costWei?: bigint; receiptPolls?: number;
}
```
Campos planos (sem objetos aninhados além de `phases`) para virar linha de CSV direto. `bigint` mantém a convenção da biblioteca para valores on-chain. `all()` não emite evento próprio: cada rede emite o seu.

### T6. Entrega isolada
O evento é entregue de forma síncrona no fim da operação (antes de resolver/rejeitar), dentro de `try/catch`; se o callback devolver uma promise, um `.catch` vazio é anexado e ela não é aguardada. Assim o consumidor recebe o evento antes do resultado, mas nunca o atrasa nem altera.
- *Alternativa rejeitada:* `queueMicrotask` — o evento chegaria depois do resultado, complicando a correlação no script do experimento sem ganho real de isolamento.

## Risks / Trade-offs

- [Assinatura manual no web3 muda como a biblioteca é usada] → a codificação e a assinatura continuam sendo do web3 v1; só o laço de confirmação é substituído. A suíte de conformidade inteira roda de novo nos dois adaptadores para garantir que valores, recibos e erros não mudaram.
- [Erros do nó no envio direto (`nonce too low`, saldo insuficiente) chegam em formato diferente do `sendTransaction`] → casos de erro existentes da conformidade cobrem; `toChainError` do web3 é ajustado se algum formato novo aparecer.
- [Uma consulta ao recibo travada no RPC atrasa o timeout além de `timeoutMs`] → aceito: o prazo é verificado entre consultas; o limite é documentado (`shortcut:` no código) e pode ganhar timeout por requisição depois.
- [`performance.now()` mede tempo de parede, incluindo pausas do event loop causadas por outras operações concorrentes] → o protocolo de medição do overhead roda operações sequenciais no Anvil; documentado no README.
- [Intervalo padrão de 1 s aumenta a latência percebida em redes rápidas] → configurável por rede; a latência real fica visível no evento (`receiptPolls`).

## Migration Plan

Sem versão publicada. Adaptadores de terceiros (não existem ainda) precisariam implementar `submitWrite`, `submitDeploy`, `getReceipt` e `name`; o README do core descreve o novo contrato. Os exemplos não mudam.
