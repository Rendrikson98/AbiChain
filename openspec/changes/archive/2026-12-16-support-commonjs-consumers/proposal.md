# Proposal

## Why

O estudo de caso 4.2 parou na adoção. O StreamingChain-Backend é um projeto CommonJS (`ts-node`, `module: commonjs`), e os pacotes `@abichain/*` declaram em `exports` apenas a condição `import`. Por isso, `require('@abichain/core')` falha com `ERR_PACKAGE_PATH_NOT_EXPORTED`, mesmo num Node que carrega ESM por `require`.

Backends legados como esse são justamente o público do adaptador web3 v1. Se a biblioteca não carrega neles, a adoção sem reescrita, que é a promessa da biblioteca, não se cumpre.

Testei carregar o `dist` de cada pacote diretamente com `require` no Node 22, e funcionou: os pacotes não usam `await` no topo do módulo. O que falta é só declarar a condição.

## What Changes

- Os `exports` de `@abichain/core`, `@abichain/adapter-viem`, `@abichain/adapter-web3` e `@abichain/rest` ganham a condição `default`, apontando para o mesmo `dist/index.js`. Um `require` passa a receber o mesmo módulo ESM, a mesma instância, que um `import`. Não há build duplo em CommonJS.
- Os pacotes passam a declarar `engines.node` com a versão mínima em que `require` de ESM funciona sem flag: `>=22.12`. É a menor versão da linha 22, a que o projeto testa.
- Um teste novo executa, num processo Node em modo CommonJS, um consumidor que carrega os quatro pacotes por `require`. Esse consumidor faz deploy e leitura no Anvil com os adaptadores web3 e viem, monta um handler REST e confere que o `ChainError` vindo de `require` é a mesma classe do `import`.
- O README do core documenta a versão mínima de Node e o uso em CommonJS.

Fora desta change:
- **Build CommonJS separado (dual package):** duplicaria o código e criaria duas instâncias do `ChainError`.
- **Node abaixo de 22.12:** não é testado.
- **Garantia de typecheck para todas as combinações de `moduleResolution` do TypeScript em projetos CommonJS:** o campo `types` de topo continua servindo à resolução clássica (`node`/`node10`).

## Capabilities

### New Capabilities
- `package-distribution`: como os pacotes são carregados pelos projetos (ESM e CommonJS), com a versão mínima de Node.

### Modified Capabilities
<!-- nenhuma -->

## Impact

- `packages/{core,adapter-viem,adapter-web3,rest}/package.json`: condição `default` em `exports` e `engines.node`.
- `packages/conformance`: consumidor CommonJS (`test/fixtures/commonjs-consumer.cjs`) e teste que o executa num processo filho contra o Anvil.
- `packages/core/README.md`: seção de requisitos e uso em CommonJS.
- Na avaliação: com a change aplicada, o 4.2 retoma a adoção no branch `adocao-abichain` do StreamingChain.
