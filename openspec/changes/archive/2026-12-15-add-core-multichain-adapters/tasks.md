# Tasks

## 1. Estrutura do monorepo e contrato sintético

- [x] 1.1 Criar o monorepo com npm workspaces (`packages/core`, `packages/adapter-viem`, `packages/adapter-web3`, `packages/conformance` privado), `tsconfig` base e Vitest; verificar que `npm install` e `npm run build` concluem sem erro
- [x] 1.2 Declarar `viem@^2` e `web3@1.10.4` como peerDependencies (e devDependencies) dos respectivos adaptadores e `abitype` + `@noble/hashes` como dependências do core; verificar com `npm ls` que o core não depende de viem nem de web3
- [x] 1.3 Escrever o contrato sintético em Solidity cobrindo todos os tipos listados em `specs/chain-adapters` (inteiros com/sem sinal, address, bool, string, bytes, bytesN, arrays, tuples aninhados, saídas com e sem nome, sobrecargas, payable, reverts) e compilar com `forge build`; verificar que ABI e bytecode são gerados
- [x] 1.4 Criar utilitário de teste que sobe o `anvil` em porta livre e o encerra ao fim; verificar com um teste que conecta e lê o número do bloco

## 2. Spike: saídas brutas das bibliotecas

- [x] 2.1 Script que implanta o contrato sintético no Anvil e chama cada função com viem e com web3.js v1 diretamente, salvando valores, recibos e erros brutos lado a lado em `docs/spike-saidas-brutas.md`; verificar que o documento contém todas as funções do contrato nas duas bibliotecas
- [x] 2.2 Comparar o documento com as regras de `design.md` (D3) e registrar ali as divergências encontradas (formato de inteiros, Result do web3, formatos de revert); verificar que cada regra de normalização tem um caso observado que a justifica

## 3. Core: ABI, validação e resolução de funções

- [x] 3.1 Indexar as funções da ABI por nome e por assinatura completa, com resolução de sobrecarga pela quantidade de argumentos; verificar com testes unitários os cenários de `specs/contract-client` (resolução por quantidade, ambiguidade, assinatura completa, função inexistente)
- [x] 3.2 Validar argumentos contra a ABI (quantidade, address, inteiros como bigint/number seguro/string decimal, bytes, arrays, tuples) e separar o objeto de opções (`value` só em payable, `gas`, `gasMargin` não negativa, modelo de preço EIP-1559 ou legado sem mistura, `maxCostWei`); verificar com testes unitários os cenários de validação e de opções sem acesso à rede
- [x] 3.3 Inferência de tipos com `abitype` para ABI `as const`; verificar com teste de tipos (`expectTypeOf`/`@ts-expect-error`) que `balanceOf(123)` não compila

## 4. Core: normalização e erros

- [x] 4.1 Implementar `normalize` recursivo por tipo da ABI e a forma do retorno (saída única, várias saídas, sem saída); verificar com testes unitários alimentados pelas saídas brutas registradas no spike, para viem e web3 v1, produzindo a mesma saída esperada
- [x] 4.2 Implementar recibo normalizado com `costWei` e `contractAddress` em deploys; verificar com testes unitários a partir dos recibos brutos do spike
- [x] 4.3 Implementar o erro único da biblioteca (`network`, `contract`, `fn`, `kind`, `reason`, `cause`); verificar com testes unitários para cada `kind`, incluindo `unknown` com `cause` preservada

## 5. Core: cliente, multi-rede e nonce

- [x] 5.1 Implementar a interface `ChainAdapter` (design D2) e um adaptador falso em memória para testes
- [x] 5.2 Implementar `createChain`, registro de redes, `chain.contract(abi, endereços)` e `on(rede)` com despacho leitura/transação e erros de configuração (rede não registrada, contrato sem endereço, transação sem chave privada, padrões de gas inválidos na rede); verificar com testes unitários sobre o adaptador falso cobrindo os cenários de `specs/multi-network` e `specs/contract-client`
- [x] 5.3 Implementar o gerenciador de nonce por (rede, conta) com reserva síncrona e ressincronização após falha; verificar com testes unitários de dez envios concorrentes, contadores independentes por rede e ressincronização
- [x] 5.4 Implementar o pipeline de gas do design D7 (precedência chamada > rede > padrão, limite com margem, preço configurado ou sugerido pelo adaptador, teto `maxCostWei` checado antes de reservar nonce, em transações e deploys); verificar com testes unitários sobre o adaptador falso cobrindo todos os cenários de limite, preço, precedência e teto de `specs/contract-client`, incluindo que a recusa pelo teto não consome nonce
- [x] 5.5 Implementar `all()` e deploy em várias redes com resultado por rede no estilo allSettled; verificar com testes de falha isolada e rede lenta usando o adaptador falso
- [x] 5.6 Documentar a API do core no `README.md` do pacote, incluindo configuração de gas, teto de custo e o limite de nonce em múltiplos processos; verificar que os exemplos do README compilam em um teste

## 6. Adaptador viem e suíte de conformidade

- [x] 6.1 Implementar `viemAdapter({ rpc, privateKey })` (read, write, deploy, estimateGas, suggestFee, getPendingNonce, account, toChainError), traduzindo `fee` EIP-1559 e legado
- [x] 6.2 Implementar em `packages/conformance` a suíte parametrizada por fábrica de adaptador, com saídas esperadas únicas cobrindo todo o contrato sintético, reverts, dez transações concorrentes, preço fixo (EIP-1559 e legado, conferindo `effectiveGasPrice`) e recusa por teto no Anvil; verificar que a suíte passa integralmente com o adaptador viem
- [x] 6.3 Documentar instalação e uso no `README.md` do adaptador viem; verificar que o exemplo executa contra o Anvil

## 7. Adaptador web3.js v1

- [x] 7.1 Implementar `web3Adapter({ rpc, privateKey })` com carteira local do web3 v1, tradução de `fee` EIP-1559 e legado, `suggestFee` e extração de revert nos formatos registrados no spike; verificar que a suíte de conformidade passa integralmente sem alterar as saídas esperadas
- [x] 7.2 Verificar o adaptador no Node LTS atual e, se houver incompatibilidade do web3 v1, documentar a versão de Node suportada
- [x] 7.3 Documentar instalação, uso e a troca para o adaptador viem no `README.md` do adaptador web3; verificar que o exemplo executa contra o Anvil

## 8. Integração

- [x] 8.1 Teste de integração com duas redes Anvil simultâneas, uma com adaptador web3 v1 e outra com viem, executando `on`, `all` e deploy multi-rede; verificar que os resultados das duas redes são idênticos exceto `hash`/`blockNumber`
- [x] 8.2 Teste de troca de adaptador: o mesmo código de aplicação executado com a rede configurada em web3 v1 e depois em viem produz saídas idênticas; verificar com um único arquivo de teste sem alterações entre as execuções

## Workflow follow-up

- Changes seguintes: API REST gerada da ABI (handler agnóstico) e telemetria de gas/custo/latência.
- Avaliação do artigo (fora da biblioteca): adoção no StreamingChain-Backend, troca web3 v1 → viem, experimento comparando migração feita por IA com a troca de adaptador usando a suíte de conformidade.
- Arquivar a change após revisão.
