# @abichain/rest

Rotas HTTP geradas da ABI para [`@abichain/core`](../core). `createRestHandler` devolve uma função `(Request) => Promise<Response>` (API Web padrão), sem dependência de framework.

Instalação a partir do código: ver o [README da raiz](../../README.md#installation).

## Exemplo

```ts
// examples/rest.ts
import { timingSafeEqual } from 'node:crypto';
import { createChain, type Hex } from '@abichain/core';
import { viemAdapter } from '@abichain/adapter-viem';
import { createRestHandler } from '@abichain/rest';

export async function rest(rpc: string, privateKey: Hex, abi: readonly unknown[], bytecode: Hex, apiKey: string) {
  const chain = createChain({
    networks: {
      // Escrita por HTTP exige teto de custo na rede: limita o dano de cada transação.
      local: { adapter: viemAdapter({ rpc, privateKey }), gas: { maxCostWei: 10n ** 16n }, receiptPollingMs: 50 },
    },
  });
  const { address } = await chain.deploy({ abi, bytecode, args: [5n] }, 'local');

  const expected = Buffer.from(`Bearer ${apiKey}`);
  return createRestHandler({
    chain,
    basePath: '/api',
    // Leituras view/pure são expostas; escrita só para o que estiver listado aqui.
    contracts: { Counter: { abi, addresses: { local: address }, write: ['increment'] } },
    // Autenticação é da aplicação: aqui, uma chave comparada em tempo constante.
    authorize: (request, call) => {
      if (call.op === 'read') return true;
      const got = Buffer.from(request.headers.get('authorization') ?? '');
      return got.length === expected.length && timingSafeEqual(got, expected);
    },
  });
}
```

## Rotas

| Método | Caminho | Entrada | Saída |
|---|---|---|---|
| `GET` | `{basePath}/{rede}/{contrato}/{função}` | `?args=<array JSON>` | `{ "result": … }` |
| `POST` | `{basePath}/{rede}/{contrato}/{função}` | `{ "args": [...], "options": { "value": "<decimal>" } }` | `{ "receipt": … }` |
| `GET` | `{basePath}/openapi.json` | — | documento OpenAPI 3.1 |

- `GET` só para funções `view`/`pure`; `POST` só para funções de escrita expostas. Método errado: 405 com `Allow`.
- Sobrecargas: use a assinatura no lugar do nome, codificada na URL (`get(address)` → `get(address)` com `encodeURIComponent`), ou o nome quando a quantidade de argumentos basta.
- Inteiros saem como string decimal e entram como string decimal ou número inteiro seguro. Endereços em checksum, bytes em hex minúsculo, structs como objetos.

## Segurança

Rotas de escrita assinam com a chave privada do servidor. Por isso o handler **recusa na criação** qualquer configuração insegura:

- **Escrita desligada por padrão.** Só as funções listadas em `write` (por nome ou assinatura) viram rota `POST`; as demais não existem para o cliente (404).
- **`authorize` obrigatório** quando há escrita. Recebe a `Request` e a chamada resolvida (`{ network, contract, fn, op, args }`); `false` gera 403, e erro no hook gera 500 sem expor a mensagem. A biblioteca não implementa autenticação: use a da sua aplicação. Quando configurado, também é chamado em leituras.
- **Teto de custo obrigatório.** Toda rede onde um contrato com escrita tem endereço precisa de `maxCostWei` nos padrões de gas.
- **O cliente só informa `value`**, e apenas em funções `payable`. Gas, preço e margem vêm da configuração da rede.
- Corpo limitado a `maxBodyBytes` (padrão 64 KiB, 413 acima disso).

**Limites:** o teto vale por transação, não limita quantas transações são enviadas; limite de taxa, CORS e autenticação ficam com o framework ou com o `authorize`. Leituras abertas consomem o RPC: proteja-as pelo `authorize` se necessário. O `/openapi.json` lista as rotas expostas; bloqueie-o no framework se não quiser publicá-lo.

## Erros

Corpo `{ "error": { "kind", "reason" } }`, sem a causa original:

| `kind` | Status |
|---|---|
| `invalid-argument` | 400 (413 para corpo grande) |
| `forbidden` | 403 |
| `not-found` | 404 |
| `method-not-allowed` | 405 |
| `nonce` | 409 |
| `revert`, `out-of-gas`, `funds` | 422 |
| `config`, `unknown` | 500 |
| `rpc` | 502 |
| `timeout` | 504 |

## Frameworks

Frameworks baseados em `Request`/`Response` usam o handler direto:

```js
app.all('/api/*', (c) => handler(c.req.raw));            // Hono
export const GET = handler, POST = handler;            // Next.js (route handler)
Bun.serve({ fetch: handler });                         // Bun
```

`node:http` e Express usam a ponte `toNodeListener`:

```js
express().use('/api', toNodeListener(handler));
http.createServer(toNodeListener(handler));
```

Testado com Hono 5 e Express 5, com os adaptadores viem e web3 v1.
