# Tasks

## 1. Interface do adaptador e espera no core

- [x] 1.1 Trocar `write`/`deploy` por `submitWrite`/`submitDeploy` + `getReceipt` e adicionar `name` em `ChainAdapter` (`packages/core/src/adapter.ts`); atualizar o `FakeAdapter` (pendente por N consultas configurável) e verificar com `npm run typecheck`
- [x] 1.2 Implementar o laço de espera do recibo no core (T3), com `receiptPollingMs` e `timeoutMs` validados em `createChain`, removendo `withTimeout`; verificar com testes do core: confirmação após N consultas, timeout sem consultas posteriores, nonce descartado após timeout e erro de configuração para valores não positivos
- [x] 1.3 Adaptar `adapter-viem` (`writeContract`/`deployContract` → hash, `getTransactionReceipt` com `null` quando não encontrada, `name: 'viem'`) e verificar com a suíte de conformidade do viem
- [x] 1.4 Adaptar `adapter-web3` (assinar com `accounts.signTransaction`, enviar com `eth_sendRawTransaction` pelo provider, `getTransactionReceipt`, `name: 'web3'`), removendo o uso de `PromiEvent`; verificar com a suíte de conformidade do web3, incluindo revert minerado e saldo insuficiente
- [x] 1.5 Adicionar à suíte de conformidade o caso de timeout (automine desligado no Anvil) que confere o erro `timeout` e nenhuma consulta ao recibo após o erro, e verificar que passa nos dois adaptadores
- [x] 1.6 Atualizar READMEs do core (contrato do adaptador, `receiptPollingMs`, `timeoutMs`) e dos adaptadores, e verificar com o teste de sincronia de README

## 2. Telemetria

- [x] 2.1 Criar o módulo de telemetria (tipos `TelemetryEvent`/`Phase`, gravador ativo e gravador nulo, entrega isolada T6) e exportá-lo em `index.ts`; verificar com testes unitários de entrega: callback que lança, callback assíncrono lento não aguardado, ausência de callback sem eventos
- [x] 2.2 Instrumentar leituras (`validate`, `call`, `normalize`) e verificar com teste do core: um evento por leitura com fases e identificação corretas, e evento de erro `invalid-argument` com `failedPhase: 'validate'`
- [x] 2.3 Instrumentar transações e deploys (fases de T4, gas, preço, custo, hash, `receiptPolls`) e verificar com testes do core: fases presentes, `estimate` omitida com `gas` explícito, limite = estimativa + margem, revert na estimativa com `failedPhase: 'estimate'` e revert minerado com `failedPhase: 'receipt'` e `gasUsed`
- [x] 2.4 Verificar com teste do core que `all()` e deploy em várias redes emitem um evento por rede
- [x] 2.5 Adicionar à suíte de conformidade casos de telemetria (leitura, transação, revert) e verificar que os eventos têm os mesmos campos e valores de gas nos dois adaptadores, diferindo só nas durações
- [x] 2.6 Documentar `onTelemetry` e a forma do evento no README do core, com exemplo de gravação em CSV, e verificar com o teste de sincronia de README

## 3. Verificação integrada

- [x] 3.1 Rodar `npm test` e `npm run typecheck` completos (Node 24) e `openspec validate add-telemetry --strict`, todos sem falhas
- [x] 3.2 Atualizar o ROADMAP (etapa 2) e verificar que o status reflete a change aplicada

## Workflow follow-up

- Revisar e commitar a change.
- Arquivar a change com `openspec-archive-change` após a revisão.
