# Tasks

## 1. Falta de gas

- [x] 1.1 Escrever na conformância o cenário de falta de gas (transação com `gas` abaixo do necessário, minerada e revertida) para os dois adaptadores, e verificar que falha hoje com `kind: 'revert'`
- [x] 1.2 Acrescentar `out-of-gas` a `ChainErrorKind` e aplicar o critério G1/G2 em `send`, depois do replay; verificar com o cenário 1.1 e, na reprodução do StreamingChain (3 `updateInfoVideo` concorrentes após 2 sequenciais), que a transação que falha recebe `out-of-gas`

## 2. Limite fixo por rede

- [x] 2.1 Aceitar `gas` na configuração da rede (G3): `NETWORK_GAS_KEYS`, tipo `NetworkConfig`, `resolveGas`; testes de limite da rede em transação e deploy, chamada sobrepondo a rede e `gas` inválido na configuração

## 3. REST, documentação e verificação

- [x] 3.1 Mapear `out-of-gas` para 422 no handler REST (G4) com teste; atualizar os READMEs do core (lista de `kind`, opção `gas` da rede) e do REST
- [x] 3.2 Rodar `npm test` no Node 22 e 24, `npm run typecheck` e `openspec validate handle-out-of-gas-and-fixed-gas-limit --strict`, todos sem falhas

## 4. Avaliação

- [x] 4.1 Na adoção do 4.2 (branch local `adocao-abichain`, sem commit), declarar `gas: 6_721_975n` nas redes; após `npm run build`, reavaliar com `4.4-migracao-ia/avaliar.ts` e com `4.2-estudo-caso/run.ts`, e registrar os resultados no README da avaliação e no ROADMAP
