# Tasks

## 1. Contagem de chamadas na suíte de conformidade

- [x] 1.1 Adicionar em `packages/conformance/src` o proxy de contagem de chamadas JSON-RPC por cliente (R5), com lotes incluídos; verificar com um teste que conta uma chamada simples e um lote contra o Anvil
- [x] 1.2 Acrescentar à suíte o bloco de contagem (R5): aquecimento, transação e deploy pelo proxy, conferindo um `eth_sendRawTransaction` por operação, nenhum `eth_chainId`/`eth_fillTransaction`/`eth_getTransactionCount` e um único `eth_chainId` desde a criação do adaptador; verificar que o bloco falha nos dois adaptadores atuais, confirmando que ele detecta o problema

## 2. Adaptador web3

- [x] 2.1 Guardar o `chainId` em cache preguiçoso, limpo em caso de falha (R1), e passá-lo a `signTransaction` (R4); verificar com a suíte de conformidade do web3, incluindo o bloco novo

## 3. Adaptador viem

- [x] 3.1 Guardar o `chainId` em cache preguiçoso (R1) e trocar `submitWrite`/`submitDeploy` por assinatura com a conta local e `sendRawTransaction`, com `type` definido pelos campos de taxa (R2); verificar com a suíte de conformidade do viem
- [x] 3.2 Trocar `estimateGas` por `eth_estimateGas` direto, envolvendo erro de transação com `getContractError` (R3); verificar com a suíte de conformidade do viem, incluindo revert com motivo na estimativa e o bloco novo

## 4. Documentação e verificação

- [x] 4.1 Atualizar os READMEs dos adaptadores (envio assinado localmente, `chainId` consultado uma vez) e verificar com o teste de sincronia de README
- [x] 4.2 Rodar `npm test` no Node 22 e 24, `npm run typecheck` e `openspec validate reduce-adapter-rpc-calls --strict`, todos sem falhas
- [x] 4.3 Rodar de novo `bench.ts` e `rpc-count.ts` em `../biblioteca-avaliacao` (após `npm run build`) e atualizar no ROADMAP o achado do experimento 4.1 com os novos números
