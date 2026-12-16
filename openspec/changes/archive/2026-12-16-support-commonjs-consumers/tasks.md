# Tasks

## 1. Pacotes

- [x] 1.1 Acrescentar a condição `default` em `exports` (C1) e `engines.node` = `>=22.12` (C2) nos `package.json` de core, adapter-viem, adapter-web3 e rest; verificar com `npm run build` e com `node -e "require('@abichain/core')"` a partir de `packages/conformance`

## 2. Verificação em CommonJS

- [x] 2.1 Criar `packages/conformance/test/fixtures/commonjs-consumer.cjs` e `test/commonjs.test.ts` (C3): deploy e leitura com os dois adaptadores, leitura pelo handler REST e identidade do `ChainError` entre `require` e `import`; verificar que o teste falha com os `exports` antigos e passa com os novos

## 3. Documentação e verificação

- [x] 3.1 Documentar no README do core a versão mínima de Node e o uso em CommonJS; verificar com o teste de sincronia de README
- [x] 3.2 Rodar `npm test` no Node 22 e 24, `npm run typecheck` e `openspec validate support-commonjs-consumers --strict`, todos sem falhas
