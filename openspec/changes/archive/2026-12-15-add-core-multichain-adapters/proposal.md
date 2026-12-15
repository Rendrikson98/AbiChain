# Proposal

## Why

Integrar uma aplicação a contratos inteligentes exige escrever, para cada função, o mesmo código cerimonial (instanciar o contrato, escolher entre chamada e transação, configurar remetente e gas, converter retorno, tratar erro), e esse esforço se multiplica com várias redes. Além disso, as aplicações ficam acopladas à biblioteca de conexão: o arquivamento do web3.js (04/03/2025) deixou projetos legados presos a uma dependência sem manutenção. Esta change cria a fundação da biblioteca que elimina esse código cerimonial e esse acoplamento.

## What Changes

- Monorepo TypeScript com três pacotes: `core` (sem dependência de biblioteca blockchain), `adapter-viem` e `adapter-web3` (web3.js v1), com as bibliotecas blockchain como peer dependencies.
- Cliente de contrato gerado em tempo de execução a partir da ABI, com tipos inferidos quando a ABI é declarada `as const`: funções `view`/`pure` viram leituras, as demais viram transações assinadas e confirmadas; deploy a partir de ABI + bytecode.
- Registro de múltiplas redes simultâneas, cada uma com seu RPC, sua chave privada e seu adaptador; execução em uma rede (`on`) ou em todas as redes do contrato (`all`).
- Normalização de retornos, recibos e erros guiada exclusivamente pelos tipos da ABI, idêntica para qualquer adaptador.
- Gerenciamento de nonce por conta e por rede, permitindo transações concorrentes.
- Suíte de conformidade única, executada contra os dois adaptadores em um nó local, com contrato de teste sintético cobrindo o sistema de tipos da ABI.
- Spike inicial que registra as saídas brutas de cada biblioteca para validar as regras de normalização.

Fora desta change (changes futuras): API REST gerada da ABI e telemetria de gas/custo/latência. Fora da fase 1: eventos, carteira de navegador, failover de RPC, adaptador ethers.

## Capabilities

### New Capabilities
- `contract-client`: acesso às funções de um contrato derivado da ABI — despacho leitura/transação, validação de argumentos, sobrecargas, valor em funções `payable` e deploy.
- `multi-network`: registro de redes, configuração por rede (RPC, assinatura, adaptador) e execução em uma rede ou em todas.
- `result-normalization`: formato único de valores, recibos e erros devolvidos à aplicação.
- `chain-adapters`: bibliotecas de conexão suportadas e garantia de comportamento idêntico entre adaptadores.
- `nonce-management`: ordenação de transações concorrentes de uma mesma conta em uma mesma rede.

### Modified Capabilities
<!-- Nenhuma: projeto novo. -->

## Impact

- Projeto novo: cria `packages/core`, `packages/adapter-viem`, `packages/adapter-web3`, contrato de teste e suíte de conformidade.
- Dependências: `viem` (v2) e `web3` (v1.10.x) como peer dependencies dos adaptadores; Foundry (Anvil e forge) como requisito de desenvolvimento para os testes.
- API pública inicial da biblioteca; ainda sem versão publicada, portanto sem quebra de compatibilidade.
