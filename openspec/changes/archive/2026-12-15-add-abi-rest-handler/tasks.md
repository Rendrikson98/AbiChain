# Tasks

## 1. Suporte no core

- [x] 1.1 Exportar `indexFunctions`, `resolveFunction`, `signature`, `isRead` e `canonicalType` em `packages/core/src/index.ts` e adicionar `chain.networkGas(rede)` (cópia dos padrões validados; rede inexistente lança `config`); verificar com teste do core e `npm run typecheck`
- [x] 1.2 Documentar `networkGas` e os utilitários de ABI no README do core e verificar com o teste de sincronia de README

## 2. Pacote e rotas de leitura

- [x] 2.1 Criar o workspace `packages/rest` (`@abichain/rest`, depende só do core) e registrá-lo no `package.json` raiz; verificar com `npm run build`
- [x] 2.2 Implementar `createRestHandler` com ABI exposta (R2), roteamento com `basePath`, leitura via `GET` com `args` em JSON e serialização de `bigint` (R4); verificar com testes unitários usando `FakeAdapter`: leitura com argumentos, sobrecarga por assinatura codificada na URL, 404 para rede/contrato/função, 405 para `POST` em leitura, 400 para JSON malformado e argumento inválido sem acessar a rede

## 3. Escrita segura e erros

- [x] 3.1 Validar na criação: allowlist com função inexistente ou de leitura, escrita sem `authorize`, rede sem `maxCostWei` (R2, R3); verificar com testes que cada caso lança `config` nomeando a função ou a rede
- [x] 3.2 Implementar `POST` para funções da allowlist com corpo `{ args, options }`, aceitando só `value` em `payable`, limite de corpo (413) e hook `authorize` (também em leituras quando configurado); verificar com testes: não listada 404, recusada 403 e hook que lança 500 sem enviar transação, `gasPrice` do cliente 400, `value` enviado à transação
- [x] 3.3 Mapear erros para status e corpo `{ error: { kind, reason } }` sem `cause` (R5); verificar com testes para `revert` 422, `funds` 422, `rpc` 502, `timeout` 504 e corpo sem a causa original

## 4. OpenAPI

- [x] 4.1 Gerar o documento OpenAPI 3.1 na criação e servi-lo em `GET /openapi.json` (R6); verificar com testes: só rotas expostas, enum de redes, assinatura em sobrecargas, esquemas de inteiro, endereço, bytes, array fixo e tuple nomeado, e que o documento passa por um validador estrutural simples (versão, `paths`, `$ref` resolvíveis)

## 5. Frameworks e integração

- [x] 5.1 Implementar `toNodeListener` (R7) e adicionar `hono` e `express` como dependências de desenvolvimento; verificar com teste de integração no Anvil em que o mesmo handler, plugado em Hono e em Express, responde leitura, transação e revert com status e corpo idênticos
- [x] 5.2 Rodar a integração REST com os adaptadores viem e web3 v1 e verificar que as respostas são idênticas exceto `hash` e `blockNumber`
- [x] 5.3 Criar `examples/rest.ts` (handler com allowlist, `authorize` por segredo comparado em tempo constante e rede com `maxCostWei`), README do pacote com o exemplo e os riscos documentados, incluir o README no teste de sincronia e executar o exemplo na integração; verificar com o teste de sincronia e a integração

## 6. Verificação integrada

- [x] 6.1 Rodar `npm test`, `npm run typecheck` e `openspec validate add-abi-rest-handler --strict`, todos sem falhas
- [x] 6.2 Atualizar o ROADMAP (etapa 3 e a decisão "Modelo de segurança dos endpoints de escrita") e verificar que o status reflete a change aplicada

## Workflow follow-up

- Revisar e commitar a change.
- Arquivar a change com `openspec-archive-change` após a revisão.
