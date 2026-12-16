# Proposal

## Why

Para expor um contrato por HTTP hoje, a aplicação escreve uma rota por função: ler parâmetros, converter tipos, chamar o contrato, serializar `bigint`, mapear erros para status. É o mesmo código cerimonial que a biblioteca elimina no acesso ao contrato, só que uma camada acima. Como o cliente já é gerado da ABI, as rotas também podem ser, completando o argumento central do artigo: a ABI é a única fonte necessária, do contrato até a API.

Rotas de escrita assinam com a chave privada do servidor, então o risco principal é transformar o servidor em uma carteira aberta. Por isso a segurança é parte do contrato do handler, e não um detalhe deixado para a aplicação.

## What Changes

- Novo pacote `@abichain/rest`: `createRestHandler(...)` devolve uma função `(Request) => Promise<Response>` (API Web padrão), plugável em qualquer framework que fale `Request`/`Response` (Hono, Next.js, Bun, Deno) e, por uma ponte de poucas linhas incluída no pacote, em `node:http`/Express.
- Rotas geradas da ABI para contratos registrados por nome: `GET /{rede}/{contrato}/{função}` para `view`/`pure` e `POST` para transações, na rede indicada no caminho. Argumentos e retornos em JSON, com inteiros como string decimal.
- Segurança:
  - escrita desligada por padrão; só funções listadas explicitamente (allowlist por contrato) viram rotas `POST`;
  - com escrita habilitada, um hook `authorize(request, chamada)` da aplicação é obrigatório e decide cada chamada (a biblioteca não implementa autenticação);
  - escrita só é aceita em rede com teto de custo (`maxCostWei`) configurado; a configuração é recusada na criação do handler se faltar;
  - o cliente HTTP só pode informar `value` (em funções `payable`); gas e preço vêm da configuração da rede.
- Erros normalizados mapeados para status HTTP, com corpo `{ error: { kind, reason } }`, sem expor detalhes internos do nó.
- Documento OpenAPI 3.1 gerado da ABI em `GET /openapi.json`, cobrindo somente as rotas expostas.
- Core: leitura dos padrões de gas de uma rede (`chain.networkGas(rede)`), usada pelo handler para checar o teto.

Fora desta change: `all()` e deploy por HTTP, autenticação embutida (API key, JWT), CORS e limite de requisições (ficam com o framework).

## Capabilities

### New Capabilities
- `rest-handler`: rotas HTTP geradas da ABI, formato de entrada e saída em JSON, modelo de segurança das rotas de escrita, mapeamento de erros para status e documento OpenAPI.

### Modified Capabilities
<!-- Nenhuma: a leitura dos padrões de gas da rede é uma adição de API sem mudança de requisito existente. -->

## Impact

- Novo workspace `packages/rest` (depende de `@abichain/core`; sem dependências de runtime extras).
- `packages/core`: novo método `networkGas` no objeto devolvido por `createChain` e exportação dos utilitários de ABI já existentes (`indexFunctions`, `resolveFunction`, `signature`, `isRead`, `canonicalType`).
- Dependências de desenvolvimento: `hono` e `express` (+ tipos), só para os testes de integração em dois frameworks.
- Testes: unitários do handler com `FakeAdapter` e integração no Anvil com os dois adaptadores.
- Exemplo em `examples/` e README do novo pacote; ROADMAP (etapa 3).
