# @abichain/core

Núcleo da biblioteca: gera o acesso às funções de um contrato a partir da ABI, opera várias redes ao mesmo tempo e devolve valores, recibos e erros num formato único, qualquer que seja a biblioteca de conexão. Não depende de nenhuma biblioteca blockchain; a conexão vem de um adaptador por rede ([`@abichain/adapter-viem`](../adapter-viem), [`@abichain/adapter-web3`](../adapter-web3)).

> Nome de trabalho. Nome definitivo, escopo npm e licença ainda em aberto (ver `ROADMAP.md`).

## Exemplo

```ts
// examples/quickstart.ts
import { createChain, type Hex } from '@abichain/core';
import { viemAdapter } from '@abichain/adapter-viem';

export async function quickstart(rpc: string, privateKey: Hex, abi: readonly unknown[], bytecode: Hex) {
  const chain = createChain({
    networks: { local: { adapter: viemAdapter({ rpc, privateKey }) } },
  });

  // Deploy a partir da ABI + bytecode, com argumentos do construtor validados pela ABI.
  const { address } = await chain.deploy({ abi, bytecode, args: [5n], value: 1000n }, 'local');

  // As funções do contrato vêm da ABI: nenhuma definição manual.
  const contract = chain.contract(abi, { local: address });
  const counter = await contract.on('local').counter(); // view → bigint normalizado
  const receipt = await contract.on('local').increment(); // transação → recibo normalizado
  return { counter, receipt };
}
```

## Várias redes, gas e teto de custo

```ts
// examples/multichain.ts
import { ChainError, createChain, type Hex } from '@abichain/core';
import { viemAdapter } from '@abichain/adapter-viem';
import { web3Adapter } from '@abichain/adapter-web3';

export async function multichain(rpcA: string, rpcB: string, privateKey: Hex, abi: readonly unknown[], bytecode: Hex) {
  const chain = createChain({
    networks: {
      // Cada rede tem seu adaptador e seus padrões de gas.
      legacy: { adapter: web3Adapter({ rpc: rpcA, privateKey }), gas: { gasPrice: 2_000_000_000n } },
      modern: {
        adapter: viemAdapter({ rpc: rpcB, privateKey }),
        gas: { gasMargin: 0.3, maxFeePerGas: 4_000_000_000n, maxPriorityFeePerGas: 4_000_000_000n, maxCostWei: 10n ** 16n },
      },
    },
  });

  // Deploy nas duas redes: um resultado por rede, sem lançar se uma falhar.
  const deployed = await chain.deploy({ abi, bytecode, args: [5n] }, ['legacy', 'modern']);
  const addresses: Record<string, string> = {};
  for (const [network, result] of Object.entries(deployed)) {
    if (result.status === 'fulfilled') addresses[network] = result.value.address;
  }

  const contract = chain.contract(abi, addresses, { name: 'Conformance' });
  const reads = await contract.all().getItem(); // { legacy: {status, value}, modern: {status, value} }
  const writes = await contract.all().increment({ gasMargin: 0.5 }); // opção da chamada sobrepõe a rede

  // Teto de custo: recusa antes de enviar, sem gastar nada.
  let refused: string | undefined;
  try {
    await contract.on('modern').increment({ maxCostWei: 1n });
  } catch (e) {
    if (e instanceof ChainError) refused = e.kind; // 'funds'
  }
  return { reads, writes, refused };
}
```

## API

### `createChain({ networks })`

Cada rede: `{ adapter, gas?, timeoutMs? }`.

- `adapter`: criado com RPC e, opcionalmente, chave privada. Sem chave a rede é somente leitura.
- `gas`: padrões da rede — `gasMargin`, `maxFeePerGas` + `maxPriorityFeePerGas` (EIP-1559) **ou** `gasPrice` (legado), `maxCostWei`. Misturar os dois modelos de preço é erro `config` na criação.
- `timeoutMs`: espera máxima pela inclusão em bloco (padrão 120 000).

### `chain.contract(abi, { rede: endereço }, { name? })`

- `.on(rede).funcao(...args)`: executa em uma rede.
- `.all().funcao(...args)`: executa em todas as redes do contrato, em paralelo. Devolve `{ rede: { status: 'fulfilled', value } | { status: 'rejected', error } }` e nunca lança.
- Funções `view`/`pure` são leituras (valor normalizado). As demais são transações assinadas que aguardam o bloco (recibo normalizado).
- Sobrecargas: o nome resolve pela quantidade de argumentos; em empate, use a assinatura completa: `contrato.on('x')['set(address)'](a)`.
- Com ABI declarada `as const`, nomes, argumentos e retornos são tipados. A chamada pela assinatura completa não é tipada.

### Opções da chamada

Um argumento a mais que as entradas da ABI é o objeto de opções:

| Opção | Efeito |
|---|---|
| `value` | wei enviados (só em `payable`) |
| `gas` | limite exato; sem ele: estimativa × (1 + `gasMargin`) |
| `gasMargin` | margem sobre a estimativa (padrão 0.2 = 20%) |
| `maxFeePerGas`, `maxPriorityFeePerGas` | preço EIP-1559 |
| `gasPrice` | preço legado |
| `maxCostWei` | teto: recusa (`funds`) se limite × preço máximo + value passar do teto, sem enviar e sem consumir nonce |

Precedência: chamada > rede > padrão. O modelo de preço da chamada substitui por inteiro o da rede. Sem preço configurado, vale a sugestão da rede.

### `chain.deploy(params, rede | redes[])`

`params`: `{ abi, bytecode, args?, name?, value?, ...opções de gas }`. Com uma rede devolve `{ address, receipt }` e lança em erro; com uma lista devolve um resultado por rede, como `all()`.

## Formato normalizado

| Tipo na ABI | Valor recebido |
|---|---|
| `uint*`, `int*`, enum | `bigint` |
| `address` | string em checksum EIP-55 |
| `bytes`, `bytesN` | hex minúsculo `0x…` |
| `bool`, `string` | `boolean`, `string` |
| arrays | array, item a item |
| tuple com todos os campos nomeados | objeto só com os nomes |
| tuple com campo sem nome / várias saídas sem nome | array |
| uma saída | o próprio valor; nenhuma saída: `undefined` |

Recibo: `{ network, hash, status: 'success', blockNumber, gasUsed, effectiveGasPrice, costWei, contractAddress? }` com números em `bigint`.

## Erros

Todo erro é um `ChainError` com `network`, `contract`, `fn`, `kind`, `reason` e `cause` (erro original). `kind`: `revert`, `rpc`, `funds`, `nonce`, `timeout`, `invalid-argument`, `config`, `unknown`. Argumentos e configuração inválidos são rejeitados antes de acessar a rede.

## Nonce

Transações concorrentes da mesma conta na mesma rede recebem nonces consecutivos. Após falha antes do envio ou `nonce too low`, a sequência é ressincronizada com o nó.

**Limite:** a sequência fica em memória do processo. Vários processos usando a mesma conta podem colidir.
