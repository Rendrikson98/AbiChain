# Design

## Context

O core já faz quase tudo que uma rota precisa: `chain.contract(abi, endereços, { name })` gera os métodos, `prepareCall`/`coerceValue` aceitam inteiros como string decimal ou número seguro (exatamente o que chega em JSON), erros já são `ChainError` com `kind`, e a telemetria funciona sem nada extra. Falta ao handler: inspecionar a ABI para montar rotas (utilitários hoje internos em `abi.ts`) e saber se a rede tem `maxCostWei` (os padrões de gas da rede não são legíveis de fora). Motivação: proposal.md; comportamento: spec `rest-handler`.

## Goals / Non-Goals

**Goals:**
- Um único handler `(Request) => Promise<Response>` sem dependência de framework e sem dependências de runtime além do core.
- Falhar na criação do handler, e não na primeira requisição, para toda configuração insegura.
- Nenhuma requisição recusada (404, 405, 400, 403) chega à rede.

**Non-Goals:**
- Autenticação, CORS, limite de requisições, cache: ficam com o framework ou com o hook.
- `all()`, deploy e envio sem espera por HTTP.
- Gerar SDK de cliente a partir do OpenAPI.

## Decisions

### R1. API do pacote
```ts
createRestHandler({
  chain,                                   // instância de createChain
  contracts: { Token: { abi, addresses: { local: '0x…' }, write?: ['transfer', 'set(uint256)'] } },
  authorize?: (request: Request, call: { network; contract; fn; op: 'read' | 'write'; args }) => boolean | Promise<boolean>,
  basePath?: '/api',                       // prefixo removido do caminho antes do roteamento
  maxBodyBytes?: 65_536,
}) => (request: Request) => Promise<Response>

toNodeListener(handler) => (req: IncomingMessage, res: ServerResponse) => void   // node:http e Express
```
O hook, quando existe, também é chamado em leituras (permite proteger tudo); só é obrigatório com escrita exposta.

### R2. Roteamento a partir de uma ABI filtrada
Na criação, para cada contrato monta-se a ABI exposta: todas as funções `view`/`pure` + as funções da allowlist (por nome, cobrindo todas as sobrecargas, ou por assinatura). Entradas da allowlist inexistentes ou de leitura são erro de configuração. O handler chama `chain.contract(abiExposta, endereços, { name })`: funções não expostas simplesmente não existem para o cliente.

Por requisição: `{rede}/{contrato}/{função}` (segmentos com `decodeURIComponent`, então `set(uint256)` funciona codificado) → 404 se rede, contrato ou função não existir na ABI exposta → `resolveFunction` da ABI exposta com os argumentos → 405 se o método HTTP não casa com a mutabilidade (`GET` leitura, `POST` escrita) → validação das opções → `authorize` → chamada. Rede inexistente no contrato também é 404.
- *Alternativa rejeitada:* rotear sobre a ABI completa e checar a allowlist depois — uma checagem esquecida expõe a função; com a ABI filtrada, o que não está listado não tem como ser chamado.

### R3. Utilitários do core expostos
O core passa a exportar `indexFunctions`, `resolveFunction`, `signature`, `isRead` e `canonicalType` (já existem em `abi.ts`) e ganha `chain.networkGas(rede)`, que devolve uma cópia dos padrões de gas validados da rede. O handler checa `maxCostWei` em toda rede onde um contrato com escrita tem endereço.
- *Alternativa rejeitada:* pedir o teto de novo na configuração do handler — duplicaria a configuração da rede e poderia divergir dela.

### R4. Entrada e saída JSON
- `GET`: argumentos no parâmetro `args`, array JSON (ausente = `[]`).
- `POST`: corpo `{ "args"?: [], "options"?: { "value"?: "<decimal>" } }`. Qualquer chave de `options` além de `value`, ou `value` em função não `payable`, é 400 antes do hook. Corpo acima de `maxBodyBytes` (padrão 64 KiB, checado por `content-length` e pelo tamanho lido) é 413.
- Saída: `{ "result": … }` ou `{ "receipt": … }`, serializada com `JSON.stringify` e um replacer que converte `bigint` em string decimal. Endereços, bytes, structs e arrays já chegam normalizados do core.

### R5. Erros
| Origem | Status | `kind` no corpo |
|---|---|---|
| Rota/função inexistente ou não exposta | 404 | `not-found` |
| Método errado | 405 (com `Allow`) | `method-not-allowed` |
| Corpo grande | 413 | `invalid-argument` |
| JSON malformado, opção não permitida, `invalid-argument` | 400 | `invalid-argument` |
| Hook recusou | 403 | `forbidden` |
| Hook lançou | 500 | `unknown` (motivo genérico) |
| `revert`, `funds` | 422 | o próprio |
| `nonce` 409 · `rpc` 502 · `timeout` 504 · `config`, `unknown` 500 | | o próprio |

O corpo leva só `kind` e `reason`; `cause` (erro bruto da biblioteca ou do nó) nunca sai. Para `config`/`unknown`, `reason` é preservado porque vem do próprio core, não do nó.

### R6. OpenAPI 3.1
Gerado uma vez na criação e servido em `GET {basePath}/openapi.json`. Um caminho por função exposta: `/{network}/{Contrato}/{função}`, com `network` como parâmetro de caminho com `enum` das redes onde o contrato tem endereço; sobrecargas usam a assinatura no caminho. Mapeamento de tipos: inteiros → `string` com `pattern ^-?\d+$`; `address` → `^0x[0-9a-fA-F]{40}$`; `bytes`/`bytesN` → hex (com tamanho fixo em `bytesN`); `bool`, `string`; arrays → `items` (+ `minItems`/`maxItems` em tamanho fixo); tuples → `object` com `properties` quando nomeados, senão `prefixItems`. Leitura: parâmetro de query `args` com `content: application/json`. Escrita: `requestBody`. Respostas 200 e o esquema de erro comum.

### R7. Ponte Node
`toNodeListener` monta a URL a partir de `Host` e `req.url`, lê o corpo em buffer (respeitando o mesmo limite) e cria um `Request`; escreve status, cabeçalhos e corpo da `Response`. Funciona em `node:http` e como middleware/handler do Express. Hono, Next.js, Bun e Deno usam o handler direto.

## Risks / Trade-offs

- [Hook mal implementado libera escrita] → a biblioteca torna o hook obrigatório, mas não valida sua lógica; o README mostra um exemplo com segredo comparado em tempo constante e reforça que o teto de custo limita o dano por transação, não o número de transações.
- [Teto por transação não limita gasto total] → documentado; limite de taxa fica com o framework.
- [Leituras abertas podem ser usadas para sobrecarregar o RPC] → `authorize` também cobre leituras quando a aplicação quiser; limite de taxa no framework.
- [OpenAPI expõe a lista de funções] → só lista o que já está exposto; quem quiser escondê-lo bloqueia a rota no framework.
- [Utilitários de ABI exportados viram API pública do core] → são estáveis e já usados internamente; documentados como utilitários.

## Migration Plan

Pacote novo; a única mudança no core é aditiva (exports e `networkGas`).
